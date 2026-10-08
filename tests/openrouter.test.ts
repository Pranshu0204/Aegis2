import { describe, it, expect, vi } from 'vitest';
import { callWithFallback, createOpenRouterClient, AllProvidersFailedError, type ChatClient } from '../src/server/services/openrouter.js';

const ok = (model: string) => ({ id: 'x', model, choices: [{ message: { role: 'assistant', content: 'hi' } }] });

function fake(impl: (model: string) => unknown) {
  const create = vi.fn(async (body: { model: string; messages: unknown[] }, _opts?: { signal?: AbortSignal }) => impl(body.model));
  return { client: { chat: { completions: { create } } } as unknown as ChatClient, create };
}

describe('createOpenRouterClient', () => {
  it('disables SDK-internal retries so the per-call timeout budget holds', () => {
    expect((createOpenRouterClient('k') as unknown as { maxRetries: number }).maxRetries).toBe(0);
  });
});

describe('callWithFallback', () => {
  it('returns the first model that succeeds', async () => {
    const { client, create } = fake((m) => ok(m));
    const r = await callWithFallback(client, { prompt: 'p', model: 'primary/m' });
    expect(r.model).toBe('primary/m');
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toMatchObject({ model: 'primary/m', messages: [{ role: 'user', content: 'p' }] });
  });

  it('falls through to the next model on failure', async () => {
    const { client, create } = fake((m) => {
      if (m === 'primary/m') throw Object.assign(new Error('boom'), { status: 503 });
      return ok(m);
    });
    const r = await callWithFallback(client, { prompt: 'p', model: 'primary/m' });
    expect(r.model).toBe('deepseek/deepseek-r1');
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('never calls the same model twice', async () => {
    const { client, create } = fake(() => {
      throw new Error('down');
    });
    await expect(callWithFallback(client, { prompt: 'p', model: 'deepseek/deepseek-r1' })).rejects.toThrow();
    const models = create.mock.calls.map((c) => c[0].model);
    expect(new Set(models).size).toBe(models.length);
    expect(models).toHaveLength(3);
  });

  it('throws AllProvidersFailedError with attempts after every model fails', async () => {
    const { client } = fake(() => {
      throw Object.assign(new Error('x'), { status: 429, name: 'RateLimitError' });
    });
    const err = await callWithFallback(client, { prompt: 'p', model: 'a/b' }).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(err.attempts).toHaveLength(4);
    expect(err.attempts[0]).toEqual({ model: 'a/b', name: 'RateLimitError', status: 429 });
  });

  it('enforces a per-call timeout signal (5s default)', async () => {
    const { client, create } = fake((m) => ok(m));
    await callWithFallback(client, { prompt: 'p', model: 'a/b' });
    expect(create.mock.calls[0]![1]!.signal).toBeInstanceOf(AbortSignal);
  });

  it('gives reasoning models a long timeout and standard models the 5s budget', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    const { client } = fake((m) => {
      if (m !== 'google/gemini-3-flash') throw new Error('down');
      return ok(m);
    });
    await callWithFallback(client, { prompt: 'p', model: 'meta-llama/llama-3-70b-medical' });
    const used = spy.mock.calls.map((c) => c[0]);
    spy.mockRestore();
    expect(used).toEqual([5_000, 60_000, 5_000]);
  });

  it('lets an explicit timeoutMs override the per-model default', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    const { client } = fake((m) => ok(m));
    await callWithFallback(client, { prompt: 'p', model: 'deepseek/deepseek-r1', timeoutMs: 1234 });
    const used = spy.mock.calls.map((c) => c[0]);
    spy.mockRestore();
    expect(used).toEqual([1234]);
  });

  it('makes no further attempts once the request deadline has passed', async () => {
    const { client, create } = fake((m) => ok(m));
    const err = await callWithFallback(client, { prompt: 'p', model: 'a/b', deadline: Date.now() - 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(AllProvidersFailedError);
    expect(create).not.toHaveBeenCalled();
  });

  it('clamps each attempt timeout to the time left in the request budget', async () => {
    const spy = vi.spyOn(AbortSignal, 'timeout');
    const { client } = fake((m) => ok(m));
    await callWithFallback(client, { prompt: 'p', model: 'deepseek/deepseek-r1', deadline: Date.now() + 2000 });
    const used = spy.mock.calls.map((c) => c[0]);
    spy.mockRestore();
    expect(used[0]).toBeLessThanOrEqual(2000);
    expect(used[0]).toBeGreaterThan(0);
  });

  it('stops immediately when the caller aborts (client disconnected)', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { client, create } = fake((m) => ok(m));
    await expect(callWithFallback(client, { prompt: 'p', model: 'a/b', signal: ctrl.signal })).rejects.toBeInstanceOf(AllProvidersFailedError);
    expect(create).not.toHaveBeenCalled();
  });

  it('passes a signal that aborts when the caller aborts mid-flight', async () => {
    const ctrl = new AbortController();
    const { client, create } = fake((m) => ok(m));
    await callWithFallback(client, { prompt: 'p', model: 'a/b', signal: ctrl.signal });
    const sent = create.mock.calls[0]![1]!.signal!;
    expect(sent.aborted).toBe(false);
    ctrl.abort();
    expect(sent.aborted).toBe(true);
  });

  it('prepends a system message when given', async () => {
    const { client, create } = fake((m) => ok(m));
    await callWithFallback(client, { prompt: 'p', system: 'be safe', model: 'a/b' });
    expect(create.mock.calls[0]![0].messages).toEqual([
      { role: 'system', content: 'be safe' },
      { role: 'user', content: 'p' },
    ]);
  });

  it('never logs provider error messages (may echo PHI)', async () => {
    const { client } = fake(() => {
      throw new Error('echoed PHI-SECRET-123');
    });
    const log = vi.fn();
    await callWithFallback(client, { prompt: 'p', model: 'a/b', log }).catch(() => {});
    expect(log).toHaveBeenCalled();
    expect(JSON.stringify(log.mock.calls)).not.toContain('PHI-SECRET');
  });
});
