import { db } from '$lib/server/db';
import { creature, notification, user, userPreferences } from '$lib/server/db/schema';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { formatSqliteTimestamp, parseSqliteUtcTimestamp } from '$lib/utils/date';
import { escapeHtml } from '$lib/utils/html';
import { getCanonicalBaseUrl } from '$lib/utils/url';
import { logger } from '$lib/utils/logger';
import { captureServerEvent, captureServerException } from '$lib/server/observability';
import { EMPTY_AI_USAGE, getAiConfig, isAiConfigured } from '$lib/server/ai/client';
import {
	buildFallbackHabitNudges,
	buildHabitNudgeAiAnalyticsEvent,
	generateHabitNudges,
	HabitNudgeGenerationError,
	type GeneratedHabitNudge,
	type HabitNudgeGenerationOptions
} from '$lib/server/ai/habitNudgeGenerator';
import {
	getLocalHourInTimeZone,
	getStaleHabitsForUser
} from '$lib/server/services/staleHabitService';
import { ResendEmailProvider } from '$lib/server/services/email/ResendEmailProvider';
import { sanitizeEmailSubject } from '$lib/server/services/emailVerificationService';
import type { EmailProvider } from '$lib/types';

export const DEFAULT_HABIT_NUDGE_HOUR = 18; // 6:00 PM user-local time
const MAX_STALE_HABITS_PER_USER = 3;
const APP_NAME = 'Creatures of Habit';

export interface HabitNudgesRunOptions {
	now?: Date;
	nudgeHour?: number;
	ignoreLocalHour?: boolean;
	aiOptions?: HabitNudgeGenerationOptions;
	emailProvider?: EmailProvider;
}

export interface HabitNudgesRunSummary {
	usersEvaluated: number;
	usersNudged: number;
	notificationsCreated: number;
	emailsSent: number;
	aiSuccessCount: number;
	fallbackCount: number;
}

export function resolveHabitNudgeHour(override?: number): number {
	if (typeof override === 'number' && Number.isInteger(override) && override >= 0 && override <= 23) {
		return override;
	}
	const raw = process.env.HABIT_NUDGE_HOUR;
	if (raw !== undefined && raw.trim() !== '') {
		const parsed = Number.parseInt(raw.trim(), 10);
		if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 23) {
			return parsed;
		}
	}
	return DEFAULT_HABIT_NUDGE_HOUR;
}

export function createHabitNudgeDigestHtml(params: {
	username: string;
	creatureName: string;
	nudges: GeneratedHabitNudge[];
}): string {
	const safeUsername = escapeHtml(params.username);
	const safeCreature = escapeHtml(params.creatureName);
	const baseUrl = getCanonicalBaseUrl();
	const dashboardUrl = `${baseUrl}/dashboard`;
	const settingsUrl = `${baseUrl}/settings`;

	const itemsHtml = params.nudges
		.map(
			(nudge) => `
			<div style="background-color: #1F2937; border: 1px solid #374151; border-radius: 10px; padding: 16px; margin-bottom: 14px;">
				<p style="color: #F59E0B; font-size: 15px; font-weight: 700; margin: 0 0 6px 0;">
					${escapeHtml(nudge.title)}
				</p>
				<p style="color: #E5E7EB; font-size: 14px; line-height: 1.6; margin: 0;">
					${escapeHtml(nudge.body)}
				</p>
			</div>`
		)
		.join('');

	return `
<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1.0" />
	<title>Habit Check-In - ${APP_NAME}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0F172A; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
	<div style="max-width: 600px; margin: 0 auto; background-color: #111827;">
		<div style="background: linear-gradient(135deg, #D97706 0%, #92400E 100%); padding: 32px 24px; text-align: center;">
			<h1 style="color: #FFFFFF; font-size: 24px; margin: 0;">${APP_NAME}</h1>
			<p style="color: #FEF3C7; font-size: 14px; margin: 8px 0 0 0;">A friendly nudge from ${safeCreature}</p>
		</div>
		<div style="padding: 28px 24px;">
			<p style="color: #F9FAFB; font-size: 16px; margin: 0 0 16px 0;">
				Hey ${safeUsername},
			</p>
			<p style="color: #D1D5DB; font-size: 14px; line-height: 1.6; margin: 0 0 20px 0;">
				${safeCreature} noticed a few habits waiting for a comeback:
			</p>
			${itemsHtml}
			<div style="text-align: center; margin: 28px 0 16px 0;">
				<a href="${dashboardUrl}" style="display: inline-block; background-color: #D97706; color: #FFFFFF; text-decoration: none; font-weight: 700; font-size: 15px; padding: 12px 28px; border-radius: 8px;">
					Open Your Dashboard
				</a>
			</div>
			<p style="color: #9CA3AF; font-size: 12px; line-height: 1.5; text-align: center; margin: 24px 0 0 0;">
				Manage your email or reminder preferences anytime in
				<a href="${settingsUrl}" style="color: #F59E0B;">Account Settings</a>.
			</p>
		</div>
	</div>
</body>
</html>`.trim();
}

