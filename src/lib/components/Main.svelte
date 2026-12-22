<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Progress } from '$lib/components/ui/progress';
	import { svgLogo } from '$lib/assets/appLogo';
	import {
		ArrowRight,
		Award,
		Calendar,
		CheckCircle,
		Clock,
		Dumbbell,
		Sparkles,
		Target,
		Trophy
	} from '@lucide/svelte';
</script>

<!-- Hero Section -->
<section class="py-8 md:py-16 lg:py-20">
	<div class="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
		<div class="flex flex-col justify-center space-y-6 lg:col-span-7">
			<div class="space-y-4">
				<div
					class="inline-flex w-fit items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3.5 py-1 text-xs font-semibold uppercase tracking-wider text-primary"
				>
					<Sparkles class="h-3.5 w-3.5" />
					RPG Habit Tracker
				</div>
				<h1
					class="font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl"
				>
					Level Up Your Life with <span class="text-primary">Creatures of Habit</span>
				</h1>
				<p class="max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
					Transform your daily routines into an RPG adventure. Build lasting streaks, earn XP, and
					grow your creature companion through interactive daily quests.
				</p>
			</div>
			<div class="flex flex-col gap-3 sm:flex-row">
				<Button size="lg" href="/signup">
					Start Your Journey
					<ArrowRight class="ml-2 h-4 w-4" />
				</Button>
				<Button size="lg" variant="outline" href="/how-to-play">How It Works</Button>
			</div>
		</div>

		<div class="flex items-center justify-center lg:col-span-5">
			<div class="relative w-full max-w-md">
				<div
					class="relative overflow-hidden rounded-2xl border border-border/90 bg-card p-6 shadow-card"
				>
					<div class="mb-5 flex items-center justify-between gap-4">
						<div class="flex items-center gap-3.5">
							<div
								class="flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl border border-primary/40 bg-primary/10 p-1.5"
							>
								{@html svgLogo}
							</div>
							<div>
								<h3 class="font-display text-xl font-bold text-foreground">Krag the Ironclad</h3>
								<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
									<Trophy class="h-3.5 w-3.5 text-primary" />
									<span>Level 15 Orc Warrior</span>
								</div>
							</div>
						</div>
						<Badge variant="default" class="font-mono">LVL 15</Badge>
					</div>

					<div class="space-y-4 rounded-xl border border-border/70 bg-surface/60 p-4">
						<div class="space-y-1.5">
							<div class="flex items-center justify-between text-xs">
								<span class="text-muted-foreground">XP Progress</span>
								<span class="font-mono font-semibold text-foreground tabular-nums">450 / 500 XP</span>
							</div>
							<Progress value={90} class="h-2.5" />
						</div>
						<div class="space-y-1.5">
							<div class="flex items-center justify-between text-xs">
								<span class="text-muted-foreground">Daily Streak Bonus</span>
								<span class="font-mono font-semibold text-success tabular-nums">24 days (+50%)</span>
							</div>
							<Progress value={80} class="h-2.5" />
						</div>
						<div class="space-y-1.5">
							<div class="flex items-center justify-between text-xs">
								<span class="text-muted-foreground">Today's Habits</span>
								<span class="font-mono font-semibold text-foreground tabular-nums">4 / 5</span>
							</div>
							<Progress value={80} class="h-2.5" />
						</div>
					</div>

					<div class="mt-5 grid grid-cols-3 gap-2.5">
						<div
							class="flex flex-col items-center rounded-xl border border-border/70 bg-surface/50 p-3"
						>
							<Award class="h-5 w-5 text-primary" />
							<span class="mt-1.5 font-mono text-xs font-semibold text-foreground">4 Races</span>
						</div>
						<div
							class="flex flex-col items-center rounded-xl border border-border/70 bg-surface/50 p-3"
						>
							<Calendar class="h-5 w-5 text-accent" />
							<span class="mt-1.5 font-mono text-xs font-semibold text-foreground">Daily Quests</span>
						</div>
						<div
							class="flex flex-col items-center rounded-xl border border-border/70 bg-surface/50 p-3"
						>
							<Sparkles class="h-5 w-5 text-success" />
							<span class="mt-1.5 font-mono text-xs font-semibold text-foreground">8 Classes</span>
						</div>
					</div>
				</div>
				<div
					class="pointer-events-none absolute -right-6 -top-6 -z-10 h-32 w-32 rounded-full bg-primary/20 blur-2xl"
				></div>
				<div
					class="pointer-events-none absolute -bottom-6 -left-6 -z-10 h-32 w-32 rounded-full bg-accent/20 blur-2xl"
				></div>
			</div>
		</div>
	</div>
