<script lang="ts">
    import { Button } from "$lib/components/ui/button";
    import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "$lib/components/ui/card";
    import { Input } from "$lib/components/ui/input";
    import { Label } from "$lib/components/ui/label";
    import { ArrowRight, CheckCircle, Mail, Sparkles, Users } from "@lucide/svelte";
    import { toast } from "svelte-sonner";
    import { onMount } from "svelte";
    import type { WaitlistData } from "$lib/types";
	import { type PostHog, type CaptureResult, posthog } from 'posthog-js';


    const { data } = $props<{ data: WaitlistData }>();
    
    let email = $state('');
    let isSubmitting = $state(false);
    let redirectTo = $state('');
    // Optional time-to-submit signal. Set once on mount so a bot that posts
    // instantly can be told apart from a human. See docs/reports/06-abuse.md P-6.
    let renderedAt = $state('');
    onMount(() => {
        renderedAt = String(Date.now());
    });
    let errors = $state({
        email: "",
        general: ""
    });

    async function handleSubmit(event: Event) {
        event.preventDefault();
        const formData = new FormData(event.target as HTMLFormElement);
        const data = Object.fromEntries(formData.entries());

        async function anonymizeEmail(email: string): Promise<string> {
            const emailHash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(email));
            return Array.from(new Uint8Array(emailHash)).map(b => b.toString(16).padStart(2, '0')).join('');
        }

        try {
            isSubmitting = true;
            errors = {
                email: "",
                general: ""
            };
            const response = await fetch('/api/waitlist', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data)
            });
            const result = await response.json();
            if (!response.ok) {
                if (response.status === 400 && result?.error) {
                    errors.email = result.error;
                    toast.error(result.error, { duration: 4000 });
                } else {
                    errors.general = result?.error || "Failed to join waitlist";
                    toast.error(errors.general, { duration: 4000 });
                }
                return;
            }
            if (result.success) {
                const emailHash = await anonymizeEmail(data.email as string);
                

                if (result.alreadySignedUp) {
                    posthog.capture('waitlist_submission', {
                        email_hash: emailHash,
                        success: true,
                        alreadySignedUp: true,
                        redirectTo: null,
                        error: null
                    });
                    toast.warning('You\'re already on the waitlist! We\'ll notify you when we launch.', { 
                        duration: 5000 
                    });

                    return;
                }
                
                posthog.capture('waitlist_submission', {
                        email_hash: emailHash,
                        success: true,
                        alreadySignedUp: false,
                        redirectTo: result.redirectTo || null,
                        error: null
                });
                toast.success('Successfully joined waitlist!', { duration: 4000 });
                setTimeout(() => {
                    window.location.href = result.redirectTo || '/waitlist/thank-you';
                }, 1000);
            } else {
                const emailHash = await anonymizeEmail(data.email as string);
                posthog.capture('waitlist_submission', {
                        email_hash: emailHash,
                        success: false,
                        redirectTo: result.redirectTo || null,
                        error: result.error || "Failed to join waitlist"
                });
                errors.general = result.error || "Failed to join waitlist";
                toast.error(errors.general, { duration: 4000 });
            }
        } catch (error) {
            errors.general = "An unexpected error occurred. Please try again.";
            toast.error('An unexpected error occurred. Please try again.', { duration: 4000 });
            console.error('Waitlist submission error:', error);
            const emailHash = await anonymizeEmail(data.email as string);
            posthog.capture('waitlist_submission', {
                    email_hash: emailHash,
                    success: false,
                    redirectTo: null,
                    error: "An unexpected error occurred. Please try again."
            });
        } finally {
            isSubmitting = false;
        }
    }
</script>

