import { afterEach, describe, expect, it, vi } from 'vitest';
import { MODEL_ROLES, type ModelConfig } from '../src/server/config/models.js';
import {
  checkModelCatalog,
  MODEL_CATALOG_URL,
  ModelCatalogError,
} from '../src/server/services/modelCatalog.js';
import { runModelCheck } from '../scripts/check-models.js';

const models: ModelConfig = {
  reasoning: 'example/reasoning',
  multimodal: 'example/multimodal',
  fallback: 'example/fallback',
  multilingual: 'example/multilingual',
};

const metadata = (id: string) => ({
  id,
  architecture: { input_modalities: ['text'], output_modalities: ['text'] },
  supported_parameters: ['max_tokens'],
  endpoints: ['/api/v1/chat/completions'],
});
const catalog = () => ({ data: MODEL_ROLES.map((role) => metadata(models[role])) });
const fetchJson = (value: unknown) => vi.fn<typeof fetch>(async () => Response.json(value));
const source = {
  OPENROUTER_MODEL_REASONING: models.reasoning,
  OPENROUTER_MODEL_MULTIMODAL: models.multimodal,
  OPENROUTER_MODEL_FALLBACK: models.fallback,
  OPENROUTER_MODEL_MULTILINGUAL: models.multilingual,
};

afterEach(() => vi.useRealTimers());

