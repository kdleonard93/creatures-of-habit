<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { Button } from '$lib/components/ui/button';
	import { Progress } from '$lib/components/ui/progress';
	import { DAILY_REWARDED_HABIT_LIMIT } from '$lib/shared/economy';
	import { classSkills } from '$lib/data/classSkills';
	const standardSkill = classSkills.warrior;
	const engineerSkill = classSkills.engineer;
	import { 
		Trophy, 
		Target, 
		Star, 
		Zap, 
		Award, 
		TrendingUp, 
		Calendar, 
		CheckCircle,
		Gamepad2,
		Sword,
		Shield,
		Sparkles,
		Crown,
		ArrowRight
	} from '@lucide/svelte';
</script>

<svelte:head>
	<title>How to Play | Creatures of Habit</title>
</svelte:head>

<div class="space-y-10">
	<!-- Hero Section -->
	<div class="mx-auto max-w-2xl space-y-4 text-center">
		<div class="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
			<Gamepad2 class="h-3.5 w-3.5" />
			Game Guide
		</div>
		<h1 class="font-display text-4xl font-bold tracking-tight text-foreground md:text-5xl">
			How to Play
		</h1>
		<p class="text-base text-muted-foreground md:text-lg">
			Learn how to master habit streaks, daily quests, and creature progression.
		</p>
	</div>

	<!-- Quick Start Section -->
	<Card class="border-primary/25">
		<CardHeader>
			<div class="flex items-center gap-2">
				<Zap class="h-5 w-5 text-primary" />
				<CardTitle class="text-2xl">Quick Start Guide</CardTitle>
			</div>
			<CardDescription>
				Get started in just a few simple steps
			</CardDescription>
		</CardHeader>
		<CardContent class="space-y-4">
			<div class="grid gap-4 md:grid-cols-3">
				<div class="flex flex-col items-center rounded-xl border border-border/80 bg-surface/60 p-5 text-center">
					<div class="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15">
						<span class="font-mono font-bold text-primary">1</span>
					</div>
					<h3 class="mb-2 font-semibold text-foreground">Create an Account & Creature</h3>
					<p class="text-sm text-muted-foreground">
						Start your journey by creating an account and customizing your creature.
					</p>
				</div>
				<div class="flex flex-col items-center rounded-xl border border-border/80 bg-surface/60 p-5 text-center">
					<div class="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15">
						<span class="font-mono font-bold text-primary">2</span>
					</div>
					<h3 class="mb-2 font-semibold text-foreground">Create Your First Habit... Or Six</h3>
					<p class="text-sm text-muted-foreground">
						Set your schedule and difficulty to start earning XP right away.
					</p>
				</div>
				<div class="flex flex-col items-center rounded-xl border border-border/80 bg-surface/60 p-5 text-center">
					<div class="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-primary/15">
						<span class="font-mono font-bold text-primary">3</span>
					</div>
					<h3 class="mb-2 font-semibold text-foreground">Complete Habits & Tackle Quests</h3>
					<p class="text-sm text-muted-foreground">
						Check off habits, run your daily quest, and spend stat points as you level up.
					</p>
				</div>
			</div>
		</CardContent>
	</Card>

	<!-- Core Mechanics Section -->
	<div class="grid md:grid-cols-2 gap-6">
		<!-- Habits & XP -->
		<Card>
			<CardHeader>
				<div class="flex items-center gap-2">
					<Target class="h-5 w-5 text-icon" />
					<CardTitle>Habits & Experience</CardTitle>
				</div>
			</CardHeader>
			<CardContent class="space-y-4">
				<div class="space-y-2">
					<h4 class="font-semibold flex items-center gap-2">
						<CheckCircle class="h-4 w-4 text-primary" />
						Creating Habits
					</h4>
					<p class="text-sm text-muted-foreground">
						Build your daily routine by creating habits with customizable difficulties. Completed habits can earn experience points (XP) to level up your creature. Choose from easy, medium, or hard difficulties based on your commitment level.
					</p>
				</div>
				<div class="space-y-2">
					<h4 class="font-semibold flex items-center gap-2">
						<Star class="h-4 w-4 text-primary" />
						Earning XP
					</h4>
					<p class="text-sm text-muted-foreground">
						Complete habits to earn XP based on difficulty: Easy (10 XP), Medium (20 XP), or Hard (40 XP), plus 5, 10, or 20 Gold. Maintain streaks to boost both: gain +5% per consecutive scheduled occurrence, up to a maximum 50% bonus at 10+ streak steps!
					</p>
					<p class="text-sm text-muted-foreground">
						The first {DAILY_REWARDED_HABIT_LIMIT} completed habits each local day pay XP and Gold. Later completions that day still count for streaks and active days, but pay no habit XP or Gold. Activity milestone Gold is still paid in full.
					</p>
					<div class="bg-muted/50 p-3 rounded-lg">
						<div class="flex justify-between text-sm mb-1">
							<span>Example Progress</span>
							<span>75/100 XP</span>
						</div>
						<Progress value={75} class="h-2" />
					</div>
				</div>
			</CardContent>
		</Card>

		<!-- Levels & Progression -->
		<Card>
			<CardHeader>
				<div class="flex items-center gap-2">
					<TrendingUp class="h-5 w-5 text-primary" />
					<CardTitle>Levels & Progression</CardTitle>
				</div>
			</CardHeader>
			<CardContent class="space-y-4">
				<div class="space-y-2">
					<h4 class="font-semibold flex items-center gap-2">
						<Crown class="h-4 w-4 text-primary" />
						Leveling Up
					</h4>
					<p class="text-sm text-muted-foreground">
						Your creature levels up as you accumulate XP. Level 2 requires 25 XP, Level 5 needs 303 XP, and the 25 x (level - 1)<sup>1.8</sup> curve keeps each milestone meaningful. Every level raises your base stat cap by +1 (15 + level), and every 5 levels grants +1 allocatable Level Stat Point.
					</p>
				</div>
				<div class="space-y-2">
					<h4 class="font-semibold flex items-center gap-2">
						<Trophy class="h-4 w-4 text-primary" />
						Stat Boost Points
					</h4>
					<p class="text-sm text-muted-foreground">
						Earn 1 stat boost point every time you answer at least 3 of the 5 quest questions correctly, and grab a bonus point when your creature passes all five stat checks (max 2 per quest, up to 20 banked). Spend quest and level points together to raise any base stat up to your current level cap (15 + level).
					</p>
				</div>
				<div class="space-y-2">
					<h4 class="font-semibold flex items-center gap-2">
						<Award class="h-4 w-4 text-primary" />
						Activity Milestones
					</h4>
					<p class="text-sm text-muted-foreground">
						Every day you complete at least one habit counts as an active day in your time zone. Reach 3, 7, 14, 30, 60, 100, 180, or 365 active days to unlock a permanent milestone badge and earn 25 to 1,000 Gold. Missing days never takes a milestone away. Track your progress on Character Details.
					</p>
				</div>
				<div class="flex items-center gap-2 bg-primary/10 p-3 rounded-lg">
					<Award class="h-5 w-5 text-primary" />
					<div>
						<p class="font-medium text-sm">Streak Mastery</p>
						<p class="text-xs text-muted-foreground">Maintain a 10+ occurrence streak for max XP bonus</p>
					</div>
				</div>
			</CardContent>
		</Card>
	</div>

	<!-- Character System -->
	<Card>
		<CardHeader>
			<div class="flex items-center gap-2">
				<Sword class="h-5 w-5 text-accent" />
				<CardTitle class="text-2xl">Character & Creature System</CardTitle>
			</div>
			<CardDescription>
				Customize your avatar and choose your path
			</CardDescription>
		</CardHeader>
		<CardContent>
			<div class="grid gap-6 md:grid-cols-2">
				<div class="space-y-4">
					<h3 class="flex items-center gap-2 font-semibold text-foreground">
						<Sparkles class="h-4 w-4 text-accent" />
						Your Creature Companion
					</h3>
					<p class="text-sm text-muted-foreground">
						Your creature is your habit-building companion that grows with you! It has six core stats (Strength, Dexterity, Constitution, Intelligence, Wisdom, and Charisma) that affect quest outcomes and define your play style.
					</p>
					<p class="text-sm text-muted-foreground">
						Every creature starts with a class weapon and armor already equipped. Spend Gold in the Equipment Shop on better weapons, armor, and accessories. Equipped gear adds to your stats, so it helps with quest stat checks.
					</p>
				</div>
				<div class="space-y-4">
					<h3 class="font-semibold flex items-center gap-2">
						<Shield class="h-5 w-5 text-primary" />
						Races & Classes
					</h3>
					<p class="text-sm text-muted-foreground">
						Choose from 4 races (Human, Orc, Elf, Dwarf) and 8 classes (Warrior, Wizard, Brawler, Cleric, Assassin, Archer, Alchemist, Engineer). Each provides unique stat bonuses and lore flavor to shape your companion's strengths.
					</p>
					<div class="grid grid-cols-2 gap-2">
						<div class="bg-muted p-2 rounded text-center text-sm">Orc Warrior</div>
						<div class="bg-muted p-2 rounded text-center text-sm">Elf Wizard</div>
					</div>
                    <div class="bg-gradient-to-r from-primary/10 to-secondary/10 p-4 rounded-lg border border-primary/20">
						<p class="text-sm font-medium">💡 Pro Tip</p>
						<p class="text-xs text-muted-foreground mt-1">
							Allocate stats that complement your race and class bonuses for maximum effectiveness in quests!
						</p>
					</div>
				</div>
			</div>
		</CardContent>
	</Card>

	<!-- Quest System -->
	<Card class="border-primary/20">
		<CardHeader>
			<div class="flex items-center gap-2">
				<Target class="h-6 w-6 text-primary" />
				<CardTitle class="text-2xl">Quest System</CardTitle>
			</div>
			<CardDescription>
				Embark on narrative adventures to earn bonus rewards
			</CardDescription>
		</CardHeader>
		<CardContent class="space-y-4">
			<div class="grid md:grid-cols-2 gap-6">
				<div class="space-y-3">
					<h3 class="font-semibold">How Quests Work</h3>
					<p class="text-sm text-muted-foreground">
						Each quest presents 5 story-driven questions where your creature's stats determine success. Answer correctly and pass stat checks to maximize rewards!
					</p>
					<div class="space-y-2">
						<div class="flex items-start gap-2 text-sm">
							<Zap class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							<span class="text-muted-foreground">Base reward: 50 XP and 15 Gold per quest</span>
						</div>
						<div class="flex items-start gap-2 text-sm">
							<Star class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							<span class="text-muted-foreground">Bonus: +100 XP and +25 Gold for 3+ correct answers</span>
						</div>
						<div class="flex items-start gap-2 text-sm">
							<Award class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							<span class="text-muted-foreground">Stat boosts: +1 point for 3+ correct answers, an additional +1 (and +15 Gold) for passing all 5 stat checks</span>
						</div>
					</div>
				</div>
				<div class="space-y-3">
					<h3 class="font-semibold">Stat Checks</h3>
					<p class="text-sm text-muted-foreground">
						Questions test your creature's six stats: Strength, Dexterity, Constitution, Intelligence, Wisdom, and Charisma. Higher stats improve your chances of success!
					</p>
					<div class="bg-gradient-to-r from-primary/10 to-secondary/10 p-4 rounded-lg border border-primary/20">
						<p class="text-sm font-medium">💡 Pro Tip</p>
						<p class="text-xs text-muted-foreground mt-1">
							Balance your stat allocation to handle diverse quest challenges. Specializing too much may leave you vulnerable!
						</p>
					</div>
				</div>
			</div>
		</CardContent>
	</Card>

	<!-- Weekly Boss Fights -->
	<Card class="border-hard/20">
		<CardHeader><div class="flex items-center gap-2"><Sword class="h-6 w-6 text-accent" /><CardTitle class="text-2xl">Weekly Boss Fights</CardTitle></div><CardDescription>Turn your planned habits into a weekly boss battle</CardDescription></CardHeader>
		<CardContent class="space-y-3 text-sm text-muted-foreground">
			<p>Start a fight from the Quests page any day from Monday to Sunday. The plan saves active, non-archived habits due from today through Sunday, counts at most 10 planned hits per day, and needs at least 5 planned hits.</p>
			<p>A planned completion hits for 100 damage plus a bonus from your class's two primary effective stats, capped between 0 and 25. Boss health is 70 per planned hit.</p>
			<p>The boss card uses your current max HP from Character Details. You can miss about 30% of your planned hits with average health at the start of the fight. Higher Constitution, a tougher class, and gear can raise that to 50%, and low health can drop it to 20%. Your miss allowance is set when you start. Each miss lowers your remaining HP, and the fight ends at 0.</p>
			<p>Every class also has a boss skill you can use from level 1 on the boss card. Completing planned hits charges it automatically: each charge takes max(2, ceil(planned hits x {standardSkill.chargePercent} / 100)) landed hits, or {engineerSkill.chargePercent}% for Engineers. You can save charges for later, up to {standardSkill.maxUses} uses per fight ({engineerSkill.maxUses} for Engineers). Skills check their condition first, then restore health and strike or empower your next hits, and using one never counts as a hit. The card shows what the skill will do before you press the button.</p>
			<p>Winning pays 150 XP and 100 Gold; losing pays 50 XP and 25 Gold, or nothing with no hits. Losing never removes progress, and boss rewards ignore the daily habit limit.</p>
		</CardContent>
	</Card>

	<!-- Difficulty & Strategy -->
	<div class="grid md:grid-cols-3 gap-4">
		<Card class="border-success/20">
			<CardHeader class="pb-3">
				<CardTitle class="text-lg flex items-center gap-2">
					<div class="h-3 w-3 rounded-full bg-easy"></div>
					Easy Habits
				</CardTitle>
			</CardHeader>
			<CardContent>
				<p class="text-sm text-muted-foreground mb-3">
					Perfect for building momentum! Easy habits are simple tasks like drinking water, making your bed, or a 5-minute walk. Great for beginners or adding quick wins to your day.
				</p>
				<div class="text-xs bg-success/10 text-success p-2 rounded">
					Reward: 10 XP + 5 Gold (15 XP + 7 Gold with max streak)
				</div>
			</CardContent>
		</Card>

		<Card class="border-primary/20">
			<CardHeader class="pb-3">
				<CardTitle class="text-lg flex items-center gap-2">
					<div class="h-3 w-3 rounded-full bg-medium"></div>
					Medium Habits
				</CardTitle>
			</CardHeader>
			<CardContent>
				<p class="text-sm text-muted-foreground mb-3">
					The sweet spot! Medium habits require meaningful effort like 30 minutes of exercise, reading for 20 minutes, or completing a work task. Balanced challenge with solid rewards.
				</p>
				<div class="text-xs bg-primary/10 text-medium p-2 rounded">
					Reward: 20 XP + 10 Gold (30 XP + 15 Gold with max streak)
				</div>
			</CardContent>
		</Card>

		<Card class="border-secondary/20">
			<CardHeader class="pb-3">
				<CardTitle class="text-lg flex items-center gap-2">
					<div class="h-3 w-3 rounded-full bg-hard"></div>
					Hard Habits
				</CardTitle>
			</CardHeader>
			<CardContent>
				<p class="text-sm text-muted-foreground mb-3">
					For the ambitious! Hard habits are challenging commitments like intensive workouts, major projects, or significant study sessions. Maximum effort, maximum rewards!
				</p>
				<div class="text-xs bg-hard/15 text-hard p-2 rounded">
					Reward: 40 XP + 20 Gold (60 XP + 30 Gold with max streak)
				</div>
			</CardContent>
		</Card>
	</div>

	<!-- Tips & Strategies -->
	<Card>
		<CardHeader>
			<div class="flex items-center gap-2">
				<Sparkles class="h-6 w-6 text-primary" />
				<CardTitle class="text-2xl">Tips & Strategies</CardTitle>
			</div>
			<CardDescription>
				Master these techniques to maximize your progress
			</CardDescription>
		</CardHeader>
		<CardContent>
			<div class="grid md:grid-cols-2 gap-6">
				<div class="space-y-4">
					<h3 class="font-semibold">Building Momentum</h3>
					<ul class="space-y-2 text-sm text-muted-foreground">
						<li class="flex items-start gap-2">
							<CheckCircle class="h-4 w-4 text-success mt-0.5 flex-shrink-0" />
							Start with 2-3 easy habits to build confidence and establish a routine
						</li>
						<li class="flex items-start gap-2">
							<CheckCircle class="h-4 w-4 text-success mt-0.5 flex-shrink-0" />
							Maintain streaks for bonus XP: reach 10+ consecutive scheduled occurrences for the maximum 50% XP boost
						</li>
						<li class="flex items-start gap-2">
							<CheckCircle class="h-4 w-4 text-success mt-0.5 flex-shrink-0" />
							Mix difficulty levels to balance challenge and consistency
						</li>
					</ul>
				</div>
				<div class="space-y-4">
					<h3 class="font-semibold">Advanced Strategies</h3>
					<ul class="space-y-2 text-sm text-muted-foreground">
						<li class="flex items-start gap-2">
							<Target class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							Complete quests regularly for 50-150 XP, up to 55 Gold, and valuable stat boost points
						</li>
						<li class="flex items-start gap-2">
							<Target class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							Invest stat boost points strategically to improve quest success rates
						</li>
						<li class="flex items-start gap-2">
							<Target class="h-4 w-4 text-primary mt-0.5 flex-shrink-0" />
							Align your stats with your race/class bonuses for synergistic benefits
						</li>
					</ul>
				</div>
			</div>
		</CardContent>
	</Card>

	<!-- Call to Action -->
	<Card class="bg-gradient-to-r from-primary/10 via-secondary/10 to-primary/10 border-primary/20">
		<CardContent class="text-center py-8">
			<h2 class="text-2xl font-bold mb-4">Ready to Start Your Journey?</h2>
			<p class="text-muted-foreground mb-6 max-w-2xl mx-auto">
				Transform your daily routine into an epic adventure. Build lasting habits, level up your creature companion, and become the hero of your own story. Every habit completed is a step towards a better you!
			</p>
			<div class="flex flex-col sm:flex-row gap-4 justify-center">
				<Button size="lg" href="/signup" class="flex items-center gap-2">
					<Calendar class="h-4 w-4" />
					Create Your Account
					<ArrowRight class="h-4 w-4" />
				</Button>
				<Button size="lg" variant="outline" href="/dashboard">
					Go to Dashboard
				</Button>
			</div>
		</CardContent>
	</Card>
</div>
