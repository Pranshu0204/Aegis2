import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/server/app.js';
import { DISCLAIMER } from '../src/server/config/disclaimer.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import type { LogEntry } from '../src/server/types/modules.js';
import { DEFAULT_MODELS, type ModelConfig } from '../src/server/config/models.js';

const TOKEN = 'test-token-0123456789-0123456789-ab';
const auth = { Authorization: `Bearer ${TOKEN}` };
const INPUT = 'Pt reports chest pain for 2 days. Takes aspirin 81 mg daily.';

const good = {
  chief_complaint: { text: 'chest pain', source_quote: 'chest pain for 2 days' },
  symptoms: [],
  vitals: { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null },
  medications: [{ name: 'aspirin', dose: '81 mg', frequency: 'daily', source_quote: 'aspirin 81 mg daily', assertion: 'present', experiencer: 'patient' }],
  allergies: [],
  comorbidities: [],
  red_flag_mentions: [],
  missing_information: [],
  language: 'English',
};

function make(handler: (model: string) => unknown, models?: ModelConfig) {
  const logs: LogEntry[] = [];
  const create = vi.fn(async (body: { model: string }) => handler(body.model));
  const client = { chat: { completions: { create } } } as unknown as ChatClient;
  const app = createApp({ authToken: TOKEN, client, models, log: (e) => logs.push(e) });
  return { app, logs, create };
}
const reply = (o: unknown) => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(o) } }] });

describe('POST /api/v1/intake', () => {
  it('returns the verified record, model, and the fixed disclaimer', async () => {
    const { app, logs } = make(() => reply(good));
    const res = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT });
    expect(res.status).toBe(200);
    expect(res.body.record.medications[0].name).toBe('aspirin');
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(logs.find((l) => l.module === 'intake')).toMatchObject({ status: 200, model: DEFAULT_MODELS.fallback });
  });

  it('passes app configuration to intake and its fallback chain', async () => {
    const models = { ...DEFAULT_MODELS, fallback: 'test/routine', reasoning: 'test/reasoning' };
    const { app, create } = make((model) => {
      if (model === models.fallback) throw new Error('synthetic provider failure');
      return reply(good);
    }, models);
    const res = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT });
    expect(res.status).toBe(200);
    expect(res.body.model).toBe(models.reasoning);
    expect(create.mock.calls.map(([body]) => body.model)).toEqual([models.fallback, models.reasoning]);
  });

  it('rejects ungrounded output with 502 and never returns the model text', async () => {
    const bad = { ...good, allergies: [{ substance: 'penicillin', reaction: null, source_quote: 'allergic to penicillin', assertion: 'present', experiencer: 'patient' }] };
    const { app, logs } = make(() => reply(bad));
    const res = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('OUTPUT_REJECTED');
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(JSON.stringify(res.body)).not.toContain('penicillin');
    expect(logs.find((l) => l.module === 'intake')?.model).toBe(DEFAULT_MODELS.fallback);
  });

  it('503s with the disclaimer when every provider fails', async () => {
    const { app } = make(() => {
      throw new Error('down');
    });
    const res = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('AI_UNAVAILABLE');
    expect(res.body.disclaimer).toBe(DISCLAIMER);
  });

  it('503s when no provider key is configured', async () => {
    const app = createApp({ authToken: TOKEN, log: () => {} });
    const res = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT });
    expect(res.status).toBe(503);
    expect(res.body.error).toBe('PROVIDER_NOT_CONFIGURED');
    expect(res.body.disclaimer).toBe(DISCLAIMER);
  });

  it('still validates input before calling any model', async () => {
    const { app, create } = make(() => reply(good));
    const res = await request(app).post('/api/v1/intake').set(auth).send({});
    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });
});
