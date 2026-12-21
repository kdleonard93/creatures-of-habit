<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '$lib/components/ui/button';
	import {
		Card,
		CardContent,
		CardDescription,
		CardHeader,
		CardTitle
	} from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Switch } from '$lib/components/ui/switch';
	import ThemePicker from '$lib/components/ThemePicker.svelte';
	import { toast } from 'svelte-sonner';
	import { toastActionError } from '$lib/client/formToast';
	import type { PageData } from './$types';

	const { data } = $props<{ data: PageData }>();

	const DEFAULT_NOTIFICATIONS = {
		email: false,
		push: false,
		inApp: true,
		reminders: true
	};

	let passwordLoading = $state(false);
	let notificationLoading = $state(false);
	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');

	function getNotificationState(value: number | undefined, defaultValue: boolean): boolean {
		return value !== undefined ? !!value : defaultValue;
	}

	let emailNotifications = $derived(
		getNotificationState(data.preferences?.emailNotifications, DEFAULT_NOTIFICATIONS.email)
	);
	let pushNotifications = $derived(
		getNotificationState(data.preferences?.pushNotifications, DEFAULT_NOTIFICATIONS.push)
	);
	let inAppNotifications = $derived(
		getNotificationState(data.preferences?.inAppNotifications, DEFAULT_NOTIFICATIONS.inApp)
	);
	let reminderNotifications = $derived(
		getNotificationState(data.preferences?.reminderNotifications, DEFAULT_NOTIFICATIONS.reminders)
	);

	let passwordsMatch = $derived(newPassword === confirmPassword);
	let canSubmitPassword = $derived(
		currentPassword && newPassword && confirmPassword && passwordsMatch && !passwordLoading
	);
</script>

<svelte:head>
	<title>Account Settings - Creatures of Habit</title>
</svelte:head>

