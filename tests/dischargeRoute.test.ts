import { describe, it, expect, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/server/app.js';
import { DISCLAIMER } from '../src/server/config/disclaimer.js';
import { MODELS } from '../src/server/services/modelRouter.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import type { LogEntry } from '../src/server/types/modules.js';

const TOKEN = 'test-token-0123456789-0123456789-ab';
const auth = { Authorization: `Bearer ${TOKEN}` };
const NOTES = 'Start amoxicillin 500 mg three times daily. Follow up with Dr Lee in 2 weeks. NKDA.';

const good = {
  medications: [
    { name: 'amoxicillin', dose: '500 mg', frequency: 'three times daily', route: null, duration: null, action: 'start', source_quote: 'Start amoxicillin 500 mg three times daily' },
  ],
  follow_up: [{ with: 'Dr Lee', when: '2 weeks', reason: null, source_quote: 'Follow up with Dr Lee in 2 weeks' }],
};
const reply = (o: unknown) => ({ choices: [{ message: { role: 'assistant', content: JSON.stringify(o) } }] });

function make(handler: () => unknown) {
  const logs: LogEntry[] = [];
  const create = vi.fn(async () => handler());
  const app = createApp({ authToken: TOKEN, client: { chat: { completions: { create } } } as unknown as ChatClient, log: (e) => logs.push(e) });
  return { app, logs, create };
}
const post = (app: ReturnType<typeof createApp>, body: object) => request(app).post('/api/v1/discharge').set(auth).send(body);

describe('POST /api/v1/discharge', () => {
  it('returns the restated plan, gaps, age, model, and the fixed disclaimer', async () => {
    const { app, logs } = make(() => reply(good));
    const res = await post(app, { input: NOTES, age_years: 67 });
    expect(res.status).toBe(200);
    expect(res.body.discharge.medications[0]).toMatchObject({ name: 'amoxicillin', dose: '500 mg' });
    expect(res.body.discharge).toMatchObject({ gaps: [], age_years: 67 });
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(logs.find((l) => l.module === 'discharge')).toMatchObject({ status: 200, model: MODELS.fallback });
  });

  it('flags gaps in the response without inventing any detail', async () => {
    const sparse = { medications: [{ name: 'amoxicillin', dose: null, frequency: null, route: null, duration: null, action: 'unspecified', source_quote: 'Prescribed amoxicillin' }], follow_up: [] };
    const { app } = make(() => reply(sparse));
    const res = await post(app, { input: 'Prescribed amoxicillin. Wound clean.', age_years: 40 });
    expect(res.status).toBe(200);
    expect(res.body.discharge.medications[0]).toMatchObject({ dose: null, frequency: null });
    expect(res.body.discharge.gaps.map((g: { code: string }) => g.code)).toEqual([
      'MED_MISSING_DOSE',
      'MED_MISSING_FREQUENCY',
      'NO_FOLLOW_UP_DOCUMENTED',
      'ALLERGY_STATUS_NOT_DOCUMENTED',
    ]);
  });

  it('rejects an invented dose with 502 and never returns the model text', async () => {
    const invented = { ...good, medications: [{ ...good.medications[0], dose: '1000 mg' }] };
    const { app } = make(() => reply(invented));
    const res = await post(app, { input: NOTES, age_years: 40 });
    expect(res.status).toBe(502);
    expect(res.body.error).toBe('OUTPUT_REJECTED');
    expect(res.body.disclaimer).toBe(DISCLAIMER);
    expect(JSON.stringify(res.body)).not.toContain('1000');
  });

  it('503s when every provider fails and when no provider is configured', async () => {
    const { app } = make(() => {
      throw new Error('down');
    });
    const down = await post(app, { input: NOTES, age_years: 40 });
    expect(down.status).toBe(503);
    expect(down.body.error).toBe('AI_UNAVAILABLE');
    const bare = createApp({ authToken: TOKEN, log: () => {} });
    const none = await post(bare, { input: NOTES, age_years: 40 });
    expect(none.status).toBe(503);
    expect(none.body.error).toBe('PROVIDER_NOT_CONFIGURED');
  });

  it('requires age_years and never calls a model without it', async () => {
    const { app, create } = make(() => reply(good));
    const res = await post(app, { input: NOTES });
    expect(res.status).toBe(400);
    expect(res.body.fields).toEqual(['age_years']);
    expect(create).not.toHaveBeenCalled();
  });
});
