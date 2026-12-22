import { z } from 'zod';

/**
 * Shared validation for habit write bodies (create and full update).
 *
 * Normalizes empty strings to `null` on optional nullable fields so PUT can
 * explicitly clear `endDate`, `description`, or `categoryId`, and deduplicates /
 * sorts `customFrequency.days`.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function isCalendarDate(value: string): boolean {
	const [year, month, day] = value.split('-').map(Number);
	const date = new Date(Date.UTC(year, month - 1, day));
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
}

const dateOnly = (label: string) =>
	z
		.string()
		.regex(DATE_ONLY, `${label} must be a date in YYYY-MM-DD format`)
		.refine(isCalendarDate, `${label} must be a valid calendar date`);

const nullableDateOnly = (label: string) =>
	z.preprocess(
		(value) => (value === '' || value === undefined ? null : value),
		dateOnly(label).nullable()
	);

export const habitWriteSchema = z
	.object({
		title: z
			.string()
			.trim()
			.min(1, 'Title is required')
			.max(200, 'Title must be 200 characters or fewer'),
		description: z.preprocess(
			(value) => (value === undefined ? null : value),
			z
				.string()
				.max(2000, 'Description must be 2000 characters or fewer')
				.nullable()
		),
		difficulty: z.enum(['easy', 'medium', 'hard'], {
			message: 'Difficulty must be easy, medium, or hard'
		}),
		frequency: z.enum(['daily', 'weekly', 'custom'], {
			message: 'Frequency must be daily, weekly, or custom'
		}),
		startDate: dateOnly('Start date'),
		endDate: nullableDateOnly('End date'),
		categoryId: z.preprocess(
			(value) => (value === '' || value === undefined ? null : value),
			z
				.string()
				.min(1, 'Category id must not be empty')
				.max(100, 'Category id is too long')
				.nullable()
		),
		customFrequency: z
			.object({
				days: z
					.array(
						z
							.number()
							.int('Frequency days must be whole numbers')
							.min(0, 'Frequency days must be between 0 and 6')
							.max(6, 'Frequency days must be between 0 and 6')
					)
					.max(7, 'Custom frequency cannot exceed 7 days')
					.transform((days) => Array.from(new Set(days)).sort((a, b) => a - b))
					.optional()
			})
			.nullable()
			.optional()
	})
	.superRefine((data, ctx) => {
		if (data.endDate && data.endDate < data.startDate) {
			ctx.addIssue({
				code: 'custom',
				message: 'End date cannot be before start date',
				path: ['endDate']
			});
		}
		if (data.frequency === 'custom' && (data.customFrequency?.days?.length ?? 0) === 0) {
			ctx.addIssue({
				code: 'custom',
				message: 'Custom frequency requires at least one day',
				path: ['customFrequency', 'days']
			});
		}
	});

export type HabitWriteInput = z.infer<typeof habitWriteSchema>;

/** The archive/restore branch accepts only a single, boolean `isArchived`. */
export const habitArchiveSchema = z.object({ isArchived: z.boolean() });

export const habitReminderSchema = z.object({
	time: z
		.string()
		.regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Reminder time must be in HH:MM format')
		.nullable()
});

/** The first human-readable validation message, for a 400 response body. */
export function firstZodMessage(error: z.ZodError): string {
	return error.issues[0]?.message ?? 'Invalid habit data';
}
