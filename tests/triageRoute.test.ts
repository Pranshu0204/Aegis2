import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/server/app.js';
import { DISCLAIMER } from '../src/server/config/disclaimer.js';
import { MODELS } from '../src/server/services/modelRouter.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import type { LogEntry } from '../src/server/types/modules.js';
import { DEFAULT_MODELS, type ModelConfig } from '../src/server/config/models.js';

const TOKEN = 'test-token-0123456789-0123456789-ab';
const auth = { Authorization: `Bearer ${TOKEN}` };
const INPUT = 'Pt reports chest pain for 2 days. Takes aspirin 81 mg daily.';
const ctx = { assertion: 'present', experiencer: 'patient' };

const intake = {
  chief_complaint: { text: 'chest pain', source_quote: 'chest pain for 2 days' },
  symptoms: [{ name: 'chest pain', onset: null, duration: '2 days', severity: null, source_quote: 'chest pain for 2 days', ...ctx }],
  vitals: { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null },
  medications: [],
  allergies: [],
  comorbidities: [],
  red_flag_mentions: [],
  missing_information: ['allergies'],
  language: 'English',
};
const triage = (esi: number) => ({
  esi_level: esi,
  rationale: [{ statement: 'Chest pain reported', source_quote: 'chest pain for 2 days' }],
  differential: [],
});

function make(handler: (isIntake: boolean) => unknown, models?: ModelConfig) {
  const logs: LogEntry[] = [];
  const create = vi.fn(async (b: { model: string; messages: { content: string }[] }) => handler(b.messages[0]!.content.includes('intake extraction component')));
  const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, models, log: (e) => logs.push(e) });
  return { app, logs, create };
}
const reply = (o: unknown) => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(o) } }] });

