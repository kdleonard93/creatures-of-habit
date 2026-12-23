import { dev } from '$app/environment';
import { db } from '$lib/server/db';
import { creature, notification, user, userPreferences } from '$lib/server/db/schema';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { addDays, getDateOnlyInTimeZone } from '$lib/shared/streaks/schedule';
import { resolveNotificationPreferences } from '$lib/shared/notifications';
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
import { EMAIL_COLORS, renderEmailLayout } from '$lib/server/services/email/emailLayout';
import { sanitizeEmailSubject } from '$lib/server/services/emailVerificationService';
import type { EmailProvider } from '$lib/types';

export const DEFAULT_HABIT_NUDGE_HOUR = 18; // 6:00 PM user-local time
export const DEFAULT_HABIT_NUDGE_COOLDOWN_DAYS = 3; // Wait 3 local days between nudges
const MAX_HABIT_NUDGE_COOLDOWN_DAYS = 30;
const MAX_STALE_HABITS_PER_USER = 3;
const APP_NAME = 'Creatures of Habit';
const DEDUPE_DATE_RE = /^habit_nudge(?:_email)?:[^:]+:(\d{4}-\d{2}-\d{2})(?::|$)/;

export interface HabitNudgesRunOptions {
	now?: Date;
	nudgeHour?: number;
	cooldownDays?: number;
	ignoreLocalHour?: boolean;
	userId?: string;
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

export function resolveHabitNudgeCooldownDays(override?: number): number {
	if (
		typeof override === 'number' &&
		Number.isInteger(override) &&
		override >= 1 &&
		override <= MAX_HABIT_NUDGE_COOLDOWN_DAYS
	) {
		return override;
	}
	const raw = process.env.HABIT_NUDGE_COOLDOWN_DAYS;
	if (raw !== undefined && raw.trim() !== '') {
		const parsed = Number.parseInt(raw.trim(), 10);
		if (Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_HABIT_NUDGE_COOLDOWN_DAYS) {
			return parsed;
		}
	}
	return DEFAULT_HABIT_NUDGE_COOLDOWN_DAYS;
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
	const settingsUrl = escapeHtml(`${baseUrl}/settings`);

	const itemsHtml = params.nudges
		.map(
			(nudge) => `
			<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 12px;">
				<tr>
					<td style="background-color: ${EMAIL_COLORS.surfaceBg}; border: 1px solid ${EMAIL_COLORS.border}; border-left: 3px solid ${EMAIL_COLORS.primary}; border-radius: 10px; padding: 14px 16px;">
						<p style="margin: 0 0 6px 0; color: ${EMAIL_COLORS.primary}; font-size: 14px; font-weight: 700;">
							${escapeHtml(nudge.title)}
						</p>
						<p style="margin: 0; color: ${EMAIL_COLORS.body}; font-size: 14px; line-height: 1.6;">
							${escapeHtml(nudge.body)}
						</p>
					</td>
				</tr>
			</table>`
		)
		.join('');

	return renderEmailLayout({
		title: `Habit Check-In - ${APP_NAME}`,
		preheader: `${params.creatureName} noticed a few habits waiting for a comeback.`,
		eyebrow: 'Daily Check-In',
		heading: `A friendly nudge from ${params.creatureName}`,
		bodyHtml: `
			<p style="margin: 0 0 12px 0; color: ${EMAIL_COLORS.body}; font-size: 15px; line-height: 1.6;">
				Hey ${safeUsername},
			</p>
			<p style="margin: 0 0 18px 0; color: ${EMAIL_COLORS.body}; font-size: 14px; line-height: 1.6;">
				${safeCreature} noticed a few habits waiting for a comeback:
			</p>
			${itemsHtml}
		`,
		cta: {
			label: 'Open Your Dashboard',
			url: dashboardUrl,
			showFallbackLink: false
		},
		footnoteHtml: `
			<p style="margin: 0;">
				Manage your email or reminder preferences anytime in
				<a href="${settingsUrl}" target="_blank" rel="noopener noreferrer" style="color: ${EMAIL_COLORS.primary}; text-decoration: underline;">Account Settings</a>.
			</p>
		`
	});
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

function resolveRowLocalDay(
	row: { dedupeKey: string | null; createdAt: string },
	timeZone: string
): string | null {
	if (row.dedupeKey) {
		const match = DEDUPE_DATE_RE.exec(row.dedupeKey);
		if (match?.[1]) {
			return match[1];
		}
	}
	const created = parseSqliteUtcTimestamp(row.createdAt);
	return created ? getDateOnlyInTimeZone(created, timeZone) : null;
}

async function getNudgeDeliveryState(
	userId: string,
	today: string,
	timeZone: string,
	now: Date,
	cooldownDays: number
): Promise<{
	inAppDelivered: boolean;
	emailDelivered: boolean;
	emailPending: boolean;
}> {
	// Pad the SQL timestamp cutoff by 2 days to cover all IANA timezone offsets (UTC-12..UTC+14).
	const sqlCutoff = formatSqliteTimestamp(
		new Date(now.getTime() - (cooldownDays + 2) * 24 * 60 * 60 * 1000)
	);
	const cooldownWindowStart = addDays(today, -(cooldownDays - 1));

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
				inArray(notification.type, ['habit_nudge', 'habit_nudge_email']),
				gte(notification.createdAt, sqlCutoff)
			)
		)
		.orderBy(desc(notification.createdAt));

