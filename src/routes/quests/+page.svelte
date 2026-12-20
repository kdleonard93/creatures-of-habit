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
	import { CheckCircle2, XCircle } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';

	let dailyQuest: any = null;
	let currentQuestion: any = null;
	let userStats: any = null;
	let questProgress: any = null;
	let loading = true;
	let error = '';
	let isAnswering = false;

	let showQuestion = false;
	let showStatBoost = false;
	let lastAnswerFeedback: {
		questionNumber: number;
		correct: boolean;
	} | null = null;

	const strengthIcon = getSvg('muscle-up');
	const dexterityIcon = getSvg('bullseye');
	const constitutionIcon = getSvg('hearts');
	const intelligenceIcon = getSvg('materials-science');
	const wisdomIcon = getSvg('brain');
	const charismaIcon = getSvg('three-friends');

	onMount(async () => {
		await loadQuestData();
	});

	async function loadQuestData() {
		try {
			loading = true;
			error = '';

			const questResponse = await fetch('/api/quests/daily');
			if (!questResponse.ok) {
				throw new Error('Failed to load daily quest');
			}
			dailyQuest = await questResponse.json();

			const statsResponse = await fetch('/api/character/stat-boost-points');
			if (!statsResponse.ok) {
				throw new Error('Failed to load user stats');
			}
			userStats = await statsResponse.json();

			if (dailyQuest.status === 'active') {
				await loadQuestProgress();
			} else {
				showQuestion = false;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'An error occurred';
		} finally {
			loading = false;
		}
	}

	async function loadQuestProgress() {
		try {
			const progressResponse = await fetch(`/api/quests/${dailyQuest.id}/progress`);
			if (!progressResponse.ok) {
				throw new Error('Failed to load quest progress');
			}
			questProgress = await progressResponse.json();

			if (questProgress.questions && questProgress.questions.length > dailyQuest.currentQuestion) {
				currentQuestion = questProgress.questions[dailyQuest.currentQuestion];
				showQuestion = true;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to load quest progress';
		}
	}

	async function activateQuest() {
		try {
			lastAnswerFeedback = null;
			const response = await fetch(`/api/quests/${dailyQuest.id}/activate`, {
				method: 'POST'
			});

			if (!response.ok) {
				throw new Error('Failed to activate quest');
			}

			await loadQuestData();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to activate quest';
		}
	}

	async function answerQuestion(choice: 'A' | 'B') {
		if (!currentQuestion || isAnswering) return;
		const answeredNumber = (dailyQuest?.currentQuestion ?? 0) + 1;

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

			if (!response.ok) {
				throw new Error('Failed to submit answer');
			}

			const result = await response.json();
			const passed = Boolean(result.correct);
			lastAnswerFeedback = { questionNumber: answeredNumber, correct: passed };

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

			await loadQuestData();

			if (result.questComplete || result.questCompleted) {
				showQuestion = false;
				showStatBoost = true;
			}
		} catch (err) {
			error = err instanceof Error ? err.message : 'Failed to submit answer';
			toast.error(error);
		} finally {
			isAnswering = false;
		}
	}

	async function reloadUserStats() {
		const statsResponse = await fetch('/api/character/stat-boost-points');
		if (statsResponse.ok) {
			userStats = await statsResponse.json();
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
		<div class="flex items-center justify-center py-16">
			<div class="text-center">
				<div
					class="mx-auto mb-4 h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent"
				></div>
				<p class="text-sm text-muted-foreground">Loading today's quest...</p>
			</div>
		</div>
	{:else if error}
		<Card class="border-destructive/40">
			<CardContent class="pt-6 text-center">
				<p class="font-semibold text-destructive">Error loading quest</p>
				<p class="mt-1 text-sm text-muted-foreground">{error}</p>
				<Button onclick={loadQuestData} class="mt-4">Try Again</Button>
			</CardContent>
		</Card>
	{:else}
		<div class="grid gap-6 lg:grid-cols-12">
			<!-- Main Quest Area -->
			<div class="space-y-4 lg:col-span-7">
				{#if lastAnswerFeedback}
					<div
						role="status"
						class="flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium {lastAnswerFeedback.correct
							? 'border-success/35 bg-success/10 text-success'
							: 'border-medium/35 bg-medium/10 text-medium'}"
					>
						{#if lastAnswerFeedback.correct}
							<CheckCircle2 class="h-4 w-4 shrink-0" />
							<span>
								Question {lastAnswerFeedback.questionNumber} passed! Your choice paid off.
							</span>
						{:else}
							<XCircle class="h-4 w-4 shrink-0" />
							<span>
								Question {lastAnswerFeedback.questionNumber} missed.
								{showQuestion ? 'On to the next encounter!' : 'Check your final quest rewards below.'}
							</span>
						{/if}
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
							lastAnswerFeedback = null;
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
