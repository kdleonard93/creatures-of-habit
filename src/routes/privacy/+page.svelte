<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { GlobeLock } from '@lucide/svelte';
</script>

<svelte:head>
	<title>Privacy Policy | Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-4xl space-y-8 py-4">
	<div class="mb-8 space-y-4 text-center">
		<div class="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-primary">
			<GlobeLock class="h-3.5 w-3.5" />
			<span>Legal</span>
		</div>
		<h1 class="font-display text-4xl font-bold tracking-tight text-foreground md:text-5xl">
			Privacy Policy
		</h1>
		<p class="mx-auto max-w-2xl text-base text-muted-foreground">
			Last Updated: December 21, 2026
		</p>
	</div>

	<Card>
		<CardHeader class="pb-4 border-b">
			<CardTitle class="text-2xl font-bold flex items-center gap-2">
				<span class="bg-primary/10 p-2 rounded-lg">
					<GlobeLock class="h-5 w-5 text-primary" />
				</span>
				<span>How We Handle Your Data</span>
			</CardTitle>
			<CardDescription>
				What Creatures of Habit collects, why we collect it, and how you can reach us.
			</CardDescription>
		</CardHeader>
		<CardContent class="pt-6">
			<div class="space-y-8">
				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">1. Information You Provide</h2>
					<ul class="list-disc list-inside space-y-2 text-muted-foreground ml-4">
						<li>Account details: email address, username, age, and a bcrypt-hashed password (we never store plaintext passwords).</li>
						<li>Gameplay data: your creature profile, stats, Gold balance, equipment, habits, completions, streaks, daily progress, and daily quest answers.</li>
						<li>Preferences and timezone: your notification settings and browser IANA timezone so daily schedules match your local day.</li>
						<li>Contact and waitlist submissions: the name, email, and message you submit on our public forms. Waitlist signups also record the client IP address, browser user agent, and referral source for anti-abuse and attribution.</li>
					</ul>
				</section>

				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">2. Cookies and Sessions</h2>
					<p class="text-muted-foreground">
						We use an HTTP-only session cookie (<code class="text-foreground">auth-session</code>) to keep you signed in. Only a SHA-256 hash of the token is stored in our database. We do not use advertising or cross-site tracking cookies.
					</p>
				</section>

				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">3. Service Providers</h2>
					<ul class="list-disc list-inside space-y-2 text-muted-foreground ml-4">
						<li><strong>Database and hosting:</strong> Application data is stored in Turso (libSQL) and served from Railway.</li>
						<li><strong>Transactional email:</strong> We use Resend to send email verification links, password resets, username recovery, contact notifications, and opt-in habit reminder digests.</li>
						<li><strong>AI content generation:</strong> When enabled, we use OpenRouter to generate daily RPG quests, companion nudges for stale habits, and weekly boss story beats. Quest prompts include your creature's name, race, class, level, stats, and preset background. Boss story prompts include your creature's sanitized name, race, class, and level plus the boss's name and theme. When habit reminders are enabled in Settings, scheduled nudge prompts also include stale habit titles, schedule metadata, and missed-occurrence counts. We never send your email address, username, password, custom background text, or habit notes to OpenRouter, and we send OpenRouter's <code class="text-foreground">data_collection: deny</code> routing flag so upstream providers do not retain or train on prompts. You can turn off habit reminders or individual channels anytime in <a href="/settings" class="text-primary hover:underline">Settings</a>.</li>
						<li><strong>Analytics and error tracking:</strong> We use PostHog (proxied via this site) to measure pageviews, web vitals, unexpected 5xx application errors, AI generation latency/cost metrics, and account-linked product funnel events (such as habit nudge delivery/opens and habit completions using opaque user and habit IDs and counts). We do not send emails, usernames, or raw AI prompts to PostHog, and session recording is disabled.</li>
					</ul>
				</section>

				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">4. Data Sharing and Retention</h2>
					<p class="text-muted-foreground">
						We do not sell your personal information. Expired sessions, password reset tokens, and email verification tokens are automatically pruned. Account and habit records are retained while your account remains active.
					</p>
				</section>

				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">5. Your Choices and Contact</h2>
					<p class="text-muted-foreground mb-3">
						You can manage notification preferences in <a href="/settings" class="text-primary hover:underline">Settings</a>. To request an export or deletion of your account data, email us at:
					</p>
					<div class="bg-muted/50 p-4 rounded-lg">
						<p class="font-medium">
							Email: <a href="mailto:contact@digitaldopamine.dev" class="text-primary hover:underline">contact@digitaldopamine.dev</a>
						</p>
					</div>
				</section>
			</div>
		</CardContent>
	</Card>
</div>
