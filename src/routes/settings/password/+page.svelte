<script lang="ts">
    import { enhance } from "$app/forms";
    import { Button } from "$lib/components/ui/button";
    import { Input } from "$lib/components/ui/input";
    import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "$lib/components/ui/card";
    import { toast } from 'svelte-sonner';
    import { toastActionError } from '$lib/client/formToast';
    import type { ActionData } from './$types';

    const props = $props<{ form: ActionData }>();
    let isSubmitting = $state(false);
    let formElement = $state<HTMLFormElement | null>(null);

    $effect(() => {
        if (props.form?.success) {
            toast.success('Password updated successfully');
            formElement?.reset();
        } else if (props.form?.message) {
            toast.error(props.form.message);
        }
    });
</script>

<div class="mx-auto max-w-md py-6">
    <Card>
        <CardHeader class="space-y-1">
            <CardTitle class="text-2xl">Change Password</CardTitle>
            <CardDescription>Update your account password</CardDescription>
        </CardHeader>
        <CardContent>
            <form
                bind:this={formElement}
                method="POST"
                class="space-y-4"
                use:enhance={({ formElement: submittedForm }) => {
                    isSubmitting = true;

                    return async ({ result }) => {
                        isSubmitting = false;

                        toastActionError(result);

                        if (result.type === 'failure') {
                            const message =
                                typeof result.data?.message === 'string'
                                    ? result.data.message
                                    : 'Failed to update password.';
                            toast.error(message);
                            return;
                        }
                        if (result.type === 'success') {
                            toast.success('Password updated successfully');
                            submittedForm.reset();
                            return;
                        }
                        if (result.type === 'redirect') {
                            window.location.href = result.location;
                        }
                    };
                }}
            >
                <div class="space-y-2">
                    <label for="currentPassword" class="text-sm font-medium">
                        Current Password
                    </label>
                    <Input
                        type="password"
                        id="currentPassword"
                        name="currentPassword"
                        required
                        autocomplete="current-password"
                        placeholder="Enter your current password"
                    />
                </div>

                <div class="space-y-2">
                    <label for="newPassword" class="text-sm font-medium">
                        New Password
                    </label>
                    <Input
                        type="password"
                        id="newPassword"
                        name="newPassword"
                        required
                        autocomplete="new-password"
                        placeholder="Enter your new password"
                    />
                </div>

                <div class="space-y-2">
                    <label for="confirmPassword" class="text-sm font-medium">
                        Confirm New Password
                    </label>
                    <Input
                        type="password"
                        id="confirmPassword"
                        name="confirmPassword"
                        required
                        autocomplete="new-password"
                        placeholder="Confirm your new password"
                    />
                </div>

                <Button type="submit" disabled={isSubmitting} class="w-full">
                    {#if isSubmitting}
                        Updating Password...
                    {:else}
                        Update Password
                    {/if}
                </Button>
            </form>
        </CardContent>
    </Card>
</div>