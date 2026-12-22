import { getCanonicalBaseUrl } from '$lib/utils/url';

export const DEFAULT_AI_MODEL = 'deepseek/deepseek-v4.1-flash-1214';
export const DEFAULT_AI_BASE_URL = 'https://openrouter.ai/api/v1';
export const DEFAULT_AI_TIMEOUT_MS = 20_000;

export type AiErrorCode =
	| 'AI_NOT_CONFIGURED'
	| 'AI_TIMEOUT'
	| 'AI_HTTP_ERROR'
	| 'AI_NETWORK_ERROR'
	| 'AI_EMPTY_RESPONSE'
	| 'AI_INVALID_JSON';

export interface AiClientConfig {
	apiKey: string;
	model: string;
	baseUrl: string;
	timeoutMs: number;
	reasoningEffort?: 'none' | 'minimal' | 'low' | 'medium' | 'high';
}

export interface AiMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

export interface AiUsage {
	promptTokens: number | null;
	completionTokens: number | null;
	totalTokens: number | null;
	costUsd: number | null;
}

export interface AiJsonResponse<T = unknown> {
	data: T;
	model: string;
	provider: string;
	baseUrl: string;
	httpStatus: number;
	latencySeconds: number;
	usage: AiUsage;
}

export interface StructuredJsonRequest {
	messages: AiMessage[];
	schemaName: string;
	jsonSchema: Record<string, unknown>;
	temperature?: number;
	maxTokens?: number;
	config?: Partial<AiClientConfig>;
	fetchImpl?: typeof fetch;
}

export const EMPTY_AI_USAGE: AiUsage = {
	promptTokens: null,
	completionTokens: null,
	totalTokens: null,
	costUsd: null
};

export class AiClientError extends Error {
	public readonly code: AiErrorCode;
	public readonly httpStatus?: number;
	public readonly latencySeconds: number;
	public readonly model: string;
	public readonly provider: string;
	public readonly baseUrl: string;
	public readonly usage: AiUsage;

	constructor(
		message: string,
		code: AiErrorCode,
		meta: {
			httpStatus?: number;
			latencySeconds: number;
			model: string;
			provider: string;
			baseUrl: string;
			usage?: AiUsage;
		}
	) {
		super(message);
		this.name = 'AiClientError';
		this.code = code;
		this.httpStatus = meta.httpStatus;
		this.latencySeconds = meta.latencySeconds;
		this.model = meta.model;
		this.provider = meta.provider;
		this.baseUrl = meta.baseUrl;
		this.usage = meta.usage ?? { ...EMPTY_AI_USAGE };
	}
}

const VALID_REASONING_EFFORTS = new Set(['none', 'minimal', 'low', 'medium', 'high']);

export function getAiConfig(overrides?: Partial<AiClientConfig>): AiClientConfig {
	const apiKey = (overrides?.apiKey ?? process.env.OPENROUTER_API_KEY ?? '').trim();
	const model = (overrides?.model ?? process.env.AI_MODEL ?? '').trim() || DEFAULT_AI_MODEL;
	const rawBaseUrl =
		(overrides?.baseUrl ?? process.env.AI_BASE_URL ?? '').trim() || DEFAULT_AI_BASE_URL;
	const baseUrl = rawBaseUrl.replace(/\/+$/, '');
	const rawTimeout = overrides?.timeoutMs;
	const timeoutMs =
		typeof rawTimeout === 'number' && Number.isFinite(rawTimeout) && rawTimeout > 0
			? rawTimeout
			: DEFAULT_AI_TIMEOUT_MS;
	const rawEffort = (overrides?.reasoningEffort ?? process.env.AI_REASONING_EFFORT ?? '')
		.trim()
		.toLowerCase();
	const reasoningEffort = VALID_REASONING_EFFORTS.has(rawEffort)
		? (rawEffort as AiClientConfig['reasoningEffort'])
		: model === DEFAULT_AI_MODEL
			? 'none'
			: undefined;

	return { apiKey, model, baseUrl, timeoutMs, reasoningEffort };
}

export function isAiConfigured(overrides?: Partial<AiClientConfig>): boolean {
	return getAiConfig(overrides).apiKey.length > 0;
}

