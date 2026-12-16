import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { loadEnv } from '../src/server/config/env.js';

const TOKEN = 'a'.repeat(32);
const modelVariables = [
  'OPENROUTER_MODEL_REASONING',
  'OPENROUTER_MODEL_MULTIMODAL',
  'OPENROUTER_MODEL_FALLBACK',
  'OPENROUTER_MODEL_MULTILINGUAL',
] as const;
beforeEach(() => {
  for (const name of modelVariables) vi.stubEnv(name, undefined);
});
afterEach(() => vi.unstubAllEnvs());

describe('loadEnv', () => {
  it('treats an empty OPENROUTER_API_KEY as unset', () => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', TOKEN);
    vi.stubEnv('OPENROUTER_API_KEY', '');
    expect(loadEnv().OPENROUTER_API_KEY).toBeUndefined();
  });

  it('rejects a malformed SITE_URL', () => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', TOKEN);
    vi.stubEnv('SITE_URL', 'not a url\r\nX-Evil: 1');
    expect(() => loadEnv()).toThrow(/SITE_URL/);
  });

  it('reports failing variable names without echoing secret values', () => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', 'short-secret-value');
    const err = (() => { try { loadEnv(); } catch (e) { return e as Error; } })();
    expect(err?.message).toContain('GATEWAY_AUTH_TOKEN');
    expect(err?.message).not.toContain('short-secret-value');
  });

  it('accepts and normalizes model overrides without an API key', () => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', TOKEN);
    vi.stubEnv('OPENROUTER_API_KEY', undefined);
    vi.stubEnv('OPENROUTER_MODEL_REASONING', ' example/reasoning ');
    vi.stubEnv('OPENROUTER_MODEL_FALLBACK', 'example/routine');
    expect(loadEnv()).toMatchObject({
      OPENROUTER_MODEL_REASONING: 'example/reasoning',
      OPENROUTER_MODEL_FALLBACK: 'example/routine',
    });
  });

  it.each(modelVariables)('rejects a blank %s at startup', (name) => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', TOKEN);
    vi.stubEnv(name, '');
    expect(() => loadEnv()).toThrow(name);
  });

  it('reports invalid model variable names without echoing their values', () => {
    vi.stubEnv('GATEWAY_AUTH_TOKEN', TOKEN);
    vi.stubEnv('OPENROUTER_MODEL_MULTILINGUAL', 'SECRET-NOT-A-MODEL');
    const err = (() => { try { loadEnv(); } catch (e) { return e as Error; } })();
    expect(err?.message).toContain('OPENROUTER_MODEL_MULTILINGUAL');
    expect(err?.message).not.toContain('SECRET-NOT-A-MODEL');
  });
});
