<script lang="ts">
	import { onMount } from 'svelte';
	import { dev } from '$app/environment';
	import QuestCard from '$lib/components/quests/QuestCard.svelte';
	import QuestQuestion from '$lib/components/quests/QuestQuestion.svelte';
	import StatBoostPanel from '$lib/components/quests/StatBoostPanel.svelte';
	import QuestReset from '$lib/components/quests/QuestReset.svelte';
	import { getSvg } from '$lib/utils/icons';
	import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import QuestTimer from '$lib/components/quests/QuestTimer.svelte';
	import { CheckCircle2, Sparkles, XCircle } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { syncBrowserTimeZone, waitForPendingTimeZoneSync } from '$lib/client/timezone';

	const { data = {} } = $props<{ data?: { userTimezone?: string | null } }>();

	let dailyQuest: any = $state(null);
	let currentQuestion: any = $state(null);
	let userStats: any = $state(null);
	let questProgress: any = $state(null);
	let loading = $state(true);
	let error = $state('');
	let isAnswering = $state(false);

	let showQuestion = $state(false);
	let showStatBoost = $state(false);
	let lastAnswerFeedback = $state<{
		questionNumber: number;
		correct: boolean;
		passedStatCheck?: boolean;
		outcome?: string | null;
	} | null>(null);

	const strengthIcon = getSvg('muscle-up');
	const dexterityIcon = getSvg('bullseye');
	const constitutionIcon = getSvg('hearts');
	const intelligenceIcon = getSvg('materials-science');
	const wisdomIcon = getSvg('brain');
	const charismaIcon = getSvg('three-friends');

	async function extractResponseError(response: Response, fallback: string): Promise<string> {
		try {
			const data = (await response.json()) as { error?: unknown; message?: unknown };
			if (typeof data?.error === 'string' && data.error.trim()) {
				return data.error;
			}
			if (typeof data?.message === 'string' && data.message.trim()) {
				return data.message;
			}
		} catch {
			// Fall back to default message if response body is not JSON.
		}
		return fallback;
	}

	onMount(() => {
		void loadQuestData();

		if (!dev) return;

		const handleDevToolbarAction = (event: Event) => {
			const detail = (event as CustomEvent<{ endpoint?: string }>).detail;
			if (detail?.endpoint === '/api/dev/reset-quest') {
				dailyQuest = null;
				currentQuestion = null;
				lastAnswerFeedback = null;
				showQuestion = false;
				showStatBoost = false;
				void loadQuestData();
			} else if (detail?.endpoint === '/api/dev/add-xp') {
				void reloadUserStats();
			}
		};

		window.addEventListener('dev:toolbar-action', handleDevToolbarAction);
		return () => {
			window.removeEventListener('dev:toolbar-action', handleDevToolbarAction);
		};
	});

	let questLoadGeneration = 0;
	let statsLoadGeneration = 0;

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
			if (data?.userTimezone !== undefined) {
				await syncBrowserTimeZone(data.userTimezone);
			} else {
				await waitForPendingTimeZoneSync();
			}
			if (myQuestGen !== questLoadGeneration) return;

			const questResponse = await fetch('/api/quests/daily');
			if (myQuestGen !== questLoadGeneration) return;
			if (!questResponse.ok) {
				throw new Error(await extractResponseError(questResponse, 'Failed to load daily quest'));
			}
			const loadedQuest = await questResponse.json();
			if (myQuestGen !== questLoadGeneration) return;
			dailyQuest = loadedQuest;

			const statsResponse = await fetch('/api/character/stat-boost-points');
			if (myQuestGen !== questLoadGeneration) return;
			if (!statsResponse.ok) {
				throw new Error(await extractResponseError(statsResponse, 'Failed to load user stats'));
			}
			const loadedStats = await statsResponse.json();
			if (myStatsGen === statsLoadGeneration) {
				userStats = loadedStats;
			}

			if (myQuestGen !== questLoadGeneration) return;
			if (dailyQuest.status === 'active') {
				await loadQuestProgress(myQuestGen);
			} else {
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
		try {
			const progressResponse = await fetch(`/api/quests/${dailyQuest.id}/progress`);
			if (expectedGen !== questLoadGeneration) return;
			if (!progressResponse.ok) {
				throw new Error(
					await extractResponseError(progressResponse, 'Failed to load quest progress')
				);
			}
			const loadedProgress = await progressResponse.json();
			if (expectedGen !== questLoadGeneration) return;
			questProgress = loadedProgress;

			if (questProgress.questions && questProgress.questions.length > dailyQuest.currentQuestion) {
				currentQuestion = questProgress.questions[dailyQuest.currentQuestion];
				showQuestion = true;
			}
		} catch (err) {
			if (expectedGen === questLoadGeneration) {
				error = err instanceof Error ? err.message : 'Failed to load quest progress';
			}
		}
	}

	async function activateQuest() {
		try {
			lastAnswerFeedback = null;
			const response = await fetch(`/api/quests/${dailyQuest.id}/activate`, {
				method: 'POST'
			});

			if (!response.ok) {
				throw new Error(await extractResponseError(response, 'Failed to activate quest'));
			}

			await loadQuestData({ silent: true });
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to activate quest';
			toast.error(error);
		}
	}

	async function answerQuestion(choice: 'A' | 'B') {
		if (!currentQuestion || isAnswering) return;
		const answeredNumber = (dailyQuest?.currentQuestion ?? 0) + 1;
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
				throw new Error(await extractResponseError(response, 'Failed to submit answer'));
			}

			const result = await response.json();
			decodedResult = true;
			const passed = Boolean(result.correct);
			const outcome = typeof result.outcome === 'string' && result.outcome.trim()
				? result.outcome.trim()
				: null;
			lastAnswerFeedback = {
				questionNumber: answeredNumber,
				correct: passed,
				passedStatCheck:
					typeof result.passedStatCheck === 'boolean' ? result.passedStatCheck : undefined,
				outcome
			};

			if (result.questComplete || result.questCompleted) {
				const rewards = result.rewards;
				const totalExp = typeof rewards?.exp === 'number' ? rewards.exp : 0;
				const boostPts = rewards?.statBoostPoints ?? 0;
				const finalNote = passed
					? `Question ${answeredNumber} passed!`
					: `Question ${answeredNumber} missed.`;

				const rewardSummary =
					boostPts > 0
						? `${finalNote} Quest complete: earned ${totalExp} XP and +${boostPts} Stat Boost ${boostPts === 1 ? 'Point' : 'Points'}.`
						: `${finalNote} Quest complete: earned ${totalExp} XP.`;
				toast.success(rewardSummary, { duration: 5000 });
			} else if (passed) {
				toast.success(`Question ${answeredNumber}: Smart choice!`);
			} else {
				toast.info(`Question ${answeredNumber}: Tough break. Keep going!`);
			}

			await loadQuestData({ silent: true });

			if (result.questComplete || result.questCompleted) {
				showQuestion = false;
				showStatBoost = true;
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
			}
		} finally {
			isAnswering = false;
		}
	}

	async function reloadUserStats() {
		const myStatsGen = ++statsLoadGeneration;
		const statsResponse = await fetch('/api/character/stat-boost-points');
		if (statsResponse.ok) {
			const loadedStats = await statsResponse.json();
			if (myStatsGen === statsLoadGeneration) {
				userStats = loadedStats;
			}
		}
	}

	function continueQuest() {
		showQuestion = true;
		showStatBoost = false;
	}

	function viewStatBoost() {
		showStatBoost = true;
		showQuestion = false;
	}
