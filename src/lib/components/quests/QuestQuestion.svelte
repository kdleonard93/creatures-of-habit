<script lang="ts">
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { calculateStatCheckChance } from '$lib/shared/stats';
	import type { CreatureStats } from '$lib/types';

	interface QuestionData {
		id: string;
		questionText: string;
		choiceA: string;
		choiceB: string;
		requiredStat: string;
		difficultyThreshold: number;
		questionNumber?: number;
	}

	type QuestUserStats = CreatureStats & { baseStats?: CreatureStats };

	const {
		question,
		userStats,
		questionNumber,
		totalQuestions,
		onAnswer,
		isAnswering = false
	} = $props<{
		question: QuestionData;
		userStats: QuestUserStats;
		questionNumber: number;
		totalQuestions: number;
		onAnswer: (choice: 'A' | 'B') => void;
		isAnswering?: boolean;
	}>();

	// Server stat checks roll against effective stats (base + race + class + equipped gear).
	const userStatValue = $derived(userStats[question.requiredStat as keyof CreatureStats] || 0);
	const successChance = $derived(
		calculateStatCheckChance(userStatValue, question.difficultyThreshold) * 100
	);
	const statLabel = $derived(
		question?.requiredStat
			? question.requiredStat.charAt(0).toUpperCase() + question.requiredStat.slice(1)
			: 'Unknown'
	);

	function getStatIcon(stat: string): string {
		const icons = {
			strength: '💪',
			dexterity: '🏃',
			constitution: '❤️',
			intelligence: '🧠',
			wisdom: '🦉',
			charisma: '💬'
		};
		return icons[stat as keyof typeof icons] || '⭐';
	}
</script>

<Card class="w-full">
	<CardHeader class="border-b border-border/70 p-4 sm:p-6 sm:pb-5">
		<div class="flex flex-wrap items-center justify-between gap-3">
			<CardTitle
				tag="h2"
				id="quest-question-heading"
				tabindex={-1}
				class="text-xl focus:outline-none sm:text-2xl"
			>
				Question {questionNumber} of {totalQuestions}
			</CardTitle>
			<Badge variant="accent" class="gap-1">
				<span>{getStatIcon(question?.requiredStat ?? '')}</span>
				<span>{statLabel} Check</span>
			</Badge>
		</div>
		<CardDescription class="font-mono text-xs tabular-nums">
			Your {question?.requiredStat ?? 'stat'}: {userStatValue} | Success chance: ~{Math.round(
				successChance
			)}%
		</CardDescription>
	</CardHeader>

	<CardContent class="space-y-4 p-4 sm:space-y-6 sm:p-6">
		<!-- Question Text -->
		<div
			class="rounded-xl border border-border/80 bg-surface/60 p-4 text-base font-medium leading-relaxed text-foreground sm:p-5 sm:text-lg"
		>
			{question.questionText}
		</div>

		<!-- Choice Buttons -->
		<div class="grid gap-3.5">
			<Button
				variant="outline"
				class="h-auto justify-start whitespace-normal rounded-xl border-border/90 bg-card p-4 text-left hover:border-primary/60 hover:bg-surface"
				onclick={() => onAnswer('A')}
				disabled={isAnswering}
			>
				<div class="flex items-start gap-3.5">
					<div
						class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary font-mono text-xs font-bold text-primary-foreground"
					>
						A
					</div>
					<div class="flex-1 text-sm font-medium leading-relaxed text-foreground sm:text-base">
						{question.choiceA}
					</div>
				</div>
			</Button>

			<Button
				variant="outline"
				class="h-auto justify-start whitespace-normal rounded-xl border-border/90 bg-card p-4 text-left hover:border-accent/60 hover:bg-surface"
				onclick={() => onAnswer('B')}
				disabled={isAnswering}
			>
				<div class="flex items-start gap-3.5">
					<div
						class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent font-mono text-xs font-bold text-accent-foreground"
					>
						B
					</div>
					<div class="flex-1 text-sm font-medium leading-relaxed text-foreground sm:text-base">
						{question.choiceB}
					</div>
				</div>
			</Button>
		</div>

		<!-- Hint about stat requirement -->
		<div
			class="hidden rounded-xl border border-border/70 bg-surface/40 px-4 py-3 text-sm leading-relaxed text-muted-foreground sm:block"
		>
			<strong class="text-foreground">Tip:</strong> This encounter tests your
			<strong class="capitalize text-foreground">{question.requiredStat}</strong>. Higher
			{question.requiredStat} improves your odds of passing the stat check.
		</div>

		{#if isAnswering}
			<div class="text-center text-sm text-muted-foreground">Processing your answer...</div>
		{/if}
	</CardContent>
</Card>
