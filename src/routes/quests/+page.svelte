<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { dev } from '$app/environment';
	import { refreshPageData } from '$lib/client/invalidate';
	import QuestCard from '$lib/components/quests/QuestCard.svelte';
	import QuestQuestion from '$lib/components/quests/QuestQuestion.svelte';
	import CreatureStatsPanel from '$lib/components/quests/CreatureStatsPanel.svelte';
	import { Card, CardContent } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Progress } from '$lib/components/ui/progress';
	import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '$lib/components/ui/sheet';
	import QuestTimer from '$lib/components/quests/QuestTimer.svelte';
	import { BarChart3, CheckCircle2, Sparkles, X, XCircle } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import {
		confirmBrowserTimeZone,
		getBrowserTimeZone,
		syncBrowserTimeZone,
		waitForPendingTimeZoneSync
	} from '$lib/client/timezone';
	import { focusMode } from '$lib/client/focusMode';
	import { extractApiError } from '$lib/client/habitActions';
	import { describeBossSkillResult } from '$lib/client/bossSkill';
	import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
	import type { CreatureStats } from '$lib/types';
	import type { BossEncounterView, BossOverview, BossSkillUseResult } from '$lib/shared/boss';
	import BossFightCard from '$lib/components/quests/BossFightCard.svelte';

	const { data = {} } = $props<{
		data?: { userTimezone?: string | null; boss?: BossOverview | null };
	}>();

	let bossOverride = $state<BossOverview | null | undefined>(undefined);
	const boss = $derived(bossOverride !== undefined ? bossOverride : (data?.boss ?? null));
	let startingBoss = $state(false);
	let bossError = $state('');
	let usingSkill = $state(false);
	let skillError = $state('');
	let bossLoadError = $state('');
	$effect(() => { if (data?.boss) bossOverride = undefined; });

	interface DailyQuest {
		id: string;
		questDate?: string | null;
		title: string;
		description: string;
		narrative: string;
		difficulty?: 'easy' | 'medium' | 'hard' | null;
		status: 'available' | 'active' | 'completed';
		currentQuestion: number;
		totalQuestions: number;
		correctAnswers: number;
		statChecksPassed: number;
		expRewardBase: number;
		expRewardBonus: number;
	}

	interface SafeQuestQuestion {
		id: string;
		questionNumber: number;
		questionText: string;
		choiceA: string;
		choiceB: string;
		requiredStat: keyof CreatureStats;
		difficultyThreshold: number;
	}

	interface QuestProgressData {
		status?: 'available' | 'active' | 'completed';
		currentQuestion: number;
		totalQuestions: number;
		correctAnswers: number;
		statChecksPassed?: number;
		questions: SafeQuestQuestion[];
	}

	interface UserStatsResponse {
		statBoostPoints: number;
		level?: number;
		baseStatCap?: number;
		availableLevelPoints?: number;
		totalAvailablePoints?: number;
		baseStats?: CreatureStats;
		strength: number;
		dexterity: number;
		constitution: number;
		intelligence: number;
		wisdom: number;
		charisma: number;
	}

	let dailyQuest = $state<DailyQuest | null>(null);
	let currentQuestion = $state<SafeQuestQuestion | null>(null);
	let userStats = $state<UserStatsResponse | null>(null);
	let questProgress = $state<QuestProgressData | null>(null);
	let loading = $state(true);
	let error = $state('');
	let isActivating = $state(false);
	let isAnswering = $state(false);

	let showQuestion = $state(false);
	let pageHeading = $state<HTMLElement | null>(null);
	let lastAnswerFeedback = $state<{
		questionNumber: number;
		correct: boolean;
		passedStatCheck?: boolean;
		outcome?: string | null;
	} | null>(null);

	const availablePoints = $derived(
		userStats?.totalAvailablePoints ??
			(userStats?.statBoostPoints ?? 0) + (userStats?.availableLevelPoints ?? 0)
	);
	const inFocus = $derived(
		!loading && !error && showQuestion && currentQuestion !== null && userStats !== null
	);
	const feedbackAnnouncement = $derived.by(() => {
		const feedback = lastAnswerFeedback;
		if (!feedback) return '';
		const parts = [
			`Question ${feedback.questionNumber} ${feedback.correct ? 'passed!' : 'missed.'}`
		];
		if (feedback.passedStatCheck !== undefined) {
			parts.push(`Stat check ${feedback.passedStatCheck ? 'passed' : 'missed'}.`);
		}
		if (feedback.outcome) parts.push(feedback.outcome);
		return parts.join(' ');
	});
	const focusedQuestionId = $derived(inFocus ? currentQuestion?.id : undefined);

	$effect(() => {
		focusMode.set(inFocus);
		return () => focusMode.set(false);
	});

	let shownQuestionId: string | undefined;
	$effect(() => {
		const questionId = focusedQuestionId;
		if (questionId === shownQuestionId) return;
		shownQuestionId = questionId;
		void tick().then(() => {
			window.scrollTo({ top: 0, behavior: 'instant' });
			const heading = questionId ? document.getElementById('quest-question-heading') : pageHeading;
			heading?.focus({ preventScroll: true });
		});
	});

	onMount(() => {
		void loadQuestData();
		if (data?.boss !== undefined) void loadBoss();

		if (!dev) return;

		const handleDevToolbarAction = (event: Event) => {
			const detail = (event as CustomEvent<{ endpoint?: string }>).detail;
			if (detail?.endpoint === '/api/dev/reset-quest') {
				dailyQuest = null;
				currentQuestion = null;
				questProgress = null;
				lastAnswerFeedback = null;
				showQuestion = false;
				void loadQuestData();
			} else if (detail?.endpoint === '/api/dev/add-xp') {
				void reloadUserStats();
			} else if (detail?.endpoint === '/api/dev/simulate-missed-day') {
				void loadBoss();
			}
		};

		window.addEventListener('dev:toolbar-action', handleDevToolbarAction);
		return () => {
			window.removeEventListener('dev:toolbar-action', handleDevToolbarAction);
		};
	});

	let questLoadGeneration = 0;
	let statsLoadGeneration = 0;
	let bossLoadGeneration = 0;

	/** Settles missed days and refreshes the boss, separately from the daily quest so neither can block the other. */
	async function loadBoss() {
		const myBossGen = ++bossLoadGeneration;
		bossLoadError = '';
		// Without a snapshot to compare, assume an ended fight may have just paid out.
		const wasActiveBeforeRequest = !boss || boss.encounter?.status === 'active';
		try {
			await requireTimeZone();
			const today = browserToday();
			const response = await fetch(`/api/quests/boss${today ? `?today=${today}` : ''}`);
			if (!response.ok) throw new Error(await extractApiError(response, 'Failed to load boss fight'));
			const loadedBoss = (await response.json()) as BossOverview;
			if (myBossGen !== bossLoadGeneration) return;

			const changed = JSON.stringify(loadedBoss) !== JSON.stringify(boss);
			const fightEnded = wasActiveBeforeRequest && loadedBoss.encounter?.status !== 'active';
			bossOverride = loadedBoss;
			if (changed) refreshPageData();
			// The payout can add a level, and with it a stat point.
			if (fightEnded) await reloadUserStats();
		} catch (err) {
			if (myBossGen === bossLoadGeneration) {
				bossLoadError = err instanceof Error ? err.message : 'Failed to load boss fight';
			}
		}
	}

	function browserToday(): string | null {
		const timeZone = getBrowserTimeZone();
		return timeZone ? getDateOnlyInTimeZone(new Date(), timeZone) : null;
	}

	/** Settling and starting cannot be undone, so stop unless the server confirms the browser's time zone. */
	async function requireTimeZone() {
		if (data?.userTimezone === undefined) {
			await waitForPendingTimeZoneSync();
		} else if (!(await confirmBrowserTimeZone())) {
			throw new Error('Your time zone could not be saved. Please check your connection and try again.');
		}
	}

	async function syncTimeZone() {
		if (data?.userTimezone !== undefined) {
			await syncBrowserTimeZone(data.userTimezone);
		} else {
			await waitForPendingTimeZoneSync();
		}
	}

	async function loadQuestData(options: { silent?: boolean } = {}) {
		const myQuestGen = ++questLoadGeneration;
		const myStatsGen = ++statsLoadGeneration;

		try {
			if (!options.silent) {
				loading = true;
			}
			error = '';

			// Ensure timezone sync finishes before selecting today's quest so a stale
			// server timezone cannot create a UTC quest and then switch days on refresh.
			await syncTimeZone();
			if (myQuestGen !== questLoadGeneration) return;

			const [questResponse, statsResponse] = await Promise.all([
				fetch('/api/quests/daily'),
				fetch('/api/character/stat-boost-points')
			]);
			if (myQuestGen !== questLoadGeneration) return;

			if (!questResponse.ok) {
				throw new Error(await extractApiError(questResponse, 'Failed to load daily quest'));
			}
			if (!statsResponse.ok) {
				throw new Error(await extractApiError(statsResponse, 'Failed to load user stats'));
			}

			const [loadedQuest, loadedStats] = (await Promise.all([
				questResponse.json(),
				statsResponse.json()
			])) as [DailyQuest, UserStatsResponse];
			if (myQuestGen !== questLoadGeneration) return;

			const questChanged = dailyQuest !== null && dailyQuest.id !== loadedQuest.id;
			dailyQuest = loadedQuest;
			if (questChanged) {
				lastAnswerFeedback = null;
			}
			if (myStatsGen === statsLoadGeneration) {
				userStats = loadedStats;
			}

			if (dailyQuest.status === 'active') {
				await loadQuestProgress(myQuestGen);
			} else {
				questProgress = null;
				currentQuestion = null;
				showQuestion = false;
			}
		} catch (err) {
			if (myQuestGen === questLoadGeneration) {
				error = err instanceof Error ? err.message : 'An error occurred';
			}
		} finally {
			if (myQuestGen === questLoadGeneration) {
				loading = false;
			}
		}
	}

	async function loadQuestProgress(expectedGen: number = questLoadGeneration) {
		if (!dailyQuest) return;
		try {
			const progressResponse = await fetch(`/api/quests/${dailyQuest.id}/progress`);
			if (expectedGen !== questLoadGeneration) return;
			if (!progressResponse.ok) {
				throw new Error(
					await extractApiError(progressResponse, 'Failed to load quest progress')
				);
			}
			const loadedProgress = (await progressResponse.json()) as QuestProgressData;
			if (expectedGen !== questLoadGeneration) return;

			questProgress = loadedProgress;
			const activeIndex = loadedProgress.currentQuestion;
			if (dailyQuest) {
				dailyQuest = {
					...dailyQuest,
					currentQuestion: activeIndex,
					correctAnswers: loadedProgress.correctAnswers,
					statChecksPassed: loadedProgress.statChecksPassed ?? dailyQuest.statChecksPassed,
					status: loadedProgress.status ?? dailyQuest.status
				};
			}

			if (loadedProgress.questions && loadedProgress.questions.length > activeIndex) {
				currentQuestion = loadedProgress.questions[activeIndex];
				showQuestion = true;
			} else {
				currentQuestion = null;
				showQuestion = false;
			}
		} catch (err) {
			if (expectedGen === questLoadGeneration) {
				error = err instanceof Error ? err.message : 'Failed to load quest progress';
			}
		}
	}

	async function activateQuest() {
		if (!dailyQuest || isActivating) return;
		isActivating = true;
		let responseStatus: number | null = null;

		try {
			lastAnswerFeedback = null;
			const response = await fetch(`/api/quests/${dailyQuest.id}/activate`, {
				method: 'POST'
			});
			responseStatus = response.status;

			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to activate quest'));
			}

			const result = (await response.json()) as {
				quest?: DailyQuest;
				firstQuestion?: SafeQuestQuestion | null;
			};

			if (result.quest) {
				dailyQuest = { ...dailyQuest, ...result.quest };
			} else {
				dailyQuest = { ...dailyQuest, status: 'active' };
			}

			if (result.firstQuestion) {
				currentQuestion = result.firstQuestion;
				showQuestion = true;
			} else {
				await loadQuestData({ silent: true });
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Failed to activate quest';
			toast.error(message);
			if (responseStatus === 409) {
				await loadQuestData({ silent: true });
			}
		} finally {
			isActivating = false;
		}
	}

	async function answerQuestion(choice: 'A' | 'B') {
		if (!dailyQuest || !currentQuestion || isAnswering) return;
		const answeredNumber = (dailyQuest.currentQuestion ?? 0) + 1;
		let responseStatus: number | null = null;
		let decodedResult = false;

		try {
			isAnswering = true;
			const response = await fetch(`/api/quests/${dailyQuest.id}/answer`, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({
					questionId: currentQuestion.id,
					choice
				})
			});

			responseStatus = response.status;
			if (!response.ok) {
				throw new Error(await extractApiError(response, 'Failed to submit answer'));
			}

			const result = (await response.json()) as {
				correct?: boolean;
				passedStatCheck?: boolean;
				outcome?: string | null;
				currentQuestion?: number;
				correctAnswers?: number;
				statChecksPassed?: number;
				nextQuestion?: SafeQuestQuestion | null;
				questComplete?: boolean;
				rewards?: { exp?: number; gold?: number; statBoostPoints?: number } | null;
			};
			decodedResult = true;

			const passed = Boolean(result.correct);
			const passedStatCheck =
				typeof result.passedStatCheck === 'boolean' ? result.passedStatCheck : undefined;
			const outcome =
				typeof result.outcome === 'string' && result.outcome.trim() ? result.outcome.trim() : null;

			lastAnswerFeedback = {
				questionNumber: answeredNumber,
				correct: passed,
				passedStatCheck,
				outcome
			};

			const isComplete = Boolean(result.questComplete);
			dailyQuest = {
				...dailyQuest,
				status: isComplete ? 'completed' : 'active',
				currentQuestion: result.currentQuestion ?? dailyQuest.currentQuestion + 1,
				correctAnswers: result.correctAnswers ?? dailyQuest.correctAnswers + (passed ? 1 : 0),
				statChecksPassed:
					result.statChecksPassed ??
					(dailyQuest.statChecksPassed ?? 0) + (passedStatCheck ? 1 : 0)
			};

			if (isComplete) {
				const rewards = result.rewards;
				const totalExp = typeof rewards?.exp === 'number' ? rewards.exp : 0;
				const goldEarned = typeof rewards?.gold === 'number' ? rewards.gold : 0;
				const boostPts = rewards?.statBoostPoints ?? 0;
				const finalNote = passed
					? `Question ${answeredNumber} passed!`
					: `Question ${answeredNumber} missed.`;

				const rewardParts = [`${totalExp} XP`];
				if (goldEarned > 0) {
					rewardParts.push(`${goldEarned} Gold`);
				}
				if (boostPts > 0) {
					rewardParts.push(`+${boostPts} Stat Boost ${boostPts === 1 ? 'Point' : 'Points'}`);
				}
				const rewardSummary = `${finalNote} Quest complete: earned ${rewardParts.join(', ')}.`;
				toast.success(rewardSummary, { duration: 5000 });
				refreshPageData();

				currentQuestion = null;
				showQuestion = false;

				const currentLocalDay = getDateOnlyInTimeZone(
					new Date(),
					data?.userTimezone ?? getBrowserTimeZone() ?? 'UTC'
				);
				if (dailyQuest.questDate && dailyQuest.questDate !== currentLocalDay) {
					await loadQuestData({ silent: true });
				} else {
					await reloadUserStats();
				}
			} else {
				if (result.nextQuestion) {
					currentQuestion = result.nextQuestion;
					showQuestion = true;
				} else {
					await loadQuestData({ silent: true });
				}
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Failed to submit answer';
			toast.error(message);

			// Resync progress after a lost response, 2xx body-decode failure, 409 state
			// mismatch, or 5xx error so the player is not stuck resubmitting an already-
			// recorded question. Skip resyncing on 429 to avoid extra rate-limited calls.
			const shouldResync =
				responseStatus !== 429 &&
				(responseStatus === null ||
					responseStatus === 409 ||
					responseStatus >= 500 ||
					(responseStatus >= 200 && responseStatus < 300 && !decodedResult));
			if (shouldResync) {
				await loadQuestData({ silent: true });
				if (dailyQuest?.status === 'completed') {
					refreshPageData();
				}
			}
		} finally {
			isAnswering = false;
		}
	}

	async function reloadUserStats() {
		const myStatsGen = ++statsLoadGeneration;
		try {
			const statsResponse = await fetch('/api/character/stat-boost-points');
			if (!statsResponse.ok) {
				toast.error(await extractApiError(statsResponse, 'Failed to refresh stats'));
				return;
			}
			const loadedStats = (await statsResponse.json()) as UserStatsResponse;
			if (myStatsGen === statsLoadGeneration) {
				userStats = loadedStats;
			}
		} catch {
			toast.error('Failed to refresh stats');
		}
	}

	function continueQuest() {
		showQuestion = true;
	}

	function exitQuest() {
		showQuestion = false;
		lastAnswerFeedback = null;
	}

	function handleBoosted() {
		void reloadUserStats();
		void loadBoss();
	}

	async function startBoss() {
		if (startingBoss) return;
		startingBoss = true; bossError = '';
		let status: number | null = null;
		try {
			await requireTimeZone();
			const query = new URLSearchParams();
			const today = browserToday();
			if (today) query.set('today', today);
			if (boss?.weekStart) query.set('weekStart', boss.weekStart);
			const suffix = query.size > 0 ? `?${query}` : '';
			const response = await fetch(`/api/quests/boss/start${suffix}`, { method: 'POST' });
			status = response.status;
			if (!response.ok) throw new Error(await extractApiError(response, 'Failed to start boss fight'));
			const { encounter } = (await response.json()) as { encounter?: BossEncounterView };
			if (encounter) {
				const { weekStart, weekEnd } = encounter;
				bossOverride = { state: 'active', weekStart, weekEnd, minPlannedHits: boss?.minPlannedHits ?? 5, preview: null, encounter };
				bossLoadGeneration++;
				bossLoadError = '';
			}
			refreshPageData();
			// Starting can settle and pay out last week's fight.
			void reloadUserStats();
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Failed to start boss fight';
			// The plan or fight changed since this page loaded.
			if (status === 400 || status === 409) await loadBoss();
			bossError = message;
		} finally { startingBoss = false; }
	}

	async function useSkill() {
		const encounter = boss?.encounter;
		const skill = encounter?.skill;
		if (!encounter || !skill || usingSkill) return;
		usingSkill = true;
		skillError = '';
		let status: number | null = null;
		let sent = false;
		let decoded = false;
		try {
			await requireTimeZone();
			sent = true;
			const response = await fetch('/api/quests/boss/skill', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					today: encounter.today,
					uses: skill.uses,
					encounterId: encounter.id,
					expectedDamage: skill.strikeDamage,
					expectedRestoredMisses: skill.restoredMisses,
					expectedRestoredHealth: skill.restoredHealth
				})
			});
			status = response.status;
			if (!response.ok) throw new Error(await extractApiError(response, 'Failed to use skill'));
			const result = (await response.json()) as BossSkillUseResult;
			decoded = true;
			const updated = result.encounter;
			bossOverride = {
				state: updated.status,
				weekStart: updated.weekStart,
				weekEnd: updated.weekEnd,
				minPlannedHits: boss?.minPlannedHits ?? 5,
				preview: null,
				encounter: updated
			};
			bossLoadGeneration++;
			bossLoadError = '';
			toast.success(describeBossSkillResult(result));
			refreshPageData();
			if (result.result === 'won') await reloadUserStats();
		} catch (err) {
			const ambiguous =
				sent && (status === null || status >= 500 || (status >= 200 && status < 300 && !decoded));
			let message = err instanceof Error ? err.message : 'Failed to use skill';
			if (status === 409) {
				await loadBoss();
			} else if (ambiguous) {
				message = 'The skill result could not be confirmed. Reloading the fight.';
				await loadBoss();
			}
			skillError = message;
			toast.error(message);
		} finally {
			usingSkill = false;
		}
	}