export function isOpenRouterBaseUrl(baseUrl: string): boolean {
	try {
		const host = new URL(baseUrl).hostname.toLowerCase();
		return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
	} catch {
		return false;
	}
}

function defaultProviderName(baseUrl: string): string {
	if (isOpenRouterBaseUrl(baseUrl)) {
		return 'openrouter';
	}
	try {
		return new URL(baseUrl).hostname.toLowerCase();
	} catch {
		return 'custom';
	}
}

function extractMessageText(content: unknown): string | null {
	if (typeof content === 'string') {
		return content;
	}
	if (Array.isArray(content)) {
		const joined = content
			.map((part) => {
				if (typeof part === 'string') return part;
				if (part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string') {
					return (part as { text: string }).text;
				}
				return '';
			})
			.join('')
			.trim();
		return joined || null;
	}
	return null;
}

function stripJsonCodeFence(raw: string): string {
	const trimmed = raw.trim();
	const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
	return fenced ? fenced[1].trim() : trimmed;
}

function toFiniteNumber(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function extractUsage(raw: unknown): AiUsage {
	if (!raw || typeof raw !== 'object') {
		return { ...EMPTY_AI_USAGE };
	}
	const record = raw as Record<string, unknown>;
	return {
		promptTokens: toFiniteNumber(record.prompt_tokens),
		completionTokens: toFiniteNumber(record.completion_tokens),
		totalTokens: toFiniteNumber(record.total_tokens),
		costUsd: toFiniteNumber(record.cost)
	};
}

function isAbortOrTimeoutError(error: unknown): boolean {
	if (!error || typeof error !== 'object') return false;
	const name = (error as { name?: unknown }).name;
	return name === 'TimeoutError' || name === 'AbortError';
}

export async function requestStructuredJson<T = unknown>(
	request: StructuredJsonRequest
): Promise<AiJsonResponse<T>> {
	const config = getAiConfig(request.config);
	const provider = defaultProviderName(config.baseUrl);

	if (!config.apiKey) {
		throw new AiClientError('OPENROUTER_API_KEY is not configured', 'AI_NOT_CONFIGURED', {
			latencySeconds: 0,
			model: config.model,
			provider,
			baseUrl: config.baseUrl
		});
	}

	const fetchFn = request.fetchImpl ?? globalThis.fetch;
	const isOpenRouter = isOpenRouterBaseUrl(config.baseUrl);
	const endpoint = `${config.baseUrl}/chat/completions`;

	const headers: Record<string, string> = {
		Authorization: `Bearer ${config.apiKey}`,
		'Content-Type': 'application/json'
	};
	if (isOpenRouter) {
		headers['HTTP-Referer'] = getCanonicalBaseUrl();
		headers['X-Title'] = 'Creatures of Habit';
	}

	const body: Record<string, unknown> = {
		model: config.model,
		messages: request.messages,
		temperature: request.temperature ?? 0.85,
		max_tokens: request.maxTokens ?? 1800,
		response_format: {
			type: 'json_schema',
			json_schema: {
				name: request.schemaName,
				strict: true,
				schema: request.jsonSchema
			}
		}
	};

	if (isOpenRouter) {
		body.provider = {
			require_parameters: true,
			data_collection: 'deny'
		};
		if (config.reasoningEffort) {
			body.reasoning =
				config.reasoningEffort === 'none'
					? { enabled: false }
					: { effort: config.reasoningEffort };
		}
		body.usage = { include: true };
	}

	const startedAt = performance.now();
	const elapsedSeconds = () => Number(((performance.now() - startedAt) / 1000).toFixed(3));

	let response: Response;
	try {
		response = await fetchFn(endpoint, {
			method: 'POST',
			headers,
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(config.timeoutMs)
		});
	} catch (error) {
		const latencySeconds = elapsedSeconds();
		if (isAbortOrTimeoutError(error)) {
			throw new AiClientError(
				`AI request timed out after ${config.timeoutMs}ms`,
				'AI_TIMEOUT',
				{
					latencySeconds,
					model: config.model,
					provider,
					baseUrl: config.baseUrl
				}
			);
		}
		throw new AiClientError(
			error instanceof Error ? error.message : 'Network error calling AI provider',
			'AI_NETWORK_ERROR',
			{
				latencySeconds,
				model: config.model,
				provider,
				baseUrl: config.baseUrl
			}
		);
	}

	if (!response.ok) {
		let detail = `HTTP ${response.status}`;
		try {
			const errorText = (await response.text()).slice(0, 200).trim();
			if (errorText) {
				detail = `HTTP ${response.status}: ${errorText}`;
			}
		} catch {
			// Ignore body read failures on error responses.
		}
		throw new AiClientError(detail, 'AI_HTTP_ERROR', {
			httpStatus: response.status,
			latencySeconds: elapsedSeconds(),
			model: config.model,
			provider,
			baseUrl: config.baseUrl
		});
	}

	let rawBody: string;
	try {
		rawBody = await response.text();
	} catch (error) {
		const bodyLatency = elapsedSeconds();
		if (isAbortOrTimeoutError(error)) {
			throw new AiClientError(
				`AI request timed out after ${config.timeoutMs}ms`,
				'AI_TIMEOUT',
				{
					httpStatus: response.status,
					latencySeconds: bodyLatency,
					model: config.model,
					provider,
					baseUrl: config.baseUrl
				}
			);
		}
		throw new AiClientError('Failed to read AI provider response body', 'AI_NETWORK_ERROR', {
			httpStatus: response.status,
			latencySeconds: bodyLatency,
			model: config.model,
			provider,
			baseUrl: config.baseUrl
		});
	}

	const latencySeconds = elapsedSeconds();

	let envelope: Record<string, unknown>;
	try {
		const trimmed = rawBody.trim();
		if (!trimmed) {
			throw new Error('empty');
		}
		const decoded: unknown = JSON.parse(trimmed);
		if (!decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
			throw new Error('non-object');
		}
		envelope = decoded as Record<string, unknown>;
	} catch {
		throw new AiClientError('AI provider returned non-JSON envelope', 'AI_INVALID_JSON', {
			httpStatus: response.status,
			latencySeconds,
			model: config.model,
			provider,
			baseUrl: config.baseUrl
		});
	}

	const resolvedModel =
		typeof envelope.model === 'string' && envelope.model.trim()
			? envelope.model.trim()
			: config.model;
	const resolvedProvider =
		typeof envelope.provider === 'string' && envelope.provider.trim()
			? envelope.provider.trim()
			: provider;
	// Extract usage before checking message content/JSON so billed tokens and cost
	// are preserved in error telemetry even when parsing fails.
	const usage = extractUsage(envelope.usage);

	// OpenRouter may flush HTTP 200 keep-alive whitespace and then return an error object in the body.
	if (envelope.error && typeof envelope.error === 'object') {
		const errObj = envelope.error as { message?: unknown; code?: unknown };
		const errMsg =
			typeof errObj.message === 'string' && errObj.message.trim()
				? errObj.message.slice(0, 200)
				: 'Upstream AI provider error';
		const errCode = typeof errObj.code === 'number' ? errObj.code : response.status;
		throw new AiClientError(`Provider error: ${errMsg}`, 'AI_HTTP_ERROR', {
			httpStatus: errCode,
			latencySeconds,
			model: resolvedModel,
			provider: resolvedProvider,
			baseUrl: config.baseUrl,
			usage
		});
	}

	const choices = Array.isArray(envelope.choices) ? envelope.choices : [];
	const firstChoice = choices[0] as { message?: { content?: unknown } } | undefined;
	const rawContent = extractMessageText(firstChoice?.message?.content);

	if (!rawContent) {
		throw new AiClientError('AI response did not include message content', 'AI_EMPTY_RESPONSE', {
			httpStatus: response.status,
			latencySeconds,
			model: resolvedModel,
			provider: resolvedProvider,
			baseUrl: config.baseUrl,
			usage
		});
	}

	let parsed: T;
	try {
		parsed = JSON.parse(stripJsonCodeFence(rawContent)) as T;
	} catch {
		throw new AiClientError('AI message content was not valid JSON', 'AI_INVALID_JSON', {
			httpStatus: response.status,
			latencySeconds,
			model: resolvedModel,
			provider: resolvedProvider,
			baseUrl: config.baseUrl,
			usage
		});
	}

	return {
		data: parsed,
		model: resolvedModel,
		provider: resolvedProvider,
		baseUrl: config.baseUrl,
		httpStatus: response.status,
		latencySeconds,
		usage
	};
}
