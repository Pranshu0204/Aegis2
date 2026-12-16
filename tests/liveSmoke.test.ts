import { describe, expect, it, vi } from 'vitest';
import { budgetedClient, runLiveSmoke } from '../scripts/smoke-openrouter.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import type { ModelCatalogReport } from '../src/server/services/modelCatalog.js';

describe('live smoke authorization', () => {
  it.each([
    {},
    { AEGIS_RUN_LIVE_TESTS: '0', OPENROUTER_API_KEY: 'never-use-this-key', AEGIS_LIVE_MAX_REQUESTS: '8' },
    { AEGIS_RUN_LIVE_TESTS: '1', AEGIS_LIVE_MAX_REQUESTS: '8' },
    { AEGIS_RUN_LIVE_TESTS: '1', OPENROUTER_API_KEY: '   ', AEGIS_LIVE_MAX_REQUESTS: '8' },
    { AEGIS_RUN_LIVE_TESTS: '1', OPENROUTER_API_KEY: 'never-use-this-key' },
    ...['0', '13', 'Infinity', '1.5', '8junk'].map((limit) => ({ AEGIS_RUN_LIVE_TESTS: '1', OPENROUTER_API_KEY: 'never-use-this-key', AEGIS_LIVE_MAX_REQUESTS: limit })),
  ])('makes no catalog or provider calls without complete explicit authorization (%j)', async (source) => {
    const createClient = vi.fn();
    const checkCatalog = vi.fn();
    const output = vi.fn();
    expect(await runLiveSmoke({ source, createClient, checkCatalog, output })).toBe(1);
    expect(createClient).not.toHaveBeenCalled();
    expect(checkCatalog).not.toHaveBeenCalled();
    expect(JSON.stringify(output.mock.calls)).not.toContain('never-use-this-key');
  });

  it('reports catalog failure without constructing a model client or echoing its error', async () => {
    const createClient = vi.fn();
    const output = vi.fn();
    const checkCatalog = vi.fn(async () => { throw new Error('PRIVATE-CATALOG-ERROR'); });
    expect(await runLiveSmoke({ source: { AEGIS_RUN_LIVE_TESTS: '1', OPENROUTER_API_KEY: 'test-key', AEGIS_LIVE_MAX_REQUESTS: '8' }, createClient, checkCatalog, output })).toBe(1);
    expect(createClient).not.toHaveBeenCalled();
    expect(JSON.stringify(output.mock.calls)).not.toContain('PRIVATE-CATALOG-ERROR');
  });
});

describe('live request cap', () => {
  it.each([0, -1, 13, 1.5, Infinity, NaN])('rejects an unsafe request limit (%s)', (limit) => {
    const create = vi.fn();
    expect(() => budgetedClient({ chat: { completions: { create } } } as unknown as ChatClient, limit)).toThrow(RangeError);
    expect(create).not.toHaveBeenCalled();
  });

  it('counts failed SDK calls and prevents attempts beyond the authorized cap', async () => {
    const create = vi.fn(async () => { throw new Error('provider unavailable'); });
    const tracked = budgetedClient({ chat: { completions: { create } } } as unknown as ChatClient, 1);
    await expect(tracked.client.chat.completions.create({ model: 'test/model', messages: [] })).rejects.toThrow();
    expect(() => tracked.client.chat.completions.create({ model: 'test/model', messages: [] })).toThrow('Live request limit reached.');
    expect(create).toHaveBeenCalledTimes(1);
    expect(tracked.used()).toBe(1);
  });
});

describe('live smoke contracts with a fake provider', () => {
  const record = {
    chief_complaint: { text: 'chest pain', source_quote: 'chest pain for 2 days' },
    symptoms: [{ name: 'chest pain', onset: null, duration: '2 days', severity: null, source_quote: 'chest pain for 2 days', assertion: 'present', experiencer: 'patient' }],
    vitals: { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null },
    medications: [], allergies: [], comorbidities: [], red_flag_mentions: [], missing_information: [], language: 'English',
  };

  function fake() {
    const create = vi.fn(async (body: { model: string; messages: { content: string }[] }) => {
      const first = body.messages[0]!.content;
      const content = first.includes('intake extraction component') ? JSON.stringify(record)
        : first.includes('triage decision-support') ? JSON.stringify({ esi_level: 4, rationale: [{ statement: 'Chest pain reported', source_quote: 'chest pain for 2 days' }], differential: [] })
        : 'OK';
      return { id: 'test', model: body.model, choices: [{ message: { role: 'assistant', content } }] };
    });
    return { create, client: { chat: { completions: { create } } } as unknown as ChatClient };
  }

  const source = { AEGIS_RUN_LIVE_TESTS: '1', OPENROUTER_API_KEY: 'fake-local-key', AEGIS_LIVE_MAX_REQUESTS: '5' };
  const checkCatalog = async (): Promise<ModelCatalogReport> => ({ valid: true, checks: [] });

  it('exercises direct model probes and actual Intake/Triage HTTP contracts without internet access', async () => {
    const { create, client } = fake();
    const output = vi.fn();
    expect(await runLiveSmoke({ source, createClient: () => client, checkCatalog, output })).toBe(0);
    expect(create).toHaveBeenCalledTimes(5);
    expect(output).toHaveBeenLastCalledWith(expect.objectContaining({ check: 'live', status: 'passed', requests_used: 5, request_limit: 5 }));
    expect(JSON.stringify(output.mock.calls)).not.toContain('fake-local-key');
    expect(JSON.stringify(output.mock.calls)).not.toContain('chest pain');
  });

  it('fails clearly when the request cap is exhausted, without another provider call', async () => {
    const { create, client } = fake();
    const output = vi.fn();
    expect(await runLiveSmoke({ source: { ...source, AEGIS_LIVE_MAX_REQUESTS: '4' }, createClient: () => client, checkCatalog, output })).toBe(1);
    expect(create).toHaveBeenCalledTimes(4);
    expect(output).toHaveBeenLastCalledWith(expect.objectContaining({ check: 'live', status: 'failed', requests_used: 4 }));
  });
});