</section>

<!-- Features Section -->
<section class="border-t border-border/70 py-14 md:py-20">
	<div class="space-y-10">
		<div class="mx-auto max-w-2xl space-y-3 text-center">
			<div
				class="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary"
			>
				Key Features
			</div>
			<h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
				Turn Habits into Adventures
			</h2>
			<p class="text-base text-muted-foreground md:text-lg">
				Everything you need to stay consistent, wrapped in crisp tabletop RPG progression.
			</p>
		</div>

		<div class="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
						<Target class="h-5 w-5" />
					</div>
					<CardTitle>Habit Tracking</CardTitle>
					<CardDescription>
						Create daily, weekly, and custom-day habits across Easy, Medium, and Hard difficulties.
					</CardDescription>
				</CardHeader>
			</Card>
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
						<Trophy class="h-5 w-5" />
					</div>
					<CardTitle>XP & Leveling</CardTitle>
					<CardDescription>
						Earn XP and Gold for every completed habit and level up your creature companion.
					</CardDescription>
				</CardHeader>
			</Card>
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-success/15 text-success">
						<Dumbbell class="h-5 w-5" />
					</div>
					<CardTitle>Streak System</CardTitle>
					<CardDescription>
						Build momentum with schedule-aware streaks that grant up to +50% bonus XP.
					</CardDescription>
				</CardHeader>
			</Card>
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
						<Sparkles class="h-5 w-5" />
					</div>
					<CardTitle>Character Progression</CardTitle>
					<CardDescription>
						Customize your creature with 4 races, 8 classes, gear from the Equipment Shop, and 6 core stats.
					</CardDescription>
				</CardHeader>
			</Card>
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
						<Clock class="h-5 w-5" />
					</div>
					<CardTitle>Daily Quests</CardTitle>
					<CardDescription>
						Take on 5-question narrative encounters with stat checks for bonus XP, Gold, and stat points.
					</CardDescription>
				</CardHeader>
			</Card>
			<Card>
				<CardHeader class="space-y-3 pb-6">
					<div class="flex h-10 w-10 items-center justify-center rounded-xl bg-success/15 text-success">
						<CheckCircle class="h-5 w-5" />
					</div>
					<CardTitle>Daily Progress</CardTitle>
					<CardDescription>
						Watch today's completion bar climb in real time, aligned cleanly to your local timezone.
					</CardDescription>
				</CardHeader>
			</Card>
		</div>
	</div>
</section>