describe('checkModelCatalog', () => {
  it('checks each configured role with a single public request and no credentials', async () => {
    const fetch = fetchJson(catalog());
    const report = await checkModelCatalog(models, { fetch });
    expect(report).toEqual({
      valid: true,
      checks: MODEL_ROLES.map((role) => ({ role, id: models[role], status: 'available', missingCapabilities: [] })),
    });
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledWith(MODEL_CATALOG_URL, {
      method: 'GET', headers: { Accept: 'application/json' }, signal: expect.any(AbortSignal), redirect: 'error',
    });
  });

  it('reports a missing exact ID without accepting prefixes or canonical slugs', async () => {
    const response = catalog();
    response.data[0] = { ...metadata(models.reasoning + '-v2'), canonical_slug: models.reasoning } as never;
    const report = await checkModelCatalog(models, { fetch: fetchJson(response) });
    expect(report.valid).toBe(false);
    expect(report.checks[0]).toEqual({ role: 'reasoning', id: models.reasoning, status: 'missing', missingCapabilities: [] });
    expect(report.checks.slice(1).every((check) => check.status === 'available')).toBe(true);
  });

  it('reports all missing capabilities, including a batch-only endpoint', async () => {
    const response = catalog();
    response.data[0] = {
      ...metadata(models.reasoning),
      architecture: { input_modalities: ['image'], output_modalities: ['audio'] },
      supported_parameters: ['max_completion_tokens'], endpoints: ['/api/v1/batches'],
    };
    const report = await checkModelCatalog(models, { fetch: fetchJson(response) });
    expect(report.valid).toBe(false);
    expect(report.checks[0]).toMatchObject({
      status: 'incompatible', missingCapabilities: ['text input', 'text output', 'max_tokens', 'chat completions'],
    });
  });

  it('accepts shared IDs and optional endpoint metadata without requiring image input', async () => {
    const shared = Object.fromEntries(MODEL_ROLES.map((role) => [role, 'example/shared'])) as unknown as ModelConfig;
    const { endpoints: _endpoints, ...model } = metadata('example/shared');
    const report = await checkModelCatalog(shared, { fetch: fetchJson({ data: [model] }) });
    expect(report.valid).toBe(true);
    expect(report.checks).toHaveLength(4);
  });

  it('classifies an empty but valid catalog as missing models', async () => {
    const report = await checkModelCatalog(models, { fetch: fetchJson({ data: [] }) });
    expect(report.valid).toBe(false);
    expect(report.checks.every((check) => check.status === 'missing')).toBe(true);
  });

  it.each([
    null,
    { data: null },
    { data: ['example/model'] },
    { data: [{ id: 'example/model' }] },
    { data: [{ ...metadata('example/model'), id: 1 }] },
    { data: [{ ...metadata('example/model'), id: ' example/model' }] },
    { data: [{ ...metadata('example/model'), architecture: null }] },
    { data: [{ ...metadata('example/model'), architecture: { input_modalities: ['text'], output_modalities: [null] } }] },
    { data: [{ ...metadata('example/model'), supported_parameters: 'max_tokens' }] },
    { data: [{ ...metadata('example/model'), endpoints: [42] }] },
    { data: [metadata('example/model'), metadata('example/model')] },
  ])('rejects malformed catalog metadata: %j', async (body) => {
    await expect(checkModelCatalog(models, { fetch: fetchJson(body) })).rejects.toMatchObject({
      code: 'CATALOG_SCHEMA', reason: 'invalid_metadata',
    });
  });

  it('validates unrelated rows rather than silently trusting a partial catalog', async () => {
    const body = { data: [...catalog().data, { id: 'unrelated/model', supported_parameters: null }] };
    await expect(checkModelCatalog(models, { fetch: fetchJson(body) })).rejects.toMatchObject({
      code: 'CATALOG_SCHEMA', reason: 'invalid_metadata',
    });
  });

  it('classifies invalid JSON separately from unavailable transport', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response('{not json'));
    await expect(checkModelCatalog(models, { fetch })).rejects.toMatchObject({ code: 'CATALOG_SCHEMA', reason: 'invalid_json' });
  });

  it('classifies HTTP errors without reading or exposing the response body', async () => {
    const response = new Response('private provider details', { status: 503 });
    const json = vi.spyOn(response, 'json');
    await expect(checkModelCatalog(models, { fetch: vi.fn(async () => response) })).rejects.toMatchObject({
      code: 'CATALOG_UNAVAILABLE', reason: 'http', status: 503,
    });
    expect(json).not.toHaveBeenCalled();
  });

  it('redacts thrown transport details', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => { throw new Error('private provider details'); });
    const error = await checkModelCatalog(models, { fetch }).catch((error: unknown) => error);
    expect(error).toBeInstanceOf(ModelCatalogError);
    expect(error).toMatchObject({ code: 'CATALOG_UNAVAILABLE', reason: 'network' });
    expect(String(error)).not.toContain('private provider details');
  });

  it('classifies a failed response body as unavailable', async () => {
    const response = new Response('unused');
    vi.spyOn(response, 'json').mockRejectedValue(new TypeError('private body read failure'));
    await expect(checkModelCatalog(models, { fetch: vi.fn(async () => response) })).rejects.toMatchObject({
      code: 'CATALOG_UNAVAILABLE', reason: 'network',
    });
  });

  it('aborts a stalled request at the deadline, even if transport ignores the signal', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, options) => {
      signal = options?.signal ?? undefined;
      return await new Promise<Response>(() => {});
    });
    const pending = expect(checkModelCatalog(models, { fetch, timeoutMs: 25 })).rejects.toMatchObject({
      code: 'CATALOG_UNAVAILABLE', reason: 'timeout',
    });
    await vi.advanceTimersByTimeAsync(25);
    await pending;
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the same deadline active while reading the body', async () => {
    vi.useFakeTimers();
    const response = new Response('unused');
    vi.spyOn(response, 'json').mockImplementation(async () => await new Promise(() => {}));
    const pending = expect(checkModelCatalog(models, { fetch: vi.fn(async () => response), timeoutMs: 25 })).rejects.toMatchObject({
      code: 'CATALOG_UNAVAILABLE', reason: 'timeout',
    });
    await vi.advanceTimersByTimeAsync(25);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('handles transports which reject on abort and clears timers after success', async () => {
    vi.useFakeTimers();
    const fetch = vi.fn<typeof globalThis.fetch>(async (_url, options) => await new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new DOMException('private abort details', 'AbortError')), { once: true });
    }));
    const pending = expect(checkModelCatalog(models, { fetch, timeoutMs: 25 })).rejects.toMatchObject({ reason: 'timeout' });
    await vi.advanceTimersByTimeAsync(25);
    await pending;
    await checkModelCatalog(models, { fetch: fetchJson(catalog()) });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([0, -1, Infinity, NaN, 60_001, 1.5])('rejects an unbounded timeout (%s) before fetching', async (timeoutMs) => {
    const fetch = fetchJson(catalog());
    await expect(checkModelCatalog(models, { fetch, timeoutMs })).rejects.toBeInstanceOf(RangeError);
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('runModelCheck', () => {
  it('uses model-only configuration and returns success for compatible IDs', async () => {
    const output = vi.fn();
    const exitCode = await runModelCheck({ source, output, fetch: fetchJson(catalog()) });
    expect(exitCode).toBe(0);
    for (const role of MODEL_ROLES) expect(output).toHaveBeenCalledWith(`AVAILABLE ${role}: ${models[role]}`);
  });

  it('returns nonzero and identifies missing and incompatible role IDs', async () => {
    const response = catalog();
    response.data.shift();
    response.data[0]!.supported_parameters = [];
    const output = vi.fn();
    expect(await runModelCheck({ source, output, fetch: fetchJson(response) })).toBe(1);
    expect(output).toHaveBeenCalledWith(`MISSING reasoning: ${models.reasoning}`);
    expect(output).toHaveBeenCalledWith(`INCOMPATIBLE multimodal: ${models.multimodal} (requires: max_tokens)`);
  });

  it('does not inspect credential properties', async () => {
    const sourceWithSecrets = { ...source };
    Object.defineProperty(sourceWithSecrets, 'OPENROUTER_API_KEY', { get: () => { throw new Error('credential read'); } });
    Object.defineProperty(sourceWithSecrets, 'GATEWAY_AUTH_TOKEN', { get: () => { throw new Error('credential read'); } });
    expect(await runModelCheck({ source: sourceWithSecrets, output: vi.fn(), fetch: fetchJson(catalog()) })).toBe(0);
  });

  it.each([
    { fetch: vi.fn(async () => { throw new Error('secret provider message'); }), expected: 'CATALOG_UNAVAILABLE: network.' },
    { fetch: fetchJson({ data: 'secret provider message' }), expected: 'CATALOG_SCHEMA: invalid_metadata.' },
    { fetch: vi.fn(async () => new Response('secret provider message', { status: 429 })), expected: 'CATALOG_UNAVAILABLE: http (HTTP 429).' },
  ])('prints safe distinct diagnostics: $expected', async ({ fetch, expected }) => {
    const output = vi.fn();
    expect(await runModelCheck({ source, output, fetch })).toBe(1);
    expect(output).toHaveBeenCalledOnce();
    expect(output).toHaveBeenCalledWith(expected);
    expect(JSON.stringify(output.mock.calls)).not.toContain('secret provider message');
  });

  it('reports invalid configuration before requesting the catalog', async () => {
    const fetch = fetchJson(catalog());
    const output = vi.fn();
    expect(await runModelCheck({ source: { ...source, OPENROUTER_MODEL_REASONING: 'invalid model id' }, output, fetch })).toBe(1);
    expect(output).toHaveBeenCalledWith('MODEL_CONFIG_INVALID: model configuration is invalid.');
    expect(fetch).not.toHaveBeenCalled();
  });
});
