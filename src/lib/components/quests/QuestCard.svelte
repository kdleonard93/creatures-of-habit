<script lang="ts">
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge, type Variant as BadgeVariant } from '$lib/components/ui/badge';
	import { Progress } from '$lib/components/ui/progress';
	import { STAT_BOOST_POINT_CAP } from '$lib/shared/stats';
	import QuestTimer from './QuestTimer.svelte';

	interface QuestData {
		id: string;
		title: string;
		description: string;
		narrative: string;
		difficulty?: 'easy' | 'medium' | 'hard' | null;
		status: 'available' | 'active' | 'completed';
		currentQuestion: number;
		totalQuestions: number;
		correctAnswers: number;
		statChecksPassed?: number;
		expRewardBase: number;
		expRewardBonus: number;
		activatedAt?: string;
		completedAt?: string;
	}

	const { quest, onActivate, onContinue } = $props<{
		quest: QuestData;
		onActivate?: () => void;
		onContinue?: () => void;
	}>();

	const progressPercentage = $derived((quest.currentQuestion / quest.totalQuestions) * 100);
	const isCompleted = $derived(quest.status === 'completed');
	const isActive = $derived(quest.status === 'active');
	const isAvailable = $derived(quest.status === 'available');

	const resolvedDifficulty = $derived<'easy' | 'medium' | 'hard'>(
		quest.difficulty === 'easy' || quest.difficulty === 'medium' || quest.difficulty === 'hard'
			? quest.difficulty
			: quest.expRewardBase <= 30
				? 'easy'
				: quest.expRewardBase <= 60
					? 'medium'
					: 'hard'
	);

	function getDifficultyVariant(difficulty: 'easy' | 'medium' | 'hard'): BadgeVariant {
		return difficulty;
	}

	function getDifficultyText(difficulty: 'easy' | 'medium' | 'hard'): string {
		if (difficulty === 'easy') return 'Easy';
		if (difficulty === 'medium') return 'Medium';
		return 'Hard';
	}

	const earnedStatBoostPoints = $derived(
		(quest.correctAnswers >= 3 ? 1 : 0) +
			((quest.statChecksPassed ?? 0) >= quest.totalQuestions ? 1 : 0)
	);
</script>

<Card class="w-full">
	<CardHeader class="border-b border-border/70 pb-5">
		<div class="flex items-start justify-between gap-4">
			<div class="min-w-0 flex-1 space-y-1">
				<div class="flex flex-wrap items-center gap-2">
					{#if isAvailable}
						<Badge variant="accent">Daily Quest Ready</Badge>
					{:else if isActive}
						<Badge variant="default">In Progress</Badge>
					{:else if isCompleted}
						<Badge variant="success">Completed</Badge>
					{/if}
					<Badge variant={getDifficultyVariant(resolvedDifficulty)}>
						{getDifficultyText(resolvedDifficulty)}
					</Badge>
				</div>
				<CardTitle class="pt-1 text-2xl">{quest.title}</CardTitle>
				<CardDescription>{quest.description}</CardDescription>
			</div>
		</div>
	</CardHeader>

	<CardContent class="space-y-5 pt-5">
		<!-- Quest Narrative -->
		<div
			class="rounded-xl border border-border/80 bg-surface/70 p-4 text-sm leading-relaxed text-foreground/90"
		>
			{quest.narrative}
		</div>

		{#if isCompleted}
			<div class="border-t border-border/70 pt-3">
				<QuestTimer />
			</div>
		{/if}

		<!-- Progress Bar (for active quests) -->
		{#if isActive}
			<div class="space-y-2 rounded-xl border border-border/80 bg-surface/50 p-4">
				<div class="flex justify-between text-sm font-medium">
					<span>Progress</span>
					<span class="font-mono tabular-nums">{quest.currentQuestion}/{quest.totalQuestions}</span>
				</div>
				<Progress value={progressPercentage} class="h-2.5" />
				<div class="font-mono text-xs text-muted-foreground tabular-nums">
					Correct answers: {quest.correctAnswers}
				</div>
			</div>
		{/if}

		<!-- Completion Status -->
		{#if isCompleted}
			<div class="space-y-2.5 rounded-xl border border-success/30 bg-success/10 p-4">
				<div class="flex flex-wrap items-center gap-2">
					<Badge variant="success">Completed</Badge>
					<span class="font-mono text-sm font-medium text-foreground tabular-nums">
						{quest.correctAnswers}/{quest.totalQuestions} correct
					</span>
				</div>
				<div class="space-y-1 text-sm">
					<span class="font-semibold text-foreground">Rewards earned:</span>
					<div class="text-muted-foreground">
						• <span class="font-mono font-semibold text-foreground tabular-nums"
							>{quest.expRewardBase + (quest.correctAnswers >= 3 ? quest.expRewardBonus : 0)} EXP</span
						>
						{#if earnedStatBoostPoints > 0}
							• Up to {earnedStatBoostPoints} Stat Boost {earnedStatBoostPoints === 1
								? 'Point'
								: 'Points'} (capped at {STAT_BOOST_POINT_CAP} banked)
						{/if}
					</div>
				</div>
			</div>
		{/if}

		<!-- Reward Preview (for available quests) -->
		{#if isAvailable}
			<div class="space-y-1.5 rounded-xl border border-border/80 bg-surface/50 p-4 text-sm">
				<span class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Potential rewards
				</span>
				<div class="space-y-1 text-xs leading-relaxed text-muted-foreground sm:text-sm">
					<div>
						• Base: <span class="font-mono font-semibold text-foreground tabular-nums"
							>{quest.expRewardBase} EXP</span
						>
					</div>
					<div>
						• Bonus (3+ correct): <span class="font-mono font-semibold text-foreground tabular-nums"
							>+{quest.expRewardBonus} EXP</span
						> + 1 Stat Boost Point
					</div>
					<div>
						• All {quest.totalQuestions} stat checks passed: +1 Stat Boost Point (max {STAT_BOOST_POINT_CAP} banked)
					</div>
				</div>
			</div>
		{/if}

		<!-- Action Buttons -->
		<div class="flex gap-2 pt-1">
			{#if isAvailable && onActivate}
				<Button onclick={onActivate} size="lg" class="flex-1">Start Quest</Button>
			{:else if isActive && onContinue}
				<Button onclick={onContinue} size="lg" class="flex-1">Continue Quest</Button>
			{:else if isCompleted}
				<Button disabled variant="secondary" size="lg" class="flex-1">Quest Complete</Button>
			{/if}
		</div>
	</CardContent>
</Card>
