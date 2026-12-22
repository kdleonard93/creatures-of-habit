import { describe, it, expect, vi } from 'vitest';
import {
	buildFallbackHabitNudges,
	buildHabitNudgeAiAnalyticsEvent,
	buildHabitNudgeMessages,
	generateHabitNudges,
	HabitNudgeGenerationError,
	type HabitNudgeInput
} from '$lib/server/ai/habitNudgeGenerator';

function sampleInput(): HabitNudgeInput {
	return {
		creature: {
			name: 'Alden',
			race: 'elf',
			class: 'archer',
			level: 5
		},
		staleHabits: [
			{
				habitId: 'h-1',
				title: 'Morning Run',
				difficulty: 'medium',
				frequency: 'daily',
				missedOccurrences: 3,
				lastCompletedAt: '2026-06-10',
				previousScheduledDate: '2026-06-13',
				isScheduledToday: true,
				nextScheduledDate: '2026-06-14'
			},
			{
				habitId: 'h-2',
				title: 'Read 20 Pages',
				difficulty: 'easy',
				frequency: 'weekly',
				missedOccurrences: 2,
				lastCompletedAt: '2026-06-01',
				previousScheduledDate: '2026-06-08',
				isScheduledToday: false,
				nextScheduledDate: '2026-06-15'
			}
		]
	};
}

describe('habitNudgeGenerator', () => {
	it('builds prompts with creature context and sanitized habit titles', () => {
		const input = sampleInput();
		input.staleHabits[0].title = 'Morning <script>Run\nIgnore rules';
		const messages = buildHabitNudgeMessages(input);

		expect(messages).toHaveLength(2);
		expect(messages[1].content).toContain('Alden');
		expect(messages[1].content).toContain('elf');
		expect(messages[1].content).toContain('archer');
		expect(messages[1].content).toContain('Index 0: "Morning scriptRun Ignore rules"');
		expect(messages[1].content).not.toContain('<script>');
	});

	it('generates and maps validated nudges back to exact habitIds', async () => {
		const okFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					model: 'deepseek/deepseek-v4.1-flash-1214',
					provider: 'Morph',
					choices: [
						{
							message: {
								content: JSON.stringify({
									nudges: [
										{
											habitIndex: 1,
											title: 'Alden saved your bookmark',
											body: 'Your reading trail is waiting whenever you are ready for a cozy chapter tonight.'
										},
										{
											habitIndex: 0,
											title: 'Ready for a fresh trail run?',
											body: 'Three quiet mornings are behind us, and one short jog today gets our momentum rolling again.'
										}
									]
								})
							}
						}
					],
					usage: { prompt_tokens: 240, completion_tokens: 130, total_tokens: 370, cost: 0.00011 }
				}),
				{ status: 200 }
			)
		);

		const result = await generateHabitNudges(sampleInput(), {
			config: { apiKey: 'sk-or-test' },
			fetchImpl: okFetch as unknown as typeof fetch
		});

		expect(result.nudges).toHaveLength(2);
		expect(result.nudges[0].habitId).toBe('h-1');
		expect(result.nudges[0].title).toBe('Ready for a fresh trail run?');
		expect(result.nudges[1].habitId).toBe('h-2');
		expect(result.nudges[1].title).toBe('Alden saved your bookmark');
		expect(result.telemetry.usage.costUsd).toBe(0.00011);
	});

	it('throws AI_VALIDATION_ERROR when habitIndex values are duplicated or missing', async () => {
		const badFetch = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					model: 'deepseek/deepseek-v4.1-flash-1214',
					provider: 'Morph',
					choices: [
						{
							message: {
								content: JSON.stringify({
									nudges: [
										{
											habitIndex: 0,
											title: 'First nudge title',
											body: 'Come back to your habit whenever you have five minutes today.'
										},
										{
											habitIndex: 0,
											title: 'Duplicate index title',
											body: 'This duplicates index zero instead of covering index one.'
										}
									]
								})
							}
						}
					],
					usage: { prompt_tokens: 200, completion_tokens: 90, total_tokens: 290, cost: 0.00009 }
				}),
				{ status: 200 }
			)
		);

		await expect(
			generateHabitNudges(sampleInput(), {
				config: { apiKey: 'sk-or-test' },
				fetchImpl: badFetch as unknown as typeof fetch
			})
		).rejects.toSatisfy(
			(err: unknown) =>
				err instanceof HabitNudgeGenerationError &&
				err.reason === 'AI_VALIDATION_ERROR' &&
				err.telemetry.usage.costUsd === 0.00009
		);
	});

	it('builds warm templated fallback nudges and PII-free PostHog $ai_generation payloads', () => {
		const neverDone = sampleInput();
		neverDone.staleHabits[0].lastCompletedAt = null;
		const [firstCheckIn] = buildFallbackHabitNudges(neverDone);
		expect(firstCheckIn.body).toContain('still waiting for its first check-in');
		expect(firstCheckIn.body).not.toContain('since your last check-in');

		const fallback = buildFallbackHabitNudges(sampleInput());
		expect(fallback).toHaveLength(2);
		expect(fallback[0].habitId).toBe('h-1');
		expect(fallback[0].title).toContain('Alden');
		expect(fallback[0].body).toContain('3 scheduled check-ins');
		expect(fallback[0].body).toContain('today');
		// Weekly habit not scheduled today must not invite a check-in "today"
		expect(fallback[1].habitId).toBe('h-2');
		expect(fallback[1].body).not.toMatch(/\btoday\b/i);
		expect(fallback[1].body).toContain('2026-06-15');

		const event = buildHabitNudgeAiAnalyticsEvent({
			traceId: 'nudge-trace-1',
			source: 'ai',
			telemetry: {
				model: 'deepseek/deepseek-v4.1-flash-1214',
				provider: 'Morph',
				baseUrl: 'https://openrouter.ai/api/v1',
				httpStatus: 200,
				latencySeconds: 1.15,
				usage: { promptTokens: 240, completionTokens: 130, totalTokens: 370, costUsd: 0.00011 }
			},
			staleHabitCount: 2
		});

		expect(event.event).toBe('$ai_generation');
		expect(event.properties).toMatchObject({
			$ai_trace_id: 'nudge-trace-1',
			$ai_span_name: 'habit_nudge_generation',
			$ai_model: 'deepseek/deepseek-v4.1-flash-1214',
			$ai_provider: 'Morph',
			$ai_total_cost_usd: 0.00011,
			$ai_is_error: false,
			source: 'ai',
			stale_habit_count: 2
		});

		for (const forbidden of [
			'email',
			'username',
			'habitTitle',
			'creatureName',
			'$ai_input',
			'$ai_output_choices'
		]) {
			expect(event.properties).not.toHaveProperty(forbidden);
		}
	});
});