</script>

<svelte:head>
	<title>Daily Quests | Creatures of Habit</title>
</svelte:head>

{#snippet statsPanel()}
	{#if userStats}
		<CreatureStatsPanel
			stats={userStats}
			{availablePoints}
			startSpending={dailyQuest?.status === 'completed'}
			onBoosted={handleBoosted}
		/>
	{/if}
{/snippet}

{#snippet statsSheet()}
	{#if userStats}
		<Sheet>
			<SheetTrigger
				class="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card/60 px-3 text-sm font-semibold text-foreground transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:hidden"
			>
				<BarChart3 class="h-4 w-4 text-primary" aria-hidden="true" />
				Stats
				{#if availablePoints > 0}
					<span class="rounded-full bg-primary px-2 py-0.5 font-mono text-xs text-primary-foreground tabular-nums">
						{availablePoints}<span class="sr-only">{' to spend'}</span>
					</span>
				{/if}
			</SheetTrigger>
			<SheetContent side="bottom" class="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-12">
				<SheetTitle class="sr-only">Creature stats</SheetTitle>
				{@render statsPanel()}
			</SheetContent>
		</Sheet>
	{/if}
{/snippet}

{#snippet answerFeedback()}
	{#if lastAnswerFeedback}
		<div
			class="flex items-start gap-3 rounded-xl border px-4 py-3.5 text-sm {lastAnswerFeedback.correct
				? 'border-success/35 bg-success/10 text-success'
				: 'border-medium/35 bg-medium/10 text-medium'}"
		>
			{#if lastAnswerFeedback.correct}
				<CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
			{:else}
				<XCircle class="mt-0.5 h-4 w-4 shrink-0" />
			{/if}
			<div class="space-y-1">
				<div class="flex flex-wrap items-center gap-2">
					<p class="font-semibold">
						{#if lastAnswerFeedback.correct}
							Question {lastAnswerFeedback.questionNumber} passed!
						{:else}
							Question {lastAnswerFeedback.questionNumber} missed.
						{/if}
					</p>
					{#if lastAnswerFeedback.passedStatCheck !== undefined}
						<Badge
							variant={lastAnswerFeedback.passedStatCheck ? 'success' : 'secondary'}
							class="text-[11px]"
						>
							{lastAnswerFeedback.passedStatCheck
								? 'Stat check passed'
								: 'Stat check missed'}
						</Badge>
					{/if}
				</div>
				{#if lastAnswerFeedback.outcome}
					<p class="text-sm leading-relaxed text-foreground/90">
						{lastAnswerFeedback.outcome}
					</p>
				{:else if lastAnswerFeedback.correct}
					<p class="text-sm leading-relaxed text-foreground/90">Your choice paid off.</p>
				{:else}
					<p class="text-sm leading-relaxed text-foreground/90">
						{showQuestion
							? 'On to the next encounter!'
							: 'Check your final quest rewards below.'}
					</p>
				{/if}
			</div>
		</div>
	{/if}
{/snippet}

<div class="mx-auto max-w-5xl {inFocus ? '' : '-mt-4 sm:mt-0'}">
	<!-- Always mounted, because screen readers can skip a live region that appears already filled. -->
	<p role="status" class="sr-only">{feedbackAnnouncement}</p>
	{#if inFocus && currentQuestion && userStats && dailyQuest}
		<div
			class="sticky top-0 z-30 -mx-4 mb-4 flex items-center gap-3 border-b border-border/70 bg-background/95 px-4 py-2 backdrop-blur-md sm:mx-0 sm:px-0"
		>
			<Button variant="ghost" class="h-11 gap-1.5 px-2" onclick={exitQuest} disabled={isAnswering}>
				<X class="h-5 w-5" aria-hidden="true" />
				Exit
			</Button>
			<Progress
				value={dailyQuest.currentQuestion}
				max={dailyQuest.totalQuestions}
				aria-label="Quest progress"
				class="h-2 min-w-0 flex-1"
			/>
			{@render statsSheet()}
		</div>
		<div class="grid gap-6 lg:grid-cols-12">
			<div class="min-w-0 space-y-4 lg:col-span-7">
				{@render answerFeedback()}
				<QuestQuestion
					question={currentQuestion}
					{userStats}
					questionNumber={dailyQuest.currentQuestion + 1}
					totalQuestions={dailyQuest.totalQuestions}
					onAnswer={answerQuestion}
					{isAnswering}
				/>
			</div>
			<div class="hidden lg:col-span-5 lg:block">{@render statsPanel()}</div>
		</div>
	{:else}
		<div class="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-6 sm:border-b sm:border-border/70 sm:pb-6">
			<div class="space-y-1">
				<h1
					bind:this={pageHeading}
					tabindex="-1"
					class="font-display text-2xl font-bold tracking-tight text-foreground focus:outline-none sm:text-4xl"
				>
					Daily Quest
				</h1>
				<p class="hidden text-base text-muted-foreground sm:block">
					Embark on interactive story encounters to earn bonus XP, Gold, and permanent stat points.
				</p>
			</div>
			{@render statsSheet()}
			{#if dailyQuest?.status === 'completed'}
				<QuestTimer
					onReset={() => {
						void loadQuestData();
						void loadBoss();
					}}
				/>
			{/if}
		</div>

		<div class="grid gap-6 lg:grid-cols-12">
			<div class="min-w-0 space-y-4 lg:col-span-7">
				{#if loading}
					<Card class="border-border/80">
						<CardContent class="flex flex-col items-center justify-center gap-4 py-10 text-center">
							<div
								class="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 text-primary"
							>
								<Sparkles class="h-5 w-5 animate-pulse" />
								<span
									aria-hidden="true"
									class="absolute -inset-1 animate-spin rounded-2xl border-2 border-primary/30 border-t-primary"
								></span>
							</div>
							<div class="space-y-1">
								<p class="font-display text-lg font-semibold text-foreground">
									Your quest is being written...
								</p>
								<p class="text-sm text-muted-foreground">
									Crafting today's adventure for your creature. This only takes a moment.
								</p>
							</div>
						</CardContent>
					</Card>
				{:else if error}
					<Card class="border-destructive/40">
						<CardContent class="pt-6 text-center">
							<p class="font-semibold text-destructive">Error loading quest</p>
							<p class="mt-1 text-sm text-muted-foreground">{error}</p>
							<Button onclick={() => loadQuestData()} class="mt-4">Try Again</Button>
						</CardContent>
					</Card>
				{:else if dailyQuest}
					{@render answerFeedback()}
					<QuestCard
						quest={dailyQuest}
						onActivate={activateQuest}
						onContinue={continueQuest}
						activating={isActivating}
					/>
				{/if}

				{#if boss}<BossFightCard {boss} onStart={startBoss} starting={startingBoss} error={bossError} onUseSkill={useSkill} {usingSkill} {skillError} />{/if}
				{#if bossLoadError}
					<div role="alert" class="flex flex-wrap items-center gap-3 text-sm text-destructive">
						<p>{bossLoadError}</p>
						<Button variant="outline" size="sm" onclick={() => void loadBoss()}>Reload boss fight</Button>
					</div>
				{/if}
			</div>
			<div class="hidden lg:col-span-5 lg:block">{@render statsPanel()}</div>
		</div>
	{/if}
</div>
