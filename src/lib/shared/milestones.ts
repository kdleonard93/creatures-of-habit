export type MilestoneIcon =
	| 'star'
	| 'calendar'
	| 'flame'
	| 'trending'
	| 'medal'
	| 'award'
	| 'trophy'
	| 'crown';

export interface ActiveDayMilestone {
	key: string;
	days: number;
	gold: number;
	name: string;
	icon: MilestoneIcon;
}

/** Permanent badges for total days with at least one completed habit. */
export const ACTIVE_DAY_MILESTONES: readonly ActiveDayMilestone[] = [
	{ key: 'active_days_3', days: 3, gold: 25, name: 'First Steps', icon: 'star' },
	{ key: 'active_days_7', days: 7, gold: 50, name: 'Weekly Rhythm', icon: 'calendar' },
	{ key: 'active_days_14', days: 14, gold: 75, name: 'Fortnight Focus', icon: 'flame' },
	{ key: 'active_days_30', days: 30, gold: 125, name: 'Monthly Momentum', icon: 'trending' },
	{ key: 'active_days_60', days: 60, gold: 200, name: 'Steady Explorer', icon: 'medal' },
	{ key: 'active_days_100', days: 100, gold: 300, name: 'Century Club', icon: 'award' },
	{ key: 'active_days_180', days: 180, gold: 500, name: 'Half-Year Hero', icon: 'trophy' },
	{ key: 'active_days_365', days: 365, gold: 1000, name: 'Year of Habits', icon: 'crown' }
];

/** Milestones whose active-day threshold has been reached and are not yet owned. */
export function getNewMilestonesForActiveDays(
	activeDays: number,
	unlockedKeys: Iterable<string>
): ActiveDayMilestone[] {
	const unlocked = new Set(unlockedKeys);
	return ACTIVE_DAY_MILESTONES.filter(
		(milestone) => activeDays >= milestone.days && !unlocked.has(milestone.key)
	);
}

export function getNextMilestone(activeDays: number): ActiveDayMilestone | null {
	return ACTIVE_DAY_MILESTONES.find((milestone) => activeDays < milestone.days) ?? null;
}

export function getMilestoneProgress(activeDays: number): {
	next: ActiveDayMilestone | null;
	remaining: number;
	percent: number;
} {
	const next = getNextMilestone(activeDays);
	if (!next) return { next: null, remaining: 0, percent: 100 };
	const previous = [...ACTIVE_DAY_MILESTONES]
		.reverse()
		.find((milestone) => milestone.days <= activeDays);
	const start = previous?.days ?? 0;
	const percent = Math.min(
		100,
		Math.max(0, Math.round(((activeDays - start) / (next.days - start)) * 100))
	);
	return { next, remaining: next.days - activeDays, percent };
}

/** Pure builder for PostHog `milestone_unlocked` event properties (zero PII). */
export function buildMilestoneUnlockedEvent(milestone: ActiveDayMilestone): {
	event: 'milestone_unlocked';
	properties: Record<string, unknown>;
} {
	return {
		event: 'milestone_unlocked',
		properties: {
			milestone_key: milestone.key,
			active_days: milestone.days,
			gold: milestone.gold
		}
	};
}
