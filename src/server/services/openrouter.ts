import OpenAI from 'openai';
import { DEFAULT_MODELS, type ModelConfig } from '../config/models.js';

export type ChatClient = Pick<OpenAI, 'chat'>;

const fallbackModels = (models: ModelConfig): readonly string[] => [models.reasoning, models.fallback, models.multimodal];
export const DEFAULT_FALLBACKS = Object.freeze(fallbackModels(DEFAULT_MODELS));

export interface Attempt {
  model: string;
  name: string;
  status?: number;
}

export class AllProvidersFailedError extends Error {
  constructor(readonly attempts: Attempt[]) {
    super('All model providers failed.');
  }
}

export function createOpenRouterClient(apiKey: string, siteUrl?: string): ChatClient {
  return new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey,
    maxRetries: 0, // SDK retries would reuse the same timeout signal and break the fallback budget
    defaultHeaders: { ...(siteUrl && { 'HTTP-Referer': siteUrl }), 'X-Title': 'AEGIS Medical AI' },
  });
}

// Reasoning models think for many seconds before answering; standard models keep the 5s degraded-mode budget.
export const STANDARD_TIMEOUT_MS = 5_000;
export const REASONING_TIMEOUT_MS = 60_000;
export const defaultTimeoutMs = (model: string, models: ModelConfig = DEFAULT_MODELS) =>
  model === models.reasoning ? REASONING_TIMEOUT_MS : STANDARD_TIMEOUT_MS;

// Per-request limits: abort when the client disconnects, and stop trying models when the total budget is spent.
export interface CallCtx {
  signal?: AbortSignal;
  deadline?: number;
}

export interface CallOptions extends CallCtx {
  prompt: string;
  system?: string;
  model: string;
  models?: ModelConfig;
  fallbacks?: readonly string[];
  timeoutMs?: number;
  maxTokens?: number;
  log?: (a: Attempt) => void;
}

const defaultLog = (a: Attempt) => console.warn(JSON.stringify({ msg: 'model failed, falling back', ...a }));

export async function callWithFallback(client: ChatClient, opts: CallOptions) {
  const { prompt, system, model, models = DEFAULT_MODELS, timeoutMs, maxTokens, signal, deadline, log = defaultLog } = opts;
  const fallbacks = opts.fallbacks ?? fallbackModels(models);
  const messages = [...(system ? [{ role: 'system' as const, content: system }] : []), { role: 'user' as const, content: prompt }];
  const attempts: Attempt[] = [];

  for (const m of new Set([model, ...fallbacks])) {
    if (signal?.aborted) break;
    const remaining = deadline === undefined ? Infinity : deadline - Date.now();
    if (remaining <= 0) break;
    const ms = Math.ceil(Math.min(timeoutMs ?? defaultTimeoutMs(m, models), remaining));
    try {
      const attemptSignal = signal ? AbortSignal.any([AbortSignal.timeout(ms), signal]) : AbortSignal.timeout(ms);
      const completion = await client.chat.completions.create({ model: m, messages, ...(maxTokens && { max_tokens: maxTokens }) }, { signal: attemptSignal });
      return { model: m, completion };
    } catch (err) {
      // Name and status only: provider error messages can echo prompt content (PHI).
      const e = err as { name?: string; status?: number };
      const a: Attempt = { model: m, name: e?.name ?? 'Error', ...(e?.status !== undefined && { status: e.status }) };
      attempts.push(a);
      log(a);
    }
  }
  throw new AllProvidersFailedError(attempts);
}
