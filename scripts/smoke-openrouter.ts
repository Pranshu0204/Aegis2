import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import request from 'supertest';
import { createApp } from '../src/server/app.js';
import { DISCLAIMER } from '../src/server/config/disclaimer.js';
import { configuredModelIds, loadModelConfig } from '../src/server/config/models.js';
import { checkModelCatalog } from '../src/server/services/modelCatalog.js';
import { callWithFallback, createOpenRouterClient, type ChatClient } from '../src/server/services/openrouter.js';
import { intakeRecordSchema } from '../src/server/types/intake.js';
import { triageOutputSchema } from '../src/server/types/triage.js';

type Summary = Record<string, string | number>;
type Source = Record<string, string | undefined>;
interface SmokeOptions {
  source?: Source;
  createClient?: typeof createOpenRouterClient;
  checkCatalog?: typeof checkModelCatalog;
  output?: (summary: Summary) => void;
}

class RequestLimitError extends Error {
  constructor() { super('Live request limit reached.'); this.name = 'RequestLimitError'; }
}

// Count actual SDK attempts, including wrapper fallbacks, rather than just successful responses.
export function budgetedClient(client: ChatClient, maxRequests: number) {
  if (!Number.isInteger(maxRequests) || maxRequests < 1 || maxRequests > 12) {
    throw new RangeError('Live request limit must be an integer from 1 to 12.');
  }
  let used = 0;
  const create = (...args: Parameters<ChatClient['chat']['completions']['create']>) => {
    if (used >= maxRequests) throw new RequestLimitError();
    used++;
    return client.chat.completions.create(...args);
  };
  return { client: { chat: { completions: { create } } } as unknown as ChatClient, used: () => used };
}

// Fixed software-test text; never read patient records, uploads, or arbitrary input files.
const INPUT = 'Pt reports chest pain for 2 days. Takes aspirin 81 mg daily.';

export async function runLiveSmoke({ source = process.env, createClient = createOpenRouterClient, checkCatalog = checkModelCatalog, output = (s) => console.log(JSON.stringify(s)) }: SmokeOptions = {}): Promise<number> {
  // These guards precede catalog access, client construction, and all sockets/model calls.
  if (source.AEGIS_RUN_LIVE_TESTS !== '1') {
    output({ check: 'live', status: 'pending', reason: 'Set AEGIS_RUN_LIVE_TESTS=1 to authorize paid requests.' });
    return 1;
  }
  const key = source.OPENROUTER_API_KEY?.trim();
  if (!key) {
    output({ check: 'live', status: 'pending', reason: 'OPENROUTER_API_KEY is required.' });
    return 1;
  }
  const limitText = source.AEGIS_LIVE_MAX_REQUESTS;
  if (!limitText || !/^(?:[1-9]|1[0-2])$/.test(limitText)) {
    output({ check: 'live', status: 'pending', reason: 'Set AEGIS_LIVE_MAX_REQUESTS to an integer from 1 to 12.' });
    return 1;
  }
  let tracked: ReturnType<typeof budgetedClient> | undefined;
  let stage = 'configuration';
  try {
    const models = loadModelConfig(source);
    stage = 'catalog';
    const catalog = await checkCatalog(models);
    assert.ok(catalog.valid);
    tracked = budgetedClient(createClient(key, source.SITE_URL), Number(limitText));
    const client = tracked.client;
    const deadline = Date.now() + 180_000;
    stage = 'model';
    for (const model of configuredModelIds(models)) {
      const start = Date.now();
      const { completion } = await callWithFallback(client, {
        model, models, fallbacks: [], prompt: 'Reply with exactly OK.', maxTokens: 256, deadline,
        log: () => {},
      });
      assert.ok(completion.choices[0]?.message?.content?.trim());
      output({ check: 'model', status: 'passed', model, duration_ms: Date.now() - start });
    }

    const token = randomBytes(32).toString('hex');
    const app = createApp({ authToken: token, client, models, log: () => {} });
    const auth = { Authorization: `Bearer ${token}` };
    let start = Date.now();
    stage = 'intake';
    const intake = await request(app).post('/api/v1/intake').set(auth).send({ input: INPUT, language: 'English' });
    assert.equal(intake.status, 200);
    assert.equal(intake.body.disclaimer, DISCLAIMER);
    const { possible_omissions, ...record } = intake.body.record;
    intakeRecordSchema.parse(record);
    assert.ok(Array.isArray(possible_omissions));
    assert.ok(configuredModelIds(models).includes(intake.body.model));
    output({ check: 'intake', status: 'passed', model: intake.body.model, duration_ms: Date.now() - start });

    start = Date.now();
    stage = 'triage';
    const triage = await request(app).post('/api/v1/triage').set(auth).send({ input: INPUT, language: 'English' });
    assert.equal(triage.status, 200);
    assert.equal(triage.body.disclaimer, DISCLAIMER);
    const result = triage.body.triage;
    triageOutputSchema.parse({ esi_level: result.esi_level, rationale: result.rationale, differential: result.differential });
    assert.equal(result.esi_floor, 2);
    assert.ok(result.esi_level <= result.esi_floor);
    assert.equal(result.guideline_grounding, 'unavailable');
    assert.ok(configuredModelIds(models).includes(triage.body.models.intake));
    assert.ok(configuredModelIds(models).includes(triage.body.models.triage));
    output({ check: 'triage', status: 'passed', model: triage.body.models.triage, duration_ms: Date.now() - start });
    output({ check: 'live', status: 'passed', requests_used: tracked.used(), request_limit: Number(limitText) });
    return 0;
  } catch {
    // Provider, assertion and schema errors can contain prompts/output. Report metadata only.
    output({ check: 'live', status: 'failed', stage, reason: 'A catalog, model, request-limit, or API contract check failed.', requests_used: tracked?.used() ?? 0 });
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  config({ quiet: true });
  process.exitCode = await runLiveSmoke();
}