describe('POST /api/v1/triage', () => {
  it('returns the triage result with floor applied, disclaimer, and the triage model logged', async () => {
    const { app, logs } = make((isIntake) => reply(isIntake ? intake : triage(4)));
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(200);
    expect(res.body.triage).toMatchObject({ esi_level: 2, model_esi_level: 4, esi_floor_applied: true, guideline_grounding: 'unavailable' });
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(logs.find((l) => l.module === 'triage')).toMatchObject({ status: 200, model: MODELS.reasoning });
  });

  it('uses app-configured models in both stages and reports the actual IDs', async () => {
    const models = { ...DEFAULT_MODELS, fallback: 'test/intake', reasoning: 'test/triage' };
    const { app, logs, create } = make((isIntake) => reply(isIntake ? intake : triage(4)), models);
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(200);
    expect(create.mock.calls.map(([body]) => body.model)).toEqual([models.fallback, models.reasoning]);
    expect(res.body.models).toEqual({ intake: models.fallback, triage: models.reasoning });
    expect(logs.find((entry) => entry.module === 'triage')?.model).toBe(models.reasoning);
    expect(res.body.triage.esi_level).toBe(2);
  });

  it('returns deterministic red flags with the error when every provider fails', async () => {
    const { app } = make(() => {
      throw new Error('down');
    });
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.degraded.esi_floor).toBe(2);
    expect(res.body.degraded.red_flags[0]).toMatchObject({ id: 'chest_pain', quote: 'chest pain' });
    expect(res.body.degraded.alert).toMatch(/AI unavailable/i);
    expect(res.body.disclaimer).toBe(DISCLAIMER);
  });

  it('returns deterministic red flags when the model output is rejected (502)', async () => {
    const bad = { ...triage(3), rationale: [{ statement: 'x', source_quote: 'fabricated quote' }] };
    const { app } = make((isIntake) => reply(isIntake ? intake : bad));
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('OUTPUT_REJECTED');
    expect(res.body.degraded.esi_floor).toBe(2);
    expect(JSON.stringify(res.body)).not.toContain('fabricated');
  });

  it('still returns deterministic red flags when no provider is configured', async () => {
    const app = createApp({ authToken: TOKEN, log: () => {} });
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('PROVIDER_NOT_CONFIGURED');
    expect(res.body.degraded.red_flags).toHaveLength(1);
  });

  it('keeps vital-sign flags in the 502 when triage output is rejected after a successful intake', async () => {
    const input = INPUT + ' SpO2 88%.';
    const withVital = { ...intake, vitals: { ...intake.vitals, spo2: { value: 88, unit: '%', source_quote: 'SpO2 88%' } } };
    const bad = { ...triage(3), rationale: [{ statement: 'x', source_quote: 'fabricated quote' }] };
    const { app } = make((isIntake) => reply(isIntake ? withVital : bad));
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input });
    expect(res.status).toBe(502);
    expect(res.body.degraded.red_flags.map((f: { id: string }) => f.id)).toEqual(expect.arrayContaining(['chest_pain', 'vital_spo2']));
  });

  it('keeps the red-flag screen on an unexpected internal error', async () => {
    const create = vi.fn(async () => undefined);
    const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, log: () => {} });
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('INTERNAL_ERROR');
    expect(res.body.degraded.esi_floor).toBe(2);
    expect(res.body.disclaimer).toBe(DISCLAIMER);
  });

  it('sheds load above the in-flight cap with 503 BUSY, keeping the red-flag screen', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const create = vi.fn(async () => {
      await gate;
      return reply(intake);
    });
    const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, maxInFlight: 1, log: () => {} });
    const first = request(app).post('/api/v1/triage').set(auth).send({ input: INPUT }).then((r) => r);
    await vi.waitFor(() => expect(create).toHaveBeenCalled());
    const second = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(second.status).toBe(503);
    expect(second.body.error).toBe('BUSY');
    expect(second.headers['retry-after']).toBeDefined();
    expect(second.body.degraded.esi_floor).toBe(2);
    expect(second.body.disclaimer).toBe(DISCLAIMER);
    release();
    await first;
  });

  it('frees the in-flight slot after a request finishes or fails', async () => {
    const create = vi.fn(async () => {
      throw new Error('down');
    });
    const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, maxInFlight: 1, log: () => {} });
    for (let i = 0; i < 3; i++) {
      const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
      expect(res.body.error).toBe('AI_UNAVAILABLE');
    }
  });

  it('gives every upstream call an abort signal and a request deadline', async () => {
    const create = vi.fn(async (_b: unknown, _o?: { signal?: AbortSignal }) => reply(intake));
    const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, log: () => {} });
    await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT });
    expect(create.mock.calls.length).toBeGreaterThan(0);
    for (const c of create.mock.calls) expect(c[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('validates age_years', async () => {
    const app = createApp({ authToken: TOKEN, log: () => {} });
    for (const age of [-1, 121, 'x']) {
      const res = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT, age_years: age });
      expect(res.status).toBe(400);
      expect(res.body.fields).toContain('age_years');
    }
  });

  it('degraded block uses text-parsed vitals, the ESI 1 rules, and the supplied age', async () => {
    const app = createApp({ authToken: TOKEN, log: () => {} });
    const ill = await request(app).post('/api/v1/triage').set(auth).send({ input: 'Hard to wake. SpO2 86%.' });
    expect(ill.body.degraded.esi_floor).toBe(1);
    const adult = await request(app).post('/api/v1/triage').set(auth).send({ input: 'Cough. HR 150 bpm.' });
    expect(adult.body.degraded.esi_floor).toBe(2);
    const infant = await request(app).post('/api/v1/triage').set(auth).send({ input: 'Cough. HR 150 bpm.', age_years: 0.5 });
    expect(infant.body.degraded.esi_floor).toBeNull();
  });

  it('degraded block is empty (no floor) for text without red flags', async () => {
    const app = createApp({ authToken: TOKEN, log: () => {} });
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: 'Cough for two days.' });
    expect(res.body.degraded).toMatchObject({ red_flags: [], esi_floor: null });
  });
});