	let inAppDelivered = false;
	let emailDelivered = false;
	let emailPending = false;

	for (const row of recent) {
		const rowDay = resolveRowLocalDay(row, timeZone);
		if (!rowDay || rowDay < cooldownWindowStart || rowDay > today) {
			continue;
		}

		if (row.type === 'habit_nudge_email') {
			const marker = parseEmailDeliveryMarker(row.body);
			if (marker.status === 'pending') {
				// A pending claim proves a send was attempted, not that the provider
				// accepted it. Keep it indeterminate: no resend and no false 'sent' state.
				emailPending = true;
			} else {
				emailDelivered = true;
			}
			continue;
		}

		inAppDelivered = true;
	}

	return { inAppDelivered, emailDelivered, emailPending };
}

/** Hourly job generating and delivering stale-habit nudges with DB dedupe keys and multi-day spacing. */
export async function runHabitNudgesTask(
	options: HabitNudgesRunOptions = {}
): Promise<HabitNudgesRunSummary> {
	const now = options.now ?? new Date();
	const targetHour = resolveHabitNudgeHour(options.nudgeHour);
	const cooldownDays = resolveHabitNudgeCooldownDays(options.cooldownDays);
	const emailProvider =
		options.emailProvider ?? new ResendEmailProvider(process.env.RESEND_API_KEY);
	const emailAvailable = emailProvider.isConfigured?.() ?? true;
	const senderEmail = process.env.SENDER_EMAIL || 'onboarding@resend.dev';

	const summary: HabitNudgesRunSummary = {
		usersEvaluated: 0,
		usersNudged: 0,
		notificationsCreated: 0,
		emailsSent: 0,
		aiSuccessCount: 0,
		fallbackCount: 0
	};

	const targetUserId = options.userId !== undefined ? options.userId.trim() : undefined;
	if (options.userId !== undefined && targetUserId === '') {
		// Fail closed: an explicit empty userId must never widen into an unrestricted run.
		return summary;
	}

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
		.where(
			targetUserId !== undefined
				? and(eq(user.emailVerified, true), eq(user.id, targetUserId))
				: eq(user.emailVerified, true)
		);

	for (const candidate of candidates) {
		summary.usersEvaluated++;

		const timeZone = candidate.timezone ?? 'UTC';
		if (!options.ignoreLocalHour && getLocalHourInTimeZone(now, timeZone) !== targetHour) {
			continue;
		}

		const prefs = resolveNotificationPreferences(candidate);
		const remindersEnabled = prefs.reminderNotifications;
		const inAppEnabled = prefs.inAppNotifications;
		const emailEnabled = emailAvailable && prefs.emailNotifications && Boolean(candidate.email);

		if (!remindersEnabled || (!inAppEnabled && !emailEnabled)) {
			continue;
		}

		try {
			const today = getDateOnlyInTimeZone(now, timeZone);
			const deliveryState = await getNudgeDeliveryState(
				candidate.userId,
				today,
				timeZone,
				now,
				cooldownDays
			);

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
			const aiDisabledInDev =
				dev &&
				process.env.ENABLE_AI_NUDGES_IN_DEV !== 'true' &&
				!options.aiOptions?.config?.apiKey;

			// Retrying a failed email must not pay for new AI copy each day until it succeeds.
			const isEmailRetry = deliveryState.inAppDelivered;

			if (!isEmailRetry && !aiDisabledInDev && isAiConfigured(options.aiOptions?.config)) {
				try {
					const generated = await generateHabitNudges(
						{ creature: creatureContext, staleHabits, username: candidate.username },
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
					fallbackReason: isEmailRetry
						? 'EMAIL_RETRY'
						: aiDisabledInDev
							? 'AI_DISABLED_IN_DEV'
							: 'AI_NOT_CONFIGURED',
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
