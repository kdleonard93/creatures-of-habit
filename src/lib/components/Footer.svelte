<script lang="ts">
	const currentYear = new Date().getFullYear();

	const footerLinks = {
		product: [
			{ label: 'Features', href: '/features' },
			{ label: 'How to Play', href: '/how-to-play' },
			{ label: 'FAQ', href: '/faq' },
			{ label: 'Waitlist', href: '/waitlist' }
		],
		support: [
			{ label: 'Terms of Service', href: '/terms' },
			{ label: 'Privacy Policy', href: '/privacy' },
			{ label: 'Contact', href: '/contact' }
		]
	};
</script>

<footer class="mt-16 border-t border-border/80 bg-card/50">
	<div class="container mx-auto px-4 py-10 sm:px-6 md:py-12">
		<div class="grid grid-cols-1 gap-8 md:grid-cols-3">
			<div class="space-y-3">
				<h2 class="font-display text-xl font-bold tracking-tight text-foreground">
					Creatures of Habit
				</h2>
				<p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
					Turn everyday consistency into creature progression, daily quests, and lasting momentum.
				</p>
			</div>

			<div class="space-y-3">
				<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Product
				</h3>
				<ul class="space-y-2">
					{#each footerLinks.product as link}
						<li>
							<a
								href={link.href}
								class="text-sm text-muted-foreground transition-colors hover:text-primary"
							>
								{link.label}
							</a>
						</li>
					{/each}
				</ul>
			</div>

			<div class="space-y-3">
				<h3 class="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
					Support & Legal
				</h3>
				<ul class="space-y-2">
					{#each footerLinks.support as link}
						<li>
							<a
								href={link.href}
								class="text-sm text-muted-foreground transition-colors hover:text-primary"
							>
								{link.label}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		</div>

		<div class="mt-10 border-t border-border/70 pt-6">
			<p class="text-xs text-muted-foreground">
				© {currentYear} Creatures of Habit. All rights reserved.
			</p>
		</div>
	</div>
</footer>