/**
 * Pure builder for PostHog `habit_nudge_sent` event properties (zero PII).
 */
export function buildHabitNudgeSentEvent(params: {
	nudgeCount: number;
	source: 'ai' | 'fallback';
	emailSent: boolean;
	inAppDelivered: boolean;
	maxMissedOccurrences: number;
	habitIds: string[];
}): { event: 'habit_nudge_sent'; properties: Record<string, unknown> } {
	return {
		event: 'habit_nudge_sent',
		properties: {
			nudge_count: params.nudgeCount,
			source: params.source,
			email_sent: params.emailSent,
			in_app_delivered: params.inAppDelivered,
			max_missed_occurrences: params.maxMissedOccurrences,
			habit_ids: params.habitIds
		}
	};
}

/**
 * Pure builder for PostHog `habit_nudge_opened` event properties (zero PII).
 */
export function buildHabitNudgeOpenedEvent(params: {
	notificationId: string;
	habitId: string | null;
	markAll?: boolean;
}): { event: 'habit_nudge_opened'; properties: Record<string, unknown> } {
	return {
		event: 'habit_nudge_opened',
		properties: {
			notification_id: params.notificationId,
			...(params.habitId ? { habit_id: params.habitId } : {}),
			mark_all: Boolean(params.markAll)
		}
	};
}

function makeInAppDedupeKey(userId: string, today: string, habitId: string): string {
	return `habit_nudge:${userId}:${today}:${habitId}`;
}

function makeEmailDedupeKey(userId: string, today: string): string {
	return `habit_nudge_email:${userId}:${today}`;
}

function buildEmailDeliveryMarker(
	status: 'pending' | 'sent',
	habitIds: string[]
): string {
	return JSON.stringify({ status, habitIds });
}

function parseEmailDeliveryMarker(body: string): { status?: string; habitIds: string[] } {
	try {
		const parsed = JSON.parse(body) as { status?: unknown; habitIds?: unknown };
		return {
			status: typeof parsed.status === 'string' ? parsed.status : undefined,
			habitIds: Array.isArray(parsed.habitIds)
				? parsed.habitIds.filter((id): id is string => typeof id === 'string')
				: []
		};
	} catch {
		return { habitIds: [] };
	}
}

