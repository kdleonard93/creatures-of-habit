<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "$lib/components/ui/card";
	import { Button } from "$lib/components/ui/button";
	import { Badge } from "$lib/components/ui/badge";
	import { calculateStatCheckChance } from "$lib/shared/stats";
	import type { CreatureStats } from "$lib/types";

	interface QuestionData {
		id: string;
		questionText: string;
		choiceA: string;
		choiceB: string;
		requiredStat: string;
		difficultyThreshold: number;
		order: number;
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

	// Server stat checks roll against base stats; prefer baseStats when present.
	const statSource = $derived(userStats.baseStats ?? userStats);
	const userStatValue = $derived(statSource[question.requiredStat as keyof CreatureStats] || 0);
	const successChance = $derived(
		calculateStatCheckChance(userStatValue, question.difficultyThreshold) * 100
	);
	const statLabel = $derived(
		question?.requiredStat
			? question.requiredStat.charAt(0).toUpperCase() + question.requiredStat.slice(1)
			: 'Unknown'
	);

	function getStatColor(stat: string): string {
		const colors = {
			strength: 'bg-secondary-100 text-secondary-800',
			dexterity: 'bg-secondary-100 text-secondary-800',
			constitution: 'bg-secondary-100 text-secondary-800',
			intelligence: 'bg-secondary-100 text-secondary-800',
			wisdom: 'bg-secondary-100 text-secondary-800',
			charisma: 'bg-secondary-100 text-secondary-800'
		};
		return colors[stat as keyof typeof colors] || 'bg-gray-100 text-gray-800';
	}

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

<Card class="w-full max-w-2xl">
	<CardHeader>
		<div class="flex justify-between items-center">
			<CardTitle class="text-xl">Question {questionNumber} of {totalQuestions}</CardTitle>
			<div class="flex items-center gap-2">
				<Badge class={getStatColor(question?.requiredStat ?? '')}>
					{getStatIcon(question?.requiredStat ?? '')} {statLabel}
				</Badge>
			</div>
		</div>
		<CardDescription>
			Your {question?.requiredStat ?? 'stat'}: {userStatValue} | Success chance: ~{Math.round(successChance)}%
		</CardDescription>
	</CardHeader>
	
	<CardContent class="space-y-6">
		<!-- Question Text -->
		<div class="text-lg font-medium leading-relaxed">
			{question.questionText}
		</div>

		<!-- Choice Buttons -->
		<div class="grid gap-4">
			<Button 
				variant="outline" 
				class="h-auto p-4 text-left justify-start whitespace-normal"
				onclick={() => onAnswer('A')}
				disabled={isAnswering}
			>
				<div class="flex items-start gap-3">
					<div class="bg-blue-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-sm font-bold mt-0.5">
						A
					</div>
					<div class="flex-1">
						{question.choiceA}
					</div>
				</div>
			</Button>

			<Button 
				variant="outline" 
				class="h-auto p-4 text-left justify-start whitespace-normal"
				onclick={() => onAnswer('B')}
				disabled={isAnswering}
			>
				<div class="flex items-start gap-3">
					<div class="bg-green-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-sm font-bold mt-0.5">
						B
					</div>
					<div class="flex-1">
						{question.choiceB}
					</div>
				</div>
			</Button>
		</div>

		<!-- Hint about stat requirement -->
		<div class="text-sm text-muted-foreground bg-muted/50 p-3 rounded-md">
			💡 <strong>Tip:</strong> This question tests your <strong>{question.requiredStat}</strong>. 
			Higher {question.requiredStat} increases your chance of success!
		</div>

		{#if isAnswering}
			<div class="text-center text-muted-foreground">
				Processing your answer...
			</div>
		{/if}
	</CardContent>
</Card>