<!-- How It Works Section -->
<section class="border-t border-border/70 py-14 md:py-20">
	<div class="space-y-10">
		<div class="mx-auto max-w-2xl space-y-3 text-center">
			<div
				class="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary"
			>
				Simple Process
			</div>
			<h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
				How Creatures of Habit Works
			</h2>
			<p class="text-base text-muted-foreground md:text-lg">
				Get started in minutes and begin building momentum that sticks.
			</p>
		</div>

		<div class="grid grid-cols-1 gap-6 md:grid-cols-3">
			<Card class="p-6 text-center">
				<div
					class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary font-mono text-xl font-bold text-primary-foreground"
				>
					1
				</div>
				<h3 class="font-display text-xl font-semibold text-foreground">Create Habits</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">
					Set up your habits with daily, weekly, or custom schedules and pick their difficulty.
				</p>
			</Card>
			<Card class="p-6 text-center">
				<div
					class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary font-mono text-xl font-bold text-primary-foreground"
				>
					2
				</div>
				<h3 class="font-display text-xl font-semibold text-foreground">Complete Tasks</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">
					Check off habits as you finish them in real life to earn XP and Gold and extend your streak.
				</p>
			</Card>
			<Card class="p-6 text-center">
				<div
					class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary font-mono text-xl font-bold text-primary-foreground"
				>
					3
				</div>
				<h3 class="font-display text-xl font-semibold text-foreground">Level Up</h3>
				<p class="mt-2 text-sm leading-relaxed text-muted-foreground">
					Tackle daily quests, invest stat points, and watch your creature grow stronger.
				</p>
			</Card>
		</div>
	</div>
</section>

<!-- Testimonials Section -->
<section class="border-t border-border/70 py-14 md:py-20">
	<div class="space-y-10">
		<div class="mx-auto max-w-2xl space-y-3 text-center">
			<div
				class="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary"
			>
				Testimonials
			</div>
			<h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
				What Adventurers Are Saying
			</h2>
		</div>

		<div class="grid grid-cols-1 gap-6 md:grid-cols-3">
			<Card>
				<CardHeader>
					<div class="flex items-center gap-3.5">
						<div
							class="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15 font-display text-lg font-bold text-primary"
						>
							S
						</div>
						<div>
							<CardTitle class="text-base">Sarah K.</CardTitle>
							<CardDescription>Level 22 Habit Master</CardDescription>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					<p class="text-sm leading-relaxed text-muted-foreground">
						"I've tried many habit trackers, but the RPG elements in Creatures of Habit make it so
						much more engaging. I've maintained my exercise routine for 3 months now!"
					</p>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<div class="flex items-center gap-3.5">
						<div
							class="flex h-11 w-11 items-center justify-center rounded-xl bg-accent/15 font-display text-lg font-bold text-accent"
						>
							M
						</div>
						<div>
							<CardTitle class="text-base">Michael T.</CardTitle>
							<CardDescription>Level 18 Quest Seeker</CardDescription>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					<p class="text-sm leading-relaxed text-muted-foreground">
						"The streak system has been a game-changer for me. I'm now on a 45-day meditation
						streak, and I can feel the difference in my daily life."
					</p>
				</CardContent>
			</Card>
			<Card>
				<CardHeader>
					<div class="flex items-center gap-3.5">
						<div
							class="flex h-11 w-11 items-center justify-center rounded-xl bg-success/15 font-display text-lg font-bold text-success"
						>
							J
						</div>
						<div>
							<CardTitle class="text-base">Jamie L.</CardTitle>
							<CardDescription>Level 25 Achievement Hunter</CardDescription>
						</div>
					</div>
				</CardHeader>
				<CardContent>
					<p class="text-sm leading-relaxed text-muted-foreground">
						"I love how the app turns mundane tasks into fun challenges. The XP system makes me
						excited to complete my habits each day!"
					</p>
				</CardContent>
			</Card>
		</div>
	</div>
</section>

<!-- CTA Section -->
<section class="py-10">
	<Card class="overflow-hidden border-primary/30 bg-card p-8 text-center sm:p-12">
		<div class="mx-auto max-w-2xl space-y-5">
			<h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
				Ready to Transform Your Habits?
			</h2>
			<p class="text-base text-muted-foreground md:text-lg">
				Create your creature companion today and start turning everyday consistency into progress.
			</p>
			<div class="flex flex-col justify-center gap-3 pt-2 sm:flex-row">
				<Button size="lg" href="/signup">
					Start Your Journey
					<ArrowRight class="ml-2 h-4 w-4" />
				</Button>
				<Button size="lg" variant="outline" href="/login">Log In</Button>
			</div>
		</div>
	</Card>
</section>