<div class="space-y-16">
    <!-- Hero Section -->
    <section class="py-6 md:py-14">
        <div class="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            <div class="flex flex-col justify-center space-y-5 lg:col-span-7">
                <div class="space-y-3">
                    <h1 class="font-display text-4xl font-bold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
                        {data.title}
                    </h1>
                    <p class="max-w-xl text-base leading-relaxed text-muted-foreground md:text-lg">
                        {data.description}
                    </p>
                </div>
                <div class="flex flex-col gap-3 sm:flex-row">
                    <Button size="lg" href="#waitlist-form">
                        Join the Waitlist
                        <ArrowRight class="ml-2 h-4 w-4" />
                    </Button>
                    <Button size="lg" variant="outline" href="/how-to-play">
                        Learn More
                    </Button>
                </div>
                <div class="flex flex-wrap items-center gap-5 text-sm text-muted-foreground">
                    <div class="flex items-center gap-1.5">
                        <CheckCircle class="h-4 w-4 text-primary" />
                        <span>Launching Soon</span>
                    </div>
                    <div class="flex items-center gap-1.5">
                        <Users class="h-4 w-4 text-primary" />
                        <span>Join early adopters</span>
                    </div>
                </div>
            </div>
            <div class="flex items-center justify-center lg:col-span-5">
                <div class="relative w-full max-w-md">
                    <div class="relative overflow-hidden rounded-2xl border border-border/90 bg-card p-6 shadow-card">
                        <div class="mb-5 flex items-center gap-4">
                            <div class="flex h-14 w-14 items-center justify-center rounded-xl border border-primary/40 bg-primary/10">
                                <Sparkles class="h-7 w-7 text-primary" />
                            </div>
                            <div>
                                <h3 class="font-display text-xl font-bold text-foreground">Creatures of Habit</h3>
                                <div class="flex items-center gap-1.5 text-xs text-muted-foreground">
                                    <Mail class="h-3.5 w-3.5 text-primary" />
                                    <span>Early Access Waitlist</span>
                                </div>
                            </div>
                        </div>
                        <div class="space-y-2.5">
                            <div class="rounded-xl border border-border/70 bg-surface/60 p-3.5">
                                <p class="text-sm font-semibold text-foreground">Early Access</p>
                                <p class="text-xs text-muted-foreground">Beta features & launch perks</p>
                            </div>
                            <div class="rounded-xl border border-border/70 bg-surface/60 p-3.5">
                                <p class="text-sm font-semibold text-foreground">RPG Experience</p>
                                <p class="text-xs text-muted-foreground">Level up your creature with daily habits</p>
                            </div>
                            <div class="rounded-xl border border-border/70 bg-surface/60 p-3.5">
                                <p class="text-sm font-semibold text-foreground">Daily Quests</p>
                                <p class="text-xs text-muted-foreground">Earn bonus XP and permanent stat boosts</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </section>

    <!-- Waitlist Form Section -->
    <section id="waitlist-form" class="border-t border-border/70 py-12 md:py-16">
        <div class="mx-auto mb-10 max-w-2xl space-y-3 text-center">
            <div class="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
                Join the Waitlist
            </div>
            <h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
                Ready to Level Up Your Habits?
            </h2>
            <p class="text-base text-muted-foreground md:text-lg">
                Drop your email below and be the first to know when new features roll out.
            </p>
        </div>

        <div class="mx-auto max-w-md">
            <Card>
                <CardHeader>
                    <CardTitle>Reserve Your Spot</CardTitle>
                    <CardDescription>
                        We'll notify you as early access spots open up.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <form onsubmit={handleSubmit} class="space-y-4">
                        <div class="space-y-1.5">
                            <Label for="email">Email Address</Label>
                            <Input
                                id="email"
                                name="email"
                                type="email"
                                placeholder="your@email.com"
                                bind:value={email}
                                required
                                disabled={isSubmitting}
                            />
                        </div>

                        {#if errors.general}
                            <div class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                                {errors.general}
                            </div>
                        {/if}

                        {#if errors.email}
                            <div class="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                                {errors.email}
                            </div>
                        {/if}

                        <Button
                            type="submit"
                            class="w-full"
                            size="lg"
                            disabled={isSubmitting}
                        >
                            {#if isSubmitting}
                                Joining...
                            {:else}
                                Join Waitlist
                                <ArrowRight class="ml-2 h-4 w-4" />
                            {/if}
                        </Button>

                        <!-- Hidden redirect input for client-side navigation -->
                        <input type="hidden" name="redirectTo" bind:value={redirectTo} />
                        <input type="hidden" name="renderedAt" value={renderedAt} />

                        <!-- Honeypot: off-screen, out of the tab order, must stay empty. -->
                        <div class="absolute -left-[9999px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                            <label for="website">Website</label>
                            <input type="text" id="website" name="website" tabindex="-1" autocomplete="off" />
                        </div>
                    </form>
                </CardContent>
            </Card>
        </div>
    </section>

    <!-- Features Preview -->
    <section class="border-t border-border/70 py-12 md:py-16">
        <div class="mx-auto mb-10 max-w-2xl space-y-3 text-center">
            <div class="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-primary">
                What to Expect
            </div>
            <h2 class="font-display text-3xl font-bold tracking-tight text-foreground md:text-4xl">
                Built for Real Consistency
            </h2>
            <p class="text-base text-muted-foreground md:text-lg">
                Here's a look at the core features waiting inside.
            </p>
        </div>
        <div class="mx-auto grid max-w-5xl grid-cols-1 gap-6 md:grid-cols-3">
            <Card>
                <CardHeader class="pb-6">
                    <div class="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/15 text-primary">
                        <Sparkles class="h-5 w-5" />
                    </div>
                    <CardTitle>Habit RPG System</CardTitle>
                    <CardDescription>
                        Turn daily habits into an engaging role-playing game
                    </CardDescription>
                </CardHeader>
            </Card>
            <Card>
                <CardHeader class="pb-6">
                    <div class="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-success/15 text-success">
                        <CheckCircle class="h-5 w-5" />
                    </div>
                    <CardTitle>XP & Leveling</CardTitle>
                    <CardDescription>
                        Earn experience points and watch your character grow
                    </CardDescription>
                </CardHeader>
            </Card>
            <Card>
                <CardHeader class="pb-6">
                    <div class="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
                        <Users class="h-5 w-5" />
                    </div>
                    <CardTitle>Community Features</CardTitle>
                    <CardDescription>
                        Share your progress and build habits alongside friends
                    </CardDescription>
                </CardHeader>
            </Card>
        </div>
    </section>
</div>
