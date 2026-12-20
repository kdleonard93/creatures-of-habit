import { describe, it, expect, vi, afterEach } from 'vitest';
import {
	AiClientError,
	DEFAULT_AI_BASE_URL,
	DEFAULT_AI_MODEL,
	getAiConfig,
	isAiConfigured,
	isOpenRouterBaseUrl,
	requestStructuredJson
} from '$lib/server/ai/client';

describe('AI client (OpenRouter / OpenAI-compatible)', () => {
	const originalEnv = {
		OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
		AI_MODEL: process.env.AI_MODEL,
		AI_BASE_URL: process.env.AI_BASE_URL
	};

	afterEach(() => {
		process.env.OPENROUTER_API_KEY = originalEnv.OPENROUTER_API_KEY;
		process.env.AI_MODEL = originalEnv.AI_MODEL;
		process.env.AI_BASE_URL = originalEnv.AI_BASE_URL;
	});

	it('resolves defaults and trims trailing slash from AI_BASE_URL', () => {
		process.env.OPENROUTER_API_KEY = '';
		process.env.AI_MODEL = '';
		process.env.AI_BASE_URL = '';

		expect(getAiConfig()).toMatchObject({
			apiKey: '',
			model: DEFAULT_AI_MODEL,
			baseUrl: DEFAULT_AI_BASE_URL
		});
		expect(isAiConfigured()).toBe(false);

		const custom = getAiConfig({
			apiKey: 'sk-test-123',
			model: 'google/gemini-helium',
			baseUrl: 'https://api.deepinfra.com/v1/openai/'
		});
		expect(custom.model).toBe('google/gemini-helium');
		expect(custom.baseUrl).toBe('https://api.deepinfra.com/v1/openai');
		expect(isAiConfigured({ apiKey: 'sk-test-123' })).toBe(true);
		expect(isOpenRouterBaseUrl('https://openrouter.ai/api/v1')).toBe(true);
		expect(isOpenRouterBaseUrl('https://api.deepinfra.com/v1/openai')).toBe(false);
	});

	it('throws AI_NOT_CONFIGURED without calling fetch when apiKey is missing', async () => {
		const fetchSpy = vi.fn();

		await expect(
			requestStructuredJson({
				messages: [{ role: 'user', content: 'Hello' }],
				schemaName: 'test_schema',
				jsonSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
				config: { apiKey: '' },
				fetchImpl: fetchSpy as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			name: 'AiClientError',
			code: 'AI_NOT_CONFIGURED'
		});

		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('sends OpenRouter headers, strict schema, privacy routing, and parses usage + cost', async () => {
		const fetchSpy = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					model: 'deepseek/deepseek-v4.1-flash-1214',
					provider: 'DeepInfra',
					choices: [
						{
							message: {
								content: '```json\n{"title":"Moonlit Cavern"}\n```'
							}
						}
					],
					usage: {
						prompt_tokens: 420,
						completion_tokens: 610,
						total_tokens: 1030,
						cost: 0.00038
					}
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		);

		const result = await requestStructuredJson<{ title: string }>({
			messages: [
				{ role: 'system', content: 'You are a GM.' },
				{ role: 'user', content: 'Write a quest.' }
			],
			schemaName: 'daily_quest',
			jsonSchema: {
				type: 'object',
				properties: { title: { type: 'string' } },
				required: ['title'],
				additionalProperties: false
			},
			config: {
				apiKey: 'sk-or-test',
				model: 'deepseek/deepseek-v4.1-flash-1214',
				baseUrl: 'https://openrouter.ai/api/v1'
			},
			fetchImpl: fetchSpy as unknown as typeof fetch
		});

		expect(fetchSpy).toHaveBeenCalledTimes(1);
		const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://openrouter.ai/api/v1/chat/completions');
		const headers = init.headers as Record<string, string>;
		expect(headers.Authorization).toBe('Bearer sk-or-test');
		expect(headers['X-Title']).toBe('Creatures of Habit');
		expect(headers['HTTP-Referer']).toMatch(/^https?:\/\//);

		const payload = JSON.parse(String(init.body));
		expect(payload.response_format).toMatchObject({
			type: 'json_schema',
			json_schema: { name: 'daily_quest', strict: true }
		});
		expect(payload.provider).toEqual({
			require_parameters: true,
			data_collection: 'deny'
		});
		expect(payload.reasoning).toEqual({ enabled: false });
		expect(payload.usage).toEqual({ include: true });

		expect(result.data).toEqual({ title: 'Moonlit Cavern' });
		expect(result.model).toBe('deepseek/deepseek-v4.1-flash-1214');
		expect(result.provider).toBe('DeepInfra');
		expect(result.httpStatus).toBe(200);
		expect(result.usage).toEqual({
			promptTokens: 420,
			completionTokens: 610,
			totalTokens: 1030,
			costUsd: 0.00038
		});
	});

	it('omits OpenRouter-only fields when targeting a custom OpenAI-compatible base URL', async () => {
		const fetchSpy = vi.fn().mockResolvedValue(
			new Response(
				JSON.stringify({
					choices: [{ message: { content: '{"ok":true}' } }],
					usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
				}),
				{ status: 200, headers: { 'content-type': 'application/json' } }
			)
		);

		const result = await requestStructuredJson<{ ok: boolean }>({
			messages: [{ role: 'user', content: 'Hi' }],
			schemaName: 'simple',
			jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
			config: {
				apiKey: 'sk-deepinfra',
				model: 'deepseek-ai/DeepSeek-V4.1-Flash',
				baseUrl: 'https://api.deepinfra.com/v1/openai'
			},
			fetchImpl: fetchSpy as unknown as typeof fetch
		});

		const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
		const payload = JSON.parse(String(init.body));
		expect(payload).not.toHaveProperty('provider');
		expect(payload).not.toHaveProperty('reasoning');
		expect(payload).not.toHaveProperty('usage');
		expect((init.headers as Record<string, string>)['X-Title']).toBeUndefined();
		expect(result.provider).toBe('api.deepinfra.com');
		expect(result.data).toEqual({ ok: true });
	});

	it('maps HTTP errors, timeouts, empty responses, and bad JSON to typed AiClientError codes', async () => {
		const baseReq = {
			messages: [{ role: 'user' as const, content: 'Hi' }],
			schemaName: 'simple',
			jsonSchema: { type: 'object', properties: {}, required: [], additionalProperties: false },
			config: { apiKey: 'sk-or-test' }
		};

		// HTTP 429
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(new Response('rate limited', { status: 429 })) as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			code: 'AI_HTTP_ERROR',
			httpStatus: 429
		});

		// Timeout
		const timeoutErr = new DOMException('Timed out', 'TimeoutError');
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi.fn().mockRejectedValue(timeoutErr) as unknown as typeof fetch
			})
		).rejects.toBeInstanceOf(AiClientError);
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi.fn().mockRejectedValue(timeoutErr) as unknown as typeof fetch
			})
		).rejects.toMatchObject({ code: 'AI_TIMEOUT' });

		// Empty message content
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(
						new Response(JSON.stringify({ choices: [{ message: { content: '' } }] }), { status: 200 })
					) as unknown as typeof fetch
			})
		).rejects.toMatchObject({ code: 'AI_EMPTY_RESPONSE' });

		// Invalid JSON content preserves reported usage + cost on AiClientError
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(
						new Response(
							JSON.stringify({
								model: 'deepseek/deepseek-v4.1-flash-1214',
								provider: 'Morph',
								choices: [{ message: { content: 'not valid json {' } }],
								usage: {
									prompt_tokens: 410,
									completion_tokens: 95,
									total_tokens: 505,
									cost: 0.00021
								}
							}),
							{ status: 200 }
						)
					) as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			code: 'AI_INVALID_JSON',
			provider: 'Morph',
			usage: {
				promptTokens: 410,
				completionTokens: 95,
				totalTokens: 505,
				costUsd: 0.00021
			}
		});

		// Empty message content also preserves reported usage + cost on AiClientError
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(
						new Response(
							JSON.stringify({
								choices: [{ message: { content: '' } }],
								usage: {
									prompt_tokens: 300,
									completion_tokens: 0,
									total_tokens: 300,
									cost: 0.00003
								}
							}),
							{ status: 200 }
						)
					) as unknown as typeof fetch
			})
		).rejects.toMatchObject({
			code: 'AI_EMPTY_RESPONSE',
			usage: {
				promptTokens: 300,
				completionTokens: 0,
				totalTokens: 300,
				costUsd: 0.00003
			}
		});

		// Non-object JSON envelopes (null, array) map to AI_INVALID_JSON instead of throwing TypeError
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(new Response('null', { status: 200 })) as unknown as typeof fetch
			})
		).rejects.toMatchObject({ code: 'AI_INVALID_JSON', httpStatus: 200 });

		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(new Response('[]', { status: 200 })) as unknown as typeof fetch
			})
		).rejects.toMatchObject({ code: 'AI_INVALID_JSON', httpStatus: 200 });

		// OpenRouter HTTP 200 with keep-alive padding and an embedded provider error object
		await expect(
			requestStructuredJson({
				...baseReq,
				fetchImpl: vi
					.fn()
					.mockResolvedValue(
						new Response('\n   \n{"error":{"message":"Provider overloaded","code":503}}', {
							status: 200
						})
					) as unknown as typeof fetch
			})
		).rejects.toMatchObject({ code: 'AI_HTTP_ERROR', httpStatus: 503 });

		// Reasoning effort mapping on OpenRouter
		const effortFetch = vi.fn().mockImplementation(() =>
			Promise.resolve(
				new Response(
					JSON.stringify({
						choices: [{ message: { content: '{}' } }]
					}),
					{ status: 200 }
				)
			)
		);
		await requestStructuredJson({
			...baseReq,
			config: { apiKey: 'sk-or-test', reasoningEffort: 'none' },
			fetchImpl: effortFetch as unknown as typeof fetch
		});
		expect(JSON.parse(String(effortFetch.mock.calls[0][1].body)).reasoning).toEqual({
			enabled: false
		});

		await requestStructuredJson({
			...baseReq,
			config: { apiKey: 'sk-or-test', reasoningEffort: 'low' },
			fetchImpl: effortFetch as unknown as typeof fetch
		});
		// Non-default OpenRouter model leaves reasoning omitted unless AI_REASONING_EFFORT is set
		await requestStructuredJson({
			...baseReq,
			config: { apiKey: 'sk-or-test', model: 'google/gemini-helium' },
			fetchImpl: effortFetch as unknown as typeof fetch
		});
		expect(JSON.parse(String(effortFetch.mock.calls[2][1].body))).not.toHaveProperty('reasoning');
	});
});
