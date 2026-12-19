<script lang="ts">
	import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '$lib/components/ui/card';
	import { GlobeLock } from '@lucide/svelte';
</script>

<svelte:head>
	<title>Privacy Policy | Creatures of Habit</title>
</svelte:head>

<div class="container mx-auto py-8 space-y-8 max-w-4xl">
	<div class="text-center space-y-4 mb-12">
		<div class="inline-flex items-center gap-2 bg-primary/10 text-primary px-4 py-2 rounded-full text-sm font-medium mb-4">
			<GlobeLock class="h-4 w-4" />
			<span>Legal</span>
		</div>
		<h1 class="text-4xl md:text-5xl font-bold bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent mb-4">
			Privacy Policy
		</h1>
		<p class="text-lg text-muted-foreground max-w-2xl mx-auto">
			Last Updated: December 19, 2026
		</p>
	</div>

	<Card class="border-0 shadow-lg bg-card/80 backdrop-blur-sm">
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
						<li>Gameplay data: your creature profile, stats, habits, completions, streaks, daily progress, and daily quest answers.</li>
						<li>Preferences and timezone: your notification settings and browser IANA timezone so daily schedules match your local day.</li>
						<li>Contact and waitlist submissions: the name, email, and message you submit on our public forms.</li>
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
						<li><strong>Transactional email:</strong> We use Resend to send email verification links, password resets, username recovery, contact notifications, and opt-in habit reminders.</li>
						<li><strong>Analytics and error tracking:</strong> We use PostHog (proxied via this site) to measure pageviews, web vitals, and unexpected 5xx application errors. Signed-in analytics use your opaque user ID rather than your email or username, and session recording is disabled.</li>
					</ul>
				</section>

				<section>
					<h2 class="text-xl font-semibold mb-3 text-primary">4. Data Sharing and Retention</h2>
					<p class="text-muted-foreground">
						We do not sell your personal information. Daily progress tracker rows older than 30 days are automatically pruned. Account and habit records are retained while your account remains active.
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
