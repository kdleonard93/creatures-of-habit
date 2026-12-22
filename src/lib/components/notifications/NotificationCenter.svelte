<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fly, scale } from 'svelte/transition';
	import { Bell, Check, Sparkles, X } from '@lucide/svelte';
	import { toast } from 'svelte-sonner';
	import { notifications } from '$lib/notifications/NotificationStore';
	import HabitNotification from '$lib/components/habits/HabitNotification.svelte';
	import { Button } from '$lib/components/ui/button';
	import type { Notifications } from '$lib/types';
	import { notificationManager } from '$lib/notifications/NotificationManager';

	interface InboxNotification {
		id: string;
		type: 'habit_nudge' | 'reminder' | 'achievement' | 'system';
		habitId: string | null;
		title: string;
		body: string;
		readAt: string | null;
		createdAt: string;
	}

	let showPanel = $state(false);
	let localNotifications = $state<Notifications[]>([]);
	let inboxNotifications = $state<InboxNotification[]>([]);
	let unreadCount = $state(0);
	let inAppEnabled = $state(true);
	let loadingInbox = $state(false);
	let inboxError = $state('');
	let pendingMutations = $state(0);
	let isBulkMutating = $state(false);
	let wrapperEl: HTMLDivElement | undefined = $state();
	let triggerWrapEl: HTMLSpanElement | undefined = $state();

	// Monotonic GET sequence and mutation epoch prevent superseded snapshots
	// or out-of-order responses from overwriting newer state.
	let fetchSeq = 0;
	let mutationEpoch = 0;
	const pendingItemIds = new Set<string>();

	const totalBadgeCount = $derived(unreadCount + localNotifications.length);
	const hasAnyNotifications = $derived(
		inboxNotifications.length > 0 || localNotifications.length > 0
	);

	$effect(() => {
		const unsubscribe = notifications.subscribe((value) => {
			localNotifications = value;
		});
		return () => unsubscribe();
	});

	async function fetchInbox() {
		if (typeof window === 'undefined') return;
		const mySeq = ++fetchSeq;
		const fetchEpoch = mutationEpoch;
		try {
			loadingInbox = true;
			const response = await fetch('/api/notifications/inbox');
			if (!response.ok) return;
			const data = (await response.json()) as {
				notifications?: InboxNotification[];
				unreadCount?: number;
				inAppEnabled?: boolean;
			};

			if (mySeq !== fetchSeq || fetchEpoch !== mutationEpoch || pendingMutations > 0) {
				return;
			}

			inboxNotifications = Array.isArray(data.notifications) ? data.notifications : [];
			unreadCount = typeof data.unreadCount === 'number' ? data.unreadCount : 0;
			inAppEnabled = data.inAppEnabled !== false;
			inboxError = '';
		} catch {
			// Best-effort inbox fetch; keep previous state on transient network failure.
		} finally {
			if (mySeq === fetchSeq) {
				loadingInbox = false;
			}
		}
	}

	onMount(() => {
		void fetchInbox();
	});

	async function closeAndRestoreFocus() {
		showPanel = false;
		await tick();
		triggerWrapEl?.querySelector('button')?.focus();
	}

	function togglePanel() {
		showPanel = !showPanel;
		if (showPanel) {
			inboxError = '';
			void fetchInbox();
		}
	}

	function handleWindowClick(event: MouseEvent) {
		// Buttons like "Read" remove themselves when clicked, so `contains(event.target)` would
		// treat them as outside clicks. The composed path is fixed when the click happens.
		if (showPanel && wrapperEl && !event.composedPath().includes(wrapperEl)) {
			showPanel = false;
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && showPanel) {
			event.preventDefault();
			void closeAndRestoreFocus();
		}
	}

	function dismissLocalNotification(id: string) {
		notificationManager.dismissNotification(id);
	}

	async function runInboxMutation(options: {
		method: 'PATCH' | 'DELETE';
		payload: Record<string, unknown>;
		errorMessage: string;
		itemId?: string;
		isBulk?: boolean;
		applyOptimistic: () => void;
		rollback: () => void;
	}) {
		mutationEpoch++;
		const myEpoch = mutationEpoch;
		pendingMutations++;
		if (options.isBulk) isBulkMutating = true;
		if (options.itemId) pendingItemIds.add(options.itemId);
		inboxError = '';

		options.applyOptimistic();

		let succeeded = false;
		let serverUnreadCount: number | undefined;
		try {
			const response = await fetch('/api/notifications/inbox', {
				method: options.method,
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(options.payload)
			});
			if (!response.ok) {
				throw new Error(options.errorMessage);
			}
			const data = (await response.json()) as { unreadCount?: number };
			if (typeof data.unreadCount === 'number') {
				serverUnreadCount = data.unreadCount;
			}
			succeeded = true;
		} catch {
			options.rollback();
			inboxError = options.errorMessage;
			toast.error(inboxError);
		} finally {
			if (options.itemId) pendingItemIds.delete(options.itemId);
			if (options.isBulk) isBulkMutating = false;
			pendingMutations = Math.max(0, pendingMutations - 1);
		}

		if (
			succeeded &&
			typeof serverUnreadCount === 'number' &&
			myEpoch === mutationEpoch &&
			pendingMutations === 0
		) {
			unreadCount = serverUnreadCount;
			// The inbox loads one page at a time; bring in the rest once this page is cleared.
			if (inboxNotifications.length === 0 && unreadCount > 0) {
				void fetchInbox();
			}
		}
	}

	async function markInboxRead(id: string) {
		if (isBulkMutating || pendingItemIds.has(id)) return;
		const target = inboxNotifications.find((item) => item.id === id);
		if (!target || target.readAt) return;

		const nowIso = new Date().toISOString();
		await runInboxMutation({
			method: 'PATCH',
			payload: { id },
			itemId: id,
			errorMessage: 'Could not update notification. Please try again.',
			applyOptimistic: () => {
				inboxNotifications = inboxNotifications.map((item) =>
					item.id === id ? { ...item, readAt: nowIso } : item
				);
				unreadCount = Math.max(0, unreadCount - 1);
			},
			rollback: () => {
				inboxNotifications = inboxNotifications.map((item) =>
					item.id === id ? { ...item, readAt: null } : item
				);
				unreadCount += 1;
			}
		});
	}

	async function markAllRead() {
		if (pendingMutations > 0 || isBulkMutating || unreadCount === 0) return;

		const affectedIds = new Set(
			inboxNotifications.filter((item) => !item.readAt).map((item) => item.id)
		);
		const previousUnreadCount = unreadCount;
		const nowIso = new Date().toISOString();

		await runInboxMutation({
			method: 'PATCH',
			payload: { markAllRead: true },
			isBulk: true,
			errorMessage: 'Could not mark notifications as read. Please try again.',
			applyOptimistic: () => {
				inboxNotifications = inboxNotifications.map((item) =>
					item.readAt ? item : { ...item, readAt: nowIso }
				);
				unreadCount = 0;
			},
			rollback: () => {
				inboxNotifications = inboxNotifications.map((item) =>
					affectedIds.has(item.id) ? { ...item, readAt: null } : item
				);
				unreadCount = previousUnreadCount;
			}
		});
	}

	function sortInboxNotifications(items: InboxNotification[]): InboxNotification[] {
		return [...items].sort((a, b) => {
			const aUnread = a.readAt ? 1 : 0;
			const bUnread = b.readAt ? 1 : 0;
			if (aUnread !== bUnread) return aUnread - bUnread;
			return b.createdAt.localeCompare(a.createdAt);
		});
	}

	async function dismissInboxItem(id: string) {
		if (isBulkMutating || pendingItemIds.has(id)) return;
		const removed = inboxNotifications.find((item) => item.id === id);
		if (!removed) return;

		const wasUnread = !removed.readAt;

		await runInboxMutation({
			method: 'DELETE',
			payload: { id },
			itemId: id,
			errorMessage: 'Could not dismiss notification. Please try again.',
			applyOptimistic: () => {
				inboxNotifications = inboxNotifications.filter((item) => item.id !== id);
				if (wasUnread) {
					unreadCount = Math.max(0, unreadCount - 1);
				}
			},
			rollback: () => {
				if (!inboxNotifications.some((item) => item.id === removed.id)) {
					inboxNotifications = sortInboxNotifications([...inboxNotifications, removed]);
				}
				if (wasUnread) {
					unreadCount += 1;
				}
			}
		});
	}

	async function clearAllNotifications() {
		if (pendingMutations > 0 || isBulkMutating) return;
		notificationManager.dismissAllNotifications();

		if (inboxNotifications.length === 0 && unreadCount === 0) return;

		const previousItems = [...inboxNotifications];
		const previousUnreadCount = unreadCount;

		await runInboxMutation({
			method: 'DELETE',
			payload: { clearAll: true },
			isBulk: true,
			errorMessage: 'Could not clear notifications. Please try again.',
			applyOptimistic: () => {
				inboxNotifications = [];
				unreadCount = 0;
			},
			rollback: () => {
				inboxNotifications = previousItems;
				unreadCount = previousUnreadCount;
			}
		});
	}

	function formatInboxTimestamp(value: string): string {
		const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(value)
			? `${value.replace(' ', 'T')}Z`
			: value;
		const parsed = new Date(normalized);
		if (Number.isNaN(parsed.getTime())) return '';
		return parsed.toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleKeydown} />