async function getTodayDeliveryState(
	userId: string,
	today: string,
	timeZone: string
): Promise<{
	inAppDelivered: boolean;
	emailDelivered: boolean;
	emailPending: boolean;
}> {
	const recent = await db
		.select({
			type: notification.type,
			dedupeKey: notification.dedupeKey,
			body: notification.body,
			createdAt: notification.createdAt
		})
		.from(notification)
		.where(
			and(
				eq(notification.userId, userId),
				inArray(notification.type, ['habit_nudge', 'habit_nudge_email'])
			)
		)
		.orderBy(desc(notification.createdAt))
		.limit(15);

	const emailKey = makeEmailDedupeKey(userId, today);
	const inAppPrefix = `habit_nudge:${userId}:${today}:`;

	let inAppDelivered = false;
	let emailDelivered = false;
	let emailPending = false;

	for (const row of recent) {
		if (row.type === 'habit_nudge_email') {
			if (row.dedupeKey === emailKey) {
				const marker = parseEmailDeliveryMarker(row.body);
				if (marker.status === 'pending') {
					// A pending claim proves a send was attempted, not that the provider
					// accepted it. Keep it indeterminate: no resend and no false 'sent' state.
					emailPending = true;
				} else {
					emailDelivered = true;
				}
			}
			continue;
		}
		if (row.dedupeKey?.startsWith(inAppPrefix)) {
			inAppDelivered = true;
			continue;
		}
		const created = parseSqliteUtcTimestamp(row.createdAt);
		if (created && getDateOnlyInTimeZone(created, timeZone) === today) {
			inAppDelivered = true;
		}
	}

	return { inAppDelivered, emailDelivered, emailPending };
}

/**
 * Hourly scheduler job: find verified users in their local nudge hour who have
 * stale habits and reminders enabled, generate warm creature-voiced nudges
 * (AI with templated fallback), persist in-app notifications via DB unique
 * dedupe keys, and send one optional Resend digest with atomic claim/rollback
 * so failed digests stay retryable without duplicating inbox rows.
 */
