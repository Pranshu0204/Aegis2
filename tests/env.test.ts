import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadEnv } from '../src/server/config/env.js';

const TOKEN = 'a'.repeat(32);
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
});
