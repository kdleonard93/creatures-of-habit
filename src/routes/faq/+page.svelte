<script lang="ts">
	import { Card, CardContent, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { CircleQuestionMark } from '@lucide/svelte';

	const faqs = [
		{
			question: 'How do habit streaks work?',
			answer:
				"Streaks are tracked per habit based on its schedule. Daily habits must be completed every day, weekly habits on the same weekday as their start date, and custom habits on every assigned weekday. Missing a scheduled occurrence resets that habit's streak to 0."
		},
		{
			question: 'How are XP and Gold calculated when I complete a habit?',
			answer:
				'Base rewards depend on difficulty: Easy gives 10 XP and 5 Gold, Medium gives 20 XP and 10 Gold, and Hard gives 40 XP and 20 Gold. Consecutive completions add a +5% streak bonus per step up to 1.5x (at 10+ streak steps).'
		},
		{
			question: 'How do daily quests and stat checks work?',
			answer:
				'You get one 5-question narrative quest per day. Completing it grants 50 XP and 15 Gold, plus +100 bonus XP, 25 Gold, and 1 Stat Boost Point for answering at least 3 questions correctly. Passing all 5 probability-based stat checks awards 15 more Gold and an extra Stat Boost Point (up to 20 banked).'
		},
		{
			question: 'How do I earn and spend stat points?',
			answer:
				'You can spend Stat Boost Points earned from quests and Level Points earned every 5 creature levels (levels 5, 10, 15, and so on) from the Quests page. Base stats cap at 15 during character creation, and each level raises every base stat cap by +1 (15 + level) before racial, class, and gear bonuses.'
		},
		{
			question: 'What can I do with Gold?',
			answer:
				'Spend it in the Equipment Shop, under Character. You can wear one weapon, one armor, and one accessory at a time, and equipped gear adds to your stats for quest stat checks. New creatures start with a class weapon and armor already equipped.'
		},
		{
			question: 'Does the app use my local timezone?',
			answer:
				'Yes. Your browser timezone is synced automatically when you sign in so habit schedules, streaks, daily progress, daily quests, and companion nudges all follow your local day.'
		},
		{
			question: 'How can I contact support or request account deletion?',
			answer:
				'Use the Contact page or email contact@digitaldopamine.dev and we will get back to you.'
		}
	];
</script>

<svelte:head>
	<title>FAQ | Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-8 py-4">
	<div class="space-y-4 text-center">
		<div class="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
			<CircleQuestionMark class="h-3.5 w-3.5" />
			FAQ
		</div>
		<h1 class="font-display text-4xl font-bold tracking-tight text-foreground md:text-5xl">
			Frequently Asked Questions
		</h1>
		<p class="mx-auto max-w-2xl text-muted-foreground">
			Quick answers about habits, streaks, quests, stats, and your account.
		</p>
	</div>

	<div class="space-y-4">
		{#each faqs as item}
			<Card>
				<CardHeader>
					<CardTitle class="text-lg">{item.question}</CardTitle>
				</CardHeader>
				<CardContent>
					<p class="text-sm text-muted-foreground leading-relaxed">{item.answer}</p>
				</CardContent>
			</Card>
		{/each}
	</div>

	<div class="text-center pt-4">
		<p class="text-sm text-muted-foreground mb-4">Still have a question?</p>
		<Button href="/contact" variant="outline">Contact Us</Button>
	</div>
</div>
