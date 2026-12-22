<script lang="ts">
    import { Button } from "$lib/components/ui/button";
    import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "$lib/components/ui/card";
    import { CheckCircle, ArrowRight, Sparkles, Users, Calendar, Coins, Loader, CheckCheck } from "@lucide/svelte";

    export let data: {
        potentialHeroes: {
            usersJoined: number;
            launchDate: string;
            treasureChestsFound: number;
        };
        alreadySignedUp: boolean;
    };

</script>

<svelte:head>
    <title>Thank You | Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-2xl py-8 text-center">
    <!-- Success Icon -->
    <div class="mb-7 flex justify-center">
        <div class="relative">
            <div class="flex h-20 w-20 items-center justify-center rounded-2xl border border-primary/30 bg-primary/15">
                <CheckCircle class="h-10 w-10 text-primary" />
            </div>
            <div class="absolute -right-2 -top-2">
                <Sparkles class="h-5 w-5 animate-pulse text-primary" />
            </div>
        </div>
    </div>

    <!-- Main Content -->
    <div class="space-y-4">
        <h1 class="font-display text-4xl font-bold tracking-tight text-foreground md:text-5xl">
            {#if data.alreadySignedUp}
                You're already on the list!
            {:else}
                You're on the list!
            {/if}
        </h1>
        <p class="mx-auto max-w-lg text-base text-muted-foreground md:text-lg">
            {#if data.alreadySignedUp}
                We already have your email in our system. We'll notify you when we launch in {data.potentialHeroes.launchDate}.
            {:else}
                Thank you for joining the Creatures of Habit waitlist. We'll send you an email when we launch in {data.potentialHeroes.launchDate}.
            {/if}
        </p>
    </div>

    <!-- Stats Cards -->
    <div class="mx-auto mt-10 grid max-w-lg grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
            <CardContent class="p-4 text-center">
                <Users class="mx-auto mb-2 h-5 w-5 text-primary" />
                <div class="font-mono text-2xl font-bold text-foreground tabular-nums">{data.potentialHeroes.usersJoined.toLocaleString()}</div>
                <div class="text-xs text-muted-foreground">Users Joined</div>
            </CardContent>
        </Card>
        <Card>
            <CardContent class="p-4 text-center">
                <Calendar class="mx-auto mb-2 h-5 w-5 text-primary" />
                <div class="font-mono text-2xl font-bold text-foreground tabular-nums">{data.potentialHeroes.launchDate}</div>
                <div class="text-xs text-muted-foreground">Launch Target</div>
            </CardContent>
        </Card>
        <Card>
            <CardContent class="p-4 text-center">
                <Coins class="mx-auto mb-2 h-5 w-5 text-primary" />
                <div class="font-mono text-2xl font-bold text-foreground tabular-nums">{data.potentialHeroes.treasureChestsFound}</div>
                <div class="text-xs text-muted-foreground">Chests Found</div>
            </CardContent>
        </Card>
    </div>

    <!-- Next Steps Card -->
    <Card class="mx-auto mt-10 max-w-md text-left">
        <CardHeader>
            <CardTitle class="flex items-center gap-2">
                <CheckCircle class="h-5 w-5 text-primary" />
                What's Next?
            </CardTitle>
            <CardDescription>
                While you wait for launch, here's what you can expect:
            </CardDescription>
        </CardHeader>
        <CardContent class="space-y-3">
            <div class="flex items-start gap-3">
                <div class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-success"></div>
                <p class="text-sm text-muted-foreground"><strong class="text-foreground">Phase 1:</strong> Core Gamification <CheckCheck class="inline h-4 w-4 text-success" /> (Habit tracking & streaks)</p>
            </div>
            <div class="flex items-start gap-3">
                <div class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-primary"></div>
                <p class="text-sm text-muted-foreground"><strong class="text-foreground">Phase 2:</strong> Advanced RPG Elements <Loader class="inline h-4 w-4 text-accent" /> (Character evolution & daily quests)</p>
            </div>
            <div class="flex items-start gap-3">
                <div class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-primary"></div>
                <p class="text-sm text-muted-foreground"><strong class="text-foreground">Phase 3:</strong> Engagement & Analytics (Habit insights & AI quests)</p>
            </div>
            <div class="flex items-start gap-3">
                <div class="mt-1.5 h-2 w-2 flex-shrink-0 rounded-full bg-primary"></div>
                <p class="text-sm text-muted-foreground"><strong class="text-foreground">Phase 4:</strong> Launch Preparation (Polish & mobile support)</p>
            </div>
        </CardContent>
    </Card>

    <!-- CTA -->
    <div class="mt-10">
        <Button size="lg" href="/how-to-play">
            Learn More About the App
            <ArrowRight class="ml-2 h-4 w-4" />
        </Button>
    </div>

    <!-- Footer -->
    <div class="mt-12 border-t border-border/70 pt-6">
        <p class="text-sm text-muted-foreground">
            Questions? Contact us at <a href="mailto:contact@digitaldopamine.dev" class="text-primary hover:underline">contact@digitaldopamine.dev</a>
        </p>
    </div>
</div>