</script>

<svelte:head>
	<title>Daily Quests - Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-5xl space-y-8">
	<div
		class="flex flex-col items-start justify-between gap-4 border-b border-border/70 pb-6 sm:flex-row sm:items-end"
	>
		<div class="space-y-1">
			<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
				Daily Quest
			</h1>
			<p class="text-sm text-muted-foreground sm:text-base">
				Embark on interactive story encounters to earn bonus XP and permanent stat points.
			</p>
		</div>
		{#if dailyQuest?.status === 'completed'}
			<QuestTimer />
		{/if}
	</div>

	{#if loading}
		<Card class="border-border/80">
			<CardContent class="flex flex-col items-center justify-center gap-4 py-16 text-center">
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
	{:else}
		<div class="grid gap-6 lg:grid-cols-12">
			<!-- Main Quest Area -->
			<div class="space-y-4 lg:col-span-7">
				{#if lastAnswerFeedback}
					<div
						role="status"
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
							<p class="font-semibold">
								{#if lastAnswerFeedback.correct}
									Question {lastAnswerFeedback.questionNumber} passed!
								{:else}
									Question {lastAnswerFeedback.questionNumber} missed.
								{/if}
							</p>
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

				{#if showQuestion && currentQuestion && userStats}
					<QuestQuestion
						question={currentQuestion}
						{userStats}
						questionNumber={dailyQuest.currentQuestion + 1}
						totalQuestions={dailyQuest.totalQuestions}
						onAnswer={answerQuestion}
						{isAnswering}
					/>
				{:else if dailyQuest}
					<QuestCard quest={dailyQuest} onActivate={activateQuest} onContinue={continueQuest} />
				{/if}
			</div>

			<!-- Sidebar -->
			<div class="space-y-6 lg:col-span-5">
				{#if dev}
					<QuestReset
						onReset={async () => {
							dailyQuest = null;
							currentQuestion = null;
							lastAnswerFeedback = null;
							showQuestion = false;
							showStatBoost = false;
							await loadQuestData();
						}}
					/>
				{/if}

				{#if userStats && (showStatBoost || dailyQuest?.status === 'completed')}
					<StatBoostPanel stats={userStats} onBoosted={reloadUserStats} />
				{/if}

				{#if userStats && !showStatBoost}
					<Card>
						<CardHeader class="border-b border-border/70 pb-4">
							<CardTitle class="text-lg">Your Creature Stats</CardTitle>
						</CardHeader>
						<CardContent class="space-y-4 pt-5">
							<div class="grid grid-cols-2 gap-2.5 text-sm">
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html strengthIcon} STR
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.strength}
									</span>
								</div>
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html dexterityIcon} DEX
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.dexterity}
									</span>
								</div>
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html constitutionIcon} CON
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.constitution}
									</span>
								</div>
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html intelligenceIcon} INT
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.intelligence}
									</span>
								</div>
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html wisdomIcon} WIS
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.wisdom}
									</span>
								</div>
								<div
									class="flex items-center justify-between rounded-xl border border-border/70 bg-surface/60 px-3 py-2.5"
								>
									<span
										class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground [&>svg]:h-4 [&>svg]:w-4 [&>svg]:text-primary"
									>
										{@html charismaIcon} CHA
									</span>
									<span class="font-mono text-base font-bold text-foreground tabular-nums">
										{userStats.charisma}
									</span>
								</div>
							</div>
							{#if (userStats.statBoostPoints ?? 0) > 0 || (userStats.availableLevelPoints ?? 0) > 0}
								<Button onclick={viewStatBoost} class="w-full" size="sm">
									Spend Stat Points ({(userStats.statBoostPoints ?? 0) +
										(userStats.availableLevelPoints ?? 0)})
								</Button>
							{/if}
						</CardContent>
					</Card>
				{/if}
			</div>
		</div>
	{/if}
</div>