<div class="mx-auto max-w-3xl space-y-8">
	<div class="space-y-1 border-b border-border/70 pb-6">
		<h1 class="font-display text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
			Account Settings
		</h1>
		<p class="text-sm text-muted-foreground sm:text-base">
			Customize your theme, notification preferences, and account security.
		</p>
	</div>

	<!-- Appearance & Theme -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-4">
			<CardTitle class="text-xl">Appearance</CardTitle>
			<CardDescription>
				Choose your preferred color palette and dark or light mode. Saved locally in your browser.
			</CardDescription>
		</CardHeader>
		<CardContent class="pt-5">
			<ThemePicker />
		</CardContent>
	</Card>

	<!-- Notification Preferences -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-4">
			<CardTitle class="text-xl">Notification Preferences</CardTitle>
			<CardDescription>Manage how you receive reminders and updates</CardDescription>
		</CardHeader>
		<CardContent class="pt-5">
			<form
				class="space-y-4"
				action="?/updateNotifications"
				method="POST"
				use:enhance={() => {
					notificationLoading = true;
					return async ({ result, update }) => {
						if (result.type === 'error') {
							toastActionError(result, "Notifications didn't update.");
						} else if (result.type === 'success') {
							// Refresh layout and page data so NotificationManager picks up the new preferences immediately.
							await update({ reset: false });
							toast.success('Notifications Updated Successfully.');
						} else if (result.type === 'failure' && result.data) {
							const errorMessage = result.data.message as string;
							toast.error(errorMessage || "Notifications didn't update.");
						} else {
							toast.error("Notifications didn't update.");
						}
						notificationLoading = false;
					};
				}}
			>
				<div class="divide-y divide-border/70 rounded-xl border border-border/80 bg-surface/40">
					<div class="flex items-center justify-between gap-4 p-4">
						<div class="space-y-0.5">
							<Label for="email-notifications" id="email-notifications-label">
								Email Notifications
							</Label>
							<p class="text-xs text-muted-foreground">Receive account and habit updates via email</p>
						</div>
						<Switch
							id="email-notifications"
							aria-labelledby="email-notifications-label"
							checked={emailNotifications}
							onCheckedChange={(checked) => {
								emailNotifications = checked;
							}}
						/>
						<input type="hidden" name="emailNotifications" value={String(emailNotifications)} />
					</div>

					<div class="flex items-center justify-between gap-4 p-4">
						<div class="space-y-0.5">
							<Label for="push-notifications" id="push-notifications-label">
								Push Notifications
							</Label>
							<p class="text-xs text-muted-foreground">Receive real-time browser notifications</p>
						</div>
						<Switch
							id="push-notifications"
							aria-labelledby="push-notifications-label"
							checked={pushNotifications}
							onCheckedChange={(checked) => {
								pushNotifications = checked;
							}}
						/>
						<input type="hidden" name="pushNotifications" value={String(pushNotifications)} />
					</div>

					<div class="flex items-center justify-between gap-4 p-4">
						<div class="space-y-0.5">
							<Label for="in-app-notifications" id="in-app-notifications-label">
								In-App Notifications
							</Label>
							<p class="text-xs text-muted-foreground">
								Show creature nudges and updates in the notification bell
							</p>
						</div>
						<Switch
							id="in-app-notifications"
							aria-labelledby="in-app-notifications-label"
							checked={inAppNotifications}
							onCheckedChange={(checked) => {
								inAppNotifications = checked;
							}}
						/>
						<input
							type="hidden"
							name="inAppNotifications"
							value={String(inAppNotifications)}
						/>
					</div>

					<div class="flex items-center justify-between gap-4 p-4">
						<div class="space-y-0.5">
							<Label for="reminder-notifications" id="reminder-notifications-label">
								Habit Reminders
							</Label>
							<p class="text-xs text-muted-foreground">Get nudges for scheduled habits</p>
						</div>
						<Switch
							id="reminder-notifications"
							aria-labelledby="reminder-notifications-label"
							checked={reminderNotifications}
							onCheckedChange={(checked) => {
								reminderNotifications = checked;
							}}
						/>
						<input
							type="hidden"
							name="reminderNotifications"
							value={String(reminderNotifications)}
						/>
					</div>
				</div>

				<Button type="submit" variant="default" disabled={notificationLoading}>
					{notificationLoading ? 'Updating...' : 'Save Notifications'}
				</Button>
			</form>
		</CardContent>
	</Card>

	<!-- Password Change Section -->
	<Card>
		<CardHeader class="border-b border-border/70 pb-4">
			<CardTitle class="text-xl">Change Password</CardTitle>
			<CardDescription>Update your account password</CardDescription>
		</CardHeader>
		<CardContent class="pt-5">
			<form
				class="space-y-4"
				action="?/updatePassword"
				method="POST"
				use:enhance={() => {
					passwordLoading = true;
					return async ({ result }) => {
						if (result.type === 'error') {
							toastActionError(result, 'Failed to update password.');
						} else if (result.type === 'success') {
							currentPassword = newPassword = confirmPassword = '';
							toast.success('Password updated successfully');
						} else if (result.type === 'failure' && result.data) {
							const errorMessage = result.data.message as string;
							toast.error(errorMessage || 'Failed to update password.');
						} else {
							toast.error('Failed to update password.');
						}
						passwordLoading = false;
					};
				}}
			>
				<div class="space-y-1.5">
					<Label for="currentPassword">Current Password</Label>
					<Input
						id="currentPassword"
						name="currentPassword"
						type="password"
						bind:value={currentPassword}
						required
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="newPassword">New Password</Label>
					<Input
						id="newPassword"
						name="newPassword"
						type="password"
						bind:value={newPassword}
						required
					/>
				</div>

				<div class="space-y-1.5">
					<Label for="confirmPassword">Confirm New Password</Label>
					<Input
						id="confirmPassword"
						name="confirmPassword"
						type="password"
						bind:value={confirmPassword}
						required
					/>
					{#if confirmPassword && !passwordsMatch}
						<p class="text-xs font-medium text-destructive">Passwords do not match</p>
					{/if}
				</div>

				<Button type="submit" disabled={!canSubmitPassword} variant="default">
					{passwordLoading ? 'Updating...' : 'Update Password'}
				</Button>
			</form>
		</CardContent>
	</Card>
</div>
