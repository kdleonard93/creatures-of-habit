<script lang="ts">
    import { enhance } from '$app/forms';
    import { Button } from "$lib/components/ui/button";
    import { Input } from "$lib/components/ui/input";
    import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "$lib/components/ui/card";
    import { toast } from 'svelte-sonner';
    import { toastActionError } from '$lib/client/formToast';
    import type { ActionData } from './$types';

    const props = $props<{ form: ActionData }>();
    let isSubmitting = $state(false);
</script>

<svelte:head>
    <title>Forgot Username | Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-md py-6">
    <Card>
        <CardHeader class="space-y-1">
            <CardTitle class="text-2xl">Forgot Username</CardTitle>
            <CardDescription>Enter your email address and we'll send you your username.</CardDescription>
        </CardHeader>
        <CardContent>
            <form 
                method="POST"
                class="space-y-4"
                use:enhance={(() => {
                    isSubmitting = true;
                    
                    return async ({ result }) => {
                        isSubmitting = false;
                        
                        toastActionError(result);

                        if (result.type === 'failure') {
                            if (result.data) {
                                toast.error(String(result.data.message), {
                                    description: "Please check your email and try again.",
                                    duration: 5000
                                });
                            }
                            return;
                        } else if (result.type === 'success') {
                            toast.success("Request received", {
                                description: "If an account matches that email, we'll email your username. Check your inbox or try again shortly.",
                                duration: 5000
                            });
                        }
                    };
                })}
            >
                <div class="space-y-2">
                    <label for="email" class="text-sm font-medium">
                        Email Address
                    </label>
                    <Input
                        type="email"
                        id="email"
                        name="email"
                        required
                        placeholder="Enter your email address"
                    />
                </div>

                <Button type="submit" disabled={isSubmitting} class="w-full">
                    {#if isSubmitting}
                        Sending...
                    {:else}
                        Send Username
                    {/if}
                </Button>

                <div class="text-center text-sm text-muted-foreground">
                    <p>
                        Remember your username? 
                        <a href="/login" class="text-primary hover:underline">Login</a>
                    </p>
                </div>
            </form>
        </CardContent>
    </Card>
</div>
