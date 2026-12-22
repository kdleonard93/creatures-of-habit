import { redirect, error, isHttpError } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { db } from '$lib/server/db';
import { user, creature, creatureStats } from '$lib/server/db/schema';
import { eq } from 'drizzle-orm';
import {
	computeDailyProgress,
	loadUserHabitsWithStatus
} from '$lib/server/services/habitService';
import { getTodayQuestStatus } from '$lib/server/services/questService';
import { logger } from '$lib/utils/logger';
import { parseSqliteUtcTimestamp } from '$lib/utils/date';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { getAvailableLevelPoints } from '$lib/shared/stats';
import { captureServerException } from '$lib/server/observability';

function formatDateLabelInTimeZone(
	date: Date,
	timeZone: string,
	options: Intl.DateTimeFormatOptions
): string {
	try {
		return new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(date);
	} catch {
		return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(date);
	}
}

export const load: PageServerLoad = async ({ locals }) => {
	const session = await locals.auth();

	if (!session?.user) {
		throw redirect(302, '/login');
	}

	if (!session.user.emailVerified) {
		throw redirect(302, '/verify-email-pending');
	}

	const userId = session.user.id;
	const timeZone = session.user.timezone ?? 'UTC';
	const now = new Date();
	const today = getDateOnlyInTimeZone(now, timeZone);

	try {
		const [userInfo, userCreature, habitsWithCompletions, dailyQuestStatus] = await Promise.all([
			db
				.select({
					id: user.id,
					email: user.email,
					username: user.username,
					age: user.age,
					createdAt: user.createdAt,
					emailVerified: user.emailVerified,
					timezone: user.timezone
				})
				.from(user)
				.where(eq(user.id, userId))
				.then((rows) => rows[0]),
			db
				.select()
				.from(creature)
				.where(eq(creature.userId, userId))
				.then((rows) => rows[0]),
			loadUserHabitsWithStatus(userId, timeZone, now),
			getTodayQuestStatus(userId, today, timeZone)
		]);

		if (!userInfo) {
			logger.error(`User not found: ${userId}`);
			throw error(404, { message: 'User not found' });
		}

		const progressStats = computeDailyProgress(habitsWithCompletions);

		const bestActiveStreak = habitsWithCompletions.reduce(
			(max, item) => Math.max(max, item.currentStreak),
			0
		);

		let unspentStatPoints = 0;
		if (userCreature) {
			const statsRow = await db
				.select({
					statBoostPoints: creatureStats.statBoostPoints,
					levelStatPointsSpent: creatureStats.levelStatPointsSpent
				})
				.from(creatureStats)
				.where(eq(creatureStats.creatureId, userCreature.id))
				.then((rows) => rows[0]);

			unspentStatPoints =
				(statsRow?.statBoostPoints ?? 0) +
				getAvailableLevelPoints(userCreature.level ?? 1, statsRow?.levelStatPointsSpent ?? 0);
		}

		const todayLabel = formatDateLabelInTimeZone(now, timeZone, {
			weekday: 'long',
			year: 'numeric',
			month: 'long',
			day: 'numeric'
		});
		const createdDate = parseSqliteUtcTimestamp(userInfo.createdAt);
		const memberSinceLabel = createdDate
			? formatDateLabelInTimeZone(createdDate, timeZone, {
					year: 'numeric',
					month: 'short',
					day: 'numeric'
				})
			: '';

		return {
			user: userInfo,
			creature: userCreature,
			habits: habitsWithCompletions,
			progressStats,
			bestActiveStreak,
			unspentStatPoints,
			dailyQuestStatus,
			todayLabel,
			memberSinceLabel
		};
	} catch (err) {
		if (isHttpError(err)) {
			throw err;
		}
		logger.error('Dashboard load error', {
			userId,
			error: err instanceof Error ? err.message : String(err)
		});
		captureServerException(err, { operation: 'dashboard.load' });
		throw error(500, { message: 'Failed to load dashboard data' });
	}
};
