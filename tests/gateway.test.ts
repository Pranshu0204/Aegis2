import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/server/app.js';
import type { LogEntry } from '../src/server/types/modules.js';
import { DISCLAIMER } from '../src/server/config/disclaimer.js';

const TOKEN = 'test-token-123';
const auth = { Authorization: `Bearer ${TOKEN}` };

function make(opts: { rateLimitMax?: number } = {}) {
  const logs: LogEntry[] = [];
  const app = createApp({ authToken: TOKEN, log: (e) => logs.push(e), ...opts });
  return { app, logs };
}

describe('gateway', () => {
  it('refuses to start without an auth token (fail closed)', () => {
    expect(() => createApp({ authToken: '' })).toThrow();
  });

  it('GET /health is public and sets security headers', async () => {
    const { app } = make();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects missing and wrong bearer tokens with 401', async () => {
    const { app } = make();
    expect((await request(app).post('/api/v1/triage').send({ input: 'x', age_years: 40 })).status).toBe(401);
    const bad = await request(app).post('/api/v1/triage').set('Authorization', 'Bearer nope').send({ input: 'x', age_years: 40 });
    expect(bad.status).toBe(401);
  });

  it('404s on an unknown module', async () => {
    const { app } = make();
    const res = await request(app).post('/api/v1/unknown').set(auth).send({ input: 'x', age_years: 40 });
    expect(res.status).toBe(404);
  });

  it('400s on invalid body', async () => {
    const { app } = make();
    const res = await request(app).post('/api/v1/triage').set(auth).send({});
    expect(res.status).toBe(400);
  });

  it('requires age_years on every clinical module', async () => {
    const { app } = make();
    for (const m of ['intake', 'triage', 'discharge', 'caregiver', 'chatbot', 'voice']) {
      const res = await request(app).post(`/api/v1/${m}`).set(auth).send({ input: 'x' });
      expect(res.status).toBe(400);
      expect(res.body.fields).toEqual(['age_years']);
    }
  });

  it('carries the fixed disclaimer on 400 and 501 module responses', async () => {
    const { app } = make();
    const bad = await request(app).post('/api/v1/triage').set(auth).send({});
    expect(bad.body.disclaimer).toBe(DISCLAIMER);
    const nyi = await request(app).post('/api/v1/caregiver').set(auth).send({ input: 'x', age_years: 40 });
    expect(nyi.body.disclaimer).toBe(DISCLAIMER);
  });

  it('413s on oversized body', async () => {
    const { app } = make();
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: 'a'.repeat(200_000) });
    expect(res.status).toBe(413);
  });

  it('returns 501 for modules not built yet', async () => {
    const { app } = make();
    for (const m of ['caregiver', 'chatbot', 'voice']) {
      const res = await request(app).post(`/api/v1/${m}`).set(auth).send({ input: 'chest pain', age_years: 40 });
      expect(res.status).toBe(501);
    }
  });

  it('rejects malformed Authorization headers', async () => {
    const { app } = make();
    for (const h of ['Basic abc', 'Bearer', `bearer ${TOKEN}`, '']) {
      const res = await request(app).post('/api/v1/triage').set('Authorization', h).send({ input: 'x', age_years: 40 });
      expect(res.status).toBe(401);
    }
  });

  it('400s (not 500) on malformed JSON and 400s on unknown keys', async () => {
    const { app } = make();
    const bad = await request(app).post('/api/v1/triage').set(auth).set('Content-Type', 'application/json').send('{not json');
    expect(bad.status).toBe(400);
    const extra = await request(app).post('/api/v1/triage').set(auth).send({ input: 'x', age_years: 40, admin: true });
    expect(extra.status).toBe(400);
  });

  it('404s unknown modules without parsing the body', async () => {
    const { app } = make();
    const res = await request(app).post('/api/v1/nope').set(auth).set('Content-Type', 'application/json').send('{not json');
    expect(res.status).toBe(404);
  });

  it('sets Cache-Control: no-store on /api responses', async () => {
    const { app } = make();
    const res = await request(app).post('/api/v1/triage').set(auth).send({ input: 'x', age_years: 40 });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('throttles repeated auth failures independently of the general limit', async () => {
    const { app } = make();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await request(app).post('/api/v1/triage').send({ input: 'x', age_years: 40 })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[11]).toBe(429);
    const ok = await request(app).get('/health');
    expect(ok.status).toBe(200);
  });

  it('does not count successful requests toward the auth-failure limit', async () => {
    const { app } = make();
    for (let i = 0; i < 15; i++) {
      expect((await request(app).post('/api/v1/caregiver').set(auth).send({ input: 'x', age_years: 40 })).status).toBe(501);
    }
  });

  it('rate limits per IP with 429', async () => {
    const { app } = make({ rateLimitMax: 3 });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await request(app).get('/health')).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });

  it('logs [module, model, latency, status] and never the request body', async () => {
    const { app, logs } = make();
    await request(app).post('/api/v1/caregiver').set(auth).send({ input: 'SECRET-PHI-123-45-6789', age_years: 40 });
    const entry = logs.find((l) => l.module === 'caregiver');
    expect(entry).toMatchObject({ module: 'caregiver', status: 501 });
    expect(entry).toHaveProperty('model');
    expect(typeof entry?.latency_ms).toBe('number');
    expect(JSON.stringify(logs)).not.toContain('SECRET-PHI');
  });
});