<div class="relative" bind:this={wrapperEl}>
	<span class="inline-flex" bind:this={triggerWrapEl}>
		<Button
			variant="outline"
			size="icon"
			class="relative h-9 w-9"
			aria-label="Notifications"
			aria-expanded={showPanel}
			on:click={togglePanel}
		>
			<Bell class="h-4 w-4" />
			{#if totalBadgeCount > 0}
				<span
					class="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 font-mono text-[10px] font-bold text-primary-foreground"
					in:scale={{ duration: 180 }}
				>
					{totalBadgeCount > 99 ? '99+' : totalBadgeCount}
				</span>
			{/if}
		</Button>
	</span>

	{#if showPanel}
		<div
			role="region"
			aria-label="Notifications inbox"
			class="absolute right-0 top-full z-50 mt-2 w-80 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-card sm:w-96"
			in:fly={{ y: -8, duration: 180 }}
			out:fly={{ y: -8, duration: 130 }}
		>
			<div class="flex items-center justify-between gap-2 border-b border-border/80 px-2.5 py-2">
				<h3 class="text-sm font-semibold">Notifications</h3>
				<div class="flex items-center gap-1">
					{#if unreadCount > 0}
						<Button
							variant="ghost"
							size="sm"
							class="h-7 px-2 text-xs"
							disabled={pendingMutations > 0}
							on:click={markAllRead}
						>
							Mark all read
						</Button>
					{/if}
					{#if hasAnyNotifications}
						<Button
							variant="ghost"
							size="sm"
							class="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
							disabled={pendingMutations > 0}
							on:click={clearAllNotifications}
						>
							Clear all
						</Button>
					{/if}
				</div>
			</div>

			{#if inboxError}
				<div
					role="alert"
					class="mx-1.5 mt-2 rounded-lg border border-destructive/35 bg-destructive/10 px-2.5 py-2 text-xs font-medium text-destructive"
				>
					{inboxError}
				</div>
			{/if}

			<div class="max-h-96 space-y-2 overflow-y-auto p-1.5">
				{#if !inAppEnabled}
					<div class="rounded-lg border border-border/70 bg-surface/50 px-3 py-5 text-center text-sm">
						<p class="text-muted-foreground">In-app notifications are turned off.</p>
						<a
							href="/settings"
							onclick={() => (showPanel = false)}
							class="mt-2 inline-block text-xs font-semibold text-primary hover:underline"
						>
							Manage in Settings
						</a>
					</div>
				{:else if loadingInbox && !hasAnyNotifications}
					<p class="py-6 text-center text-sm text-muted-foreground">Loading notifications...</p>
				{:else if !hasAnyNotifications}
					<p class="py-6 text-center text-sm text-muted-foreground">No notifications yet</p>
				{:else}
					{#each localNotifications as item (item.id)}
						<HabitNotification notification={item} onDismiss={dismissLocalNotification} />
					{/each}

					{#each inboxNotifications as item (item.id)}
						{@const isUnread = !item.readAt}
						<div
							class="rounded-lg border p-3 text-left transition-colors {isUnread
								? 'border-primary/35 bg-primary/10'
								: 'border-border/70 bg-surface/40'}"
						>
							<div class="flex items-start justify-between gap-2">
								<div class="flex min-w-0 items-center gap-1.5">
									{#if item.type === 'habit_nudge'}
										<Sparkles class="h-3.5 w-3.5 shrink-0 text-primary" />
									{/if}
									<p class="truncate text-sm font-semibold text-foreground">{item.title}</p>
								</div>
								<div class="flex shrink-0 items-center gap-1">
									{#if isUnread}
										<button
											type="button"
											disabled={isBulkMutating}
											onclick={() => markInboxRead(item.id)}
											aria-label={`Mark "${item.title}" as read`}
											class="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
										>
											<Check class="h-3 w-3" />
											Read
										</button>
									{/if}
									<button
										type="button"
										disabled={isBulkMutating}
										onclick={() => dismissInboxItem(item.id)}
										aria-label={`Dismiss "${item.title}"`}
										class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
									>
										<X class="h-3.5 w-3.5" />
									</button>
								</div>
							</div>
							<p class="mt-1 text-xs leading-relaxed text-foreground/90">{item.body}</p>
							<div class="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
								<span>{formatInboxTimestamp(item.createdAt)}</span>
								{#if item.habitId}
									<a
										href="/dashboard"
										onclick={() => {
											void markInboxRead(item.id);
											showPanel = false;
										}}
										class="font-medium text-primary hover:underline"
									>
										Check in
									</a>
								{/if}
							</div>
						</div>
					{/each}
				{/if}
			</div>
		</div>
	{/if}
</div>