export async function runHabitNudgesTask(
	options: HabitNudgesRunOptions = {}
): Promise<HabitNudgesRunSummary> {
	const now = options.now ?? new Date();
	const targetHour = resolveHabitNudgeHour(options.nudgeHour);
	const emailProvider =
		options.emailProvider ?? new ResendEmailProvider(process.env.RESEND_API_KEY);
	const senderEmail = process.env.SENDER_EMAIL || 'onboarding@resend.dev';

	const summary: HabitNudgesRunSummary = {
		usersEvaluated: 0,
		usersNudged: 0,
		notificationsCreated: 0,
		emailsSent: 0,
		aiSuccessCount: 0,
		fallbackCount: 0
	};

	const candidates = await db
		.select({
			userId: user.id,
			email: user.email,
			username: user.username,
			timezone: user.timezone,
			emailNotifications: userPreferences.emailNotifications,
			inAppNotifications: userPreferences.inAppNotifications,
			reminderNotifications: userPreferences.reminderNotifications,
			creatureName: creature.name,
			creatureRace: creature.race,
			creatureClass: creature.class,
			creatureLevel: creature.level
		})
		.from(user)
		.leftJoin(userPreferences, eq(userPreferences.userId, user.id))
		.leftJoin(creature, eq(creature.userId, user.id))
		.where(eq(user.emailVerified, true));

	for (const candidate of candidates) {
		summary.usersEvaluated++;

		const timeZone = candidate.timezone ?? 'UTC';
		if (!options.ignoreLocalHour && getLocalHourInTimeZone(now, timeZone) !== targetHour) {
			continue;
		}

		// Reminders and in-app default on when no preferences row exists;
		// email digests are opt-in (require explicit emailNotifications === 1).
		const remindersEnabled =
			candidate.reminderNotifications === null || candidate.reminderNotifications === undefined
				? true
				: candidate.reminderNotifications === 1;
		const inAppEnabled =
			candidate.inAppNotifications === null || candidate.inAppNotifications === undefined
				? true
				: candidate.inAppNotifications === 1;
		const emailEnabled = candidate.emailNotifications === 1 && Boolean(candidate.email);

		if (!remindersEnabled || (!inAppEnabled && !emailEnabled)) {
			continue;
		}

		try {
			const today = getDateOnlyInTimeZone(now, timeZone);
			const deliveryState = await getTodayDeliveryState(candidate.userId, today, timeZone);

			const needsInApp = inAppEnabled && !deliveryState.inAppDelivered;
			// A pending claim is not proof of delivery and must not be promoted from
			// stored habit IDs. Block resend until delivery status is resolved.
			const needsEmail =
				emailEnabled && !deliveryState.emailDelivered && !deliveryState.emailPending;

			if (!needsInApp && !needsEmail) {
				continue;
			}

			const staleHabits = await getStaleHabitsForUser(candidate.userId, {
				timeZone,
				now,
				limit: MAX_STALE_HABITS_PER_USER
			});

			if (staleHabits.length === 0) {
				continue;
			}

			const creatureContext = {
				name: candidate.creatureName ?? 'Your companion',
				race: candidate.creatureRace ?? 'human',
				class: candidate.creatureClass ?? 'warrior',
				level: candidate.creatureLevel ?? 1
			};

			let nudges: GeneratedHabitNudge[];
			let source: 'ai' | 'fallback' = 'fallback';

			if (isAiConfigured(options.aiOptions?.config)) {
				try {
					const generated = await generateHabitNudges(
						{ creature: creatureContext, staleHabits },
						options.aiOptions
					);
					nudges = generated.nudges;
					source = 'ai';
					summary.aiSuccessCount++;

					const aiEvent = buildHabitNudgeAiAnalyticsEvent({
						source: 'ai',
						telemetry: generated.telemetry,
						staleHabitCount: staleHabits.length
					});
					captureServerEvent(aiEvent.event, aiEvent.properties, candidate.userId);
				} catch (error) {
					const aiConfig = getAiConfig(options.aiOptions?.config);
					const reason =
						error instanceof HabitNudgeGenerationError ? error.reason : 'AI_UNEXPECTED_ERROR';
					const telemetry =
						error instanceof HabitNudgeGenerationError
							? error.telemetry
							: {
									model: aiConfig.model,
									provider: 'unknown',
									baseUrl: aiConfig.baseUrl,
									httpStatus: null,
									latencySeconds: 0,
									usage: { ...EMPTY_AI_USAGE }
								};

					logger.warn('AI habit nudge generation failed; using fallback copy', {
						reason,
						model: telemetry.model,
						provider: telemetry.provider
					});

					const aiEvent = buildHabitNudgeAiAnalyticsEvent({
						source: 'fallback',
						fallbackReason: reason,
						telemetry,
						staleHabitCount: staleHabits.length
					});
					captureServerEvent(aiEvent.event, aiEvent.properties, candidate.userId);

					nudges = buildFallbackHabitNudges({ creature: creatureContext, staleHabits });
					summary.fallbackCount++;
				}
			} else {
				const aiConfig = getAiConfig(options.aiOptions?.config);
				const aiEvent = buildHabitNudgeAiAnalyticsEvent({
					source: 'fallback',
					fallbackReason: 'AI_NOT_CONFIGURED',
					telemetry: {
						model: aiConfig.model,
						provider: 'none',
						baseUrl: aiConfig.baseUrl,
						httpStatus: null,
						latencySeconds: 0,
						usage: { ...EMPTY_AI_USAGE }
					},
					staleHabitCount: staleHabits.length
				});
				captureServerEvent(aiEvent.event, aiEvent.properties, candidate.userId);

				nudges = buildFallbackHabitNudges({ creature: creatureContext, staleHabits });
				summary.fallbackCount++;
			}

			// Recheck stale eligibility after async AI generation so habits completed
			// (or paused/archived) while the model was generating are never nudged.
			if (source === 'ai') {
				const refreshedStale = await getStaleHabitsForUser(candidate.userId, {
					timeZone,
					now: options.now ?? new Date(),
					limit: MAX_STALE_HABITS_PER_USER
				});
				const stillEligibleIds = new Set(refreshedStale.map((item) => item.habitId));
				nudges = nudges.filter((item) => stillEligibleIds.has(item.habitId));
				if (nudges.length === 0) {
					continue;
				}
			}

			const createdTimestamp = formatSqliteTimestamp(now);
			let inAppCreatedCount = 0;

			// 1. In-app delivery (atomic per user/day/habit via unique dedupe_key).
			if (needsInApp) {
				const inserted = await db
					.insert(notification)
					.values(
						nudges.map((item) => ({
							userId: candidate.userId,
							type: 'habit_nudge' as const,
							habitId: item.habitId,
							dedupeKey: makeInAppDedupeKey(candidate.userId, today, item.habitId),
							title: item.title,
							body: item.body,
							readAt: null,
							createdAt: createdTimestamp
						}))
					)
					.onConflictDoNothing()
					.returning({ id: notification.id });

				inAppCreatedCount = inserted.length;
				summary.notificationsCreated += inAppCreatedCount;
			}

			// 2. Email digest delivery (atomic DB claim in 'pending' state with its
			// habit IDs before sending; promote to 'sent' only after sendEmail succeeds,
			// or delete the claim on send failure so failed digests stay retryable).
			let emailSent = false;
			if (needsEmail && candidate.email) {
				const emailDedupeKey = makeEmailDedupeKey(candidate.userId, today);
				const habitIds = nudges.map((item) => item.habitId);
				const [claimed] = await db
					.insert(notification)
					.values({
						userId: candidate.userId,
						type: 'habit_nudge_email',
						habitId: null,
						dedupeKey: emailDedupeKey,
						title: 'Habit nudge email digest',
						body: buildEmailDeliveryMarker('pending', habitIds),
						readAt: now.toISOString(),
						createdAt: createdTimestamp
					})
					.onConflictDoNothing()
					.returning({ id: notification.id });

				if (claimed) {
					const subject = sanitizeEmailSubject(
						nudges.length === 1
							? `${creatureContext.name}: ${nudges[0].title}`
							: `${creatureContext.name} checked in on ${nudges.length} habits`
					);
					const html = createHabitNudgeDigestHtml({
						username: candidate.username,
						creatureName: creatureContext.name,
						nudges
					});

					let sendSucceeded = false;
					try {
						const emailResult = await emailProvider.sendEmail({
							from: `${APP_NAME} <${senderEmail}>`,
							to: candidate.email,
							subject,
							html
						});

						if (emailResult.success) {
							sendSucceeded = true;
							emailSent = true;
							summary.emailsSent++;
						} else {
							logger.warn('Habit nudge digest email failed; releasing daily email claim for retry', {
								userId: candidate.userId,
								error: emailResult.error
							});
						}
					} catch (sendError) {
						logger.warn('Habit nudge digest email threw; releasing daily email claim for retry', {
							userId: candidate.userId,
							error: sendError instanceof Error ? sendError.message : String(sendError)
						});
					}

					if (!sendSucceeded) {
						await db.delete(notification).where(eq(notification.id, claimed.id));
					} else {
						// Finalization is separate from send handling. Only the provider's
						// success result can promote the claim to 'sent'. If this update fails,
						// leave the claim pending and indeterminate: later runs must not infer
						// delivery from stored habit IDs or resend without provider evidence.
						try {
							await db
								.update(notification)
								.set({ body: buildEmailDeliveryMarker('sent', habitIds) })
								.where(eq(notification.id, claimed.id));
						} catch (finalizeError) {
							logger.warn(
								'Habit nudge digest email sent but finalizing its delivery marker failed; retaining pending claim as indeterminate',
								{
									userId: candidate.userId,
									error:
										finalizeError instanceof Error
											? finalizeError.message
											: String(finalizeError)
								}
							);
						}
					}
				}
			}

			// Only count the user as nudged and emit habit_nudge_sent when at least one
			// delivery channel actually succeeded.
			if (inAppCreatedCount > 0 || emailSent) {
				summary.usersNudged++;

				const maxMissed = staleHabits.reduce(
					(max, item) => Math.max(max, item.missedOccurrences),
					0
				);
				const sentEvent = buildHabitNudgeSentEvent({
					nudgeCount: nudges.length,
					source,
					emailSent,
					inAppDelivered: inAppCreatedCount > 0,
					maxMissedOccurrences: maxMissed,
					habitIds: nudges.map((item) => item.habitId)
				});
				captureServerEvent(sentEvent.event, sentEvent.properties, candidate.userId);
			}
		} catch (error) {
			logger.error('Failed to process habit nudges for user', {
				userId: candidate.userId,
				error: error instanceof Error ? error.message : String(error)
			});
			captureServerException(error, { operation: 'scheduler.habit-nudges.user' }, null);
		}
	}

	return summary;
}
