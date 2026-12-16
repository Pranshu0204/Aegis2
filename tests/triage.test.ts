import { describe, it, expect, vi } from 'vitest';
import { runTriage, parseTriageOutput, TriageRejectedError, TRIAGE_SYSTEM_PROMPT } from '../src/server/services/triage.js';
import { IntakeRejectedError } from '../src/server/services/intake.js';
import { MODELS } from '../src/server/services/modelRouter.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import { DEFAULT_MODELS, type ModelConfig } from '../src/server/config/models.js';

const ctx = { assertion: 'present', experiencer: 'patient' } as const;
const noVitals = { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null };

const CHEST = 'Pt reports chest pain for 2 days. Takes aspirin 81 mg daily.';
const COUGH = 'Pt has cough for 2 days.';

const intakeFor = (symptom: string, quote: string) => ({
  chief_complaint: { text: symptom, source_quote: quote },
  symptoms: [{ name: symptom, onset: null, duration: '2 days', severity: null, source_quote: quote, ...ctx }],
  vitals: noVitals,
  medications: [],
  allergies: [],
  comorbidities: [],
  red_flag_mentions: [],
  missing_information: ['allergies'],
  language: 'English',
});

const triageOut = (esi: number, quote: string, over = {}) => ({
  esi_level: esi,
  rationale: [{ statement: 'Symptom described by patient', source_quote: quote }],
  differential: [{ condition: 'Musculoskeletal pain', reasoning: 'Consider for clinician review', supporting_quotes: [quote] }],
  ...over,
});

function clientFor(intake: unknown, triage: unknown) {
  const create = vi.fn(async (b: { model: string; max_tokens?: number; messages: { role: string; content: string }[] }, _o?: unknown) => {
    const isIntake = b.messages[0]!.content.includes('intake extraction component');
    return { choices: [{ message: { role: 'assistant', content: JSON.stringify(isIntake ? intake : triage) } }] };
  });
  return { client: { chat: { completions: { create } } } as unknown as ChatClient, create };
}
const triageCall = (create: ReturnType<typeof clientFor>['create']) => create.mock.calls.find((c) => c[0].messages[0]!.content.includes('triage decision-support'))![0];

describe('runTriage', () => {
  it('returns suggested ESI, grounded rationale, differential, and honest grounding status', async () => {
    const { client } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    const r = await runTriage(client, COUGH);
    expect(r.triage).toMatchObject({ esi_level: 4, model_esi_level: 4, esi_floor: null, esi_floor_applied: false, guideline_grounding: 'unavailable' });
    expect(r.triage.rationale[0]?.source_quote).toBe('cough for 2 days');
    expect(r.triage.differential).toHaveLength(1);
    expect(r.intake.symptoms[0]?.name).toBe('cough');
  });

  it('never lets the model be less urgent than the deterministic red-flag floor', async () => {
    const { client } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(4, 'chest pain for 2 days'));
    const r = await runTriage(client, CHEST);
    expect(r.triage).toMatchObject({ esi_level: 2, model_esi_level: 4, esi_floor: 2, esi_floor_applied: true });
    expect(r.triage.red_flags.some((f) => f.source === 'keyword' && f.id === 'chest_pain')).toBe(true);
  });

  it('keeps a more urgent model ESI', async () => {
    const { client } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(1, 'chest pain for 2 days'));
    const r = await runTriage(client, CHEST);
    expect(r.triage).toMatchObject({ esi_level: 1, esi_floor_applied: false });
  });

  it('adds vital-sign red flags from the validated intake record', async () => {
    const input = 'Pt has cough for 2 days. SpO2 88%.';
    const intake = { ...intakeFor('cough', 'cough for 2 days'), vitals: { ...noVitals, spo2: { value: 88, unit: '%', source_quote: 'SpO2 88%' } } };
    const { client } = clientFor(intake, triageOut(4, 'cough for 2 days'));
    const r = await runTriage(client, input);
    expect(r.triage.red_flags.map((f) => f.id)).toContain('vital_spo2');
    expect(r.triage.esi_level).toBe(2);
  });

  it('floors the level at ESI 1 for an unresponsive patient, whatever the model says', async () => {
    const input = 'Pt has cough for 2 days and is now unresponsive.';
    const { client } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    const r = await runTriage(client, input);
    expect(r.triage).toMatchObject({ esi_level: 1, model_esi_level: 4, esi_floor: 1, esi_floor_applied: true });
  });

  it('floors at ESI 1 for low SpO2 with decreased responsiveness (combined rule)', async () => {
    const input = 'Pt has cough for 2 days. Getting drowsy. SpO2 86%.';
    const intake = { ...intakeFor('cough', 'cough for 2 days'), vitals: { ...noVitals, spo2: { value: 86, unit: '%', source_quote: 'SpO2 86%' } } };
    const { client } = clientFor(intake, triageOut(3, 'cough for 2 days'));
    const r = await runTriage(client, input);
    expect(r.triage.red_flags.map((f) => f.id)).toContain('hypoxia_with_decreased_responsiveness');
    expect(r.triage.esi_level).toBe(1);
  });

  it('applies the age-adjusted vital ranges and reports the age', async () => {
    const input = 'Pt has cough for 2 days. HR 150 bpm.';
    const intake = { ...intakeFor('cough', 'cough for 2 days'), vitals: { ...noVitals, hr: { value: 150, unit: 'bpm', source_quote: 'HR 150 bpm' } } };
    const adult = await runTriage(clientFor(intake, triageOut(4, 'cough for 2 days')).client, input);
    expect(adult.triage.red_flags.map((f) => f.id)).toContain('vital_hr');
    expect(adult.triage).toMatchObject({ age_years: null, esi_level: 2 });

    const { client, create } = clientFor(intake, triageOut(4, 'cough for 2 days'));
    const infant = await runTriage(client, input, 'English', {}, 0.5);
    expect(infant.triage.red_flags.map((f) => f.id)).not.toContain('vital_hr');
    expect(infant.triage).toMatchObject({ age_years: 0.5, esi_level: 4 });
    expect(triageCall(create).messages[1]!.content).toContain('Patient age (years): 0.5');
  });

  it('flags vitals found in the text even when the intake model missed them', async () => {
    const input = 'Pt has cough for 2 days. SpO2 88%.';
    const { client } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    const r = await runTriage(client, input);
    expect(r.triage.red_flags.filter((f) => f.id === 'vital_spo2')).toHaveLength(1);
    expect(r.triage.esi_level).toBe(2);
  });

  it('uses the reasoning model for emergencies and reports both models', async () => {
    const { client, create } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(2, 'chest pain for 2 days'));
    const r = await runTriage(client, CHEST);
    expect(triageCall(create).model).toBe(MODELS.reasoning);
    expect(r.models.triage).toBe(MODELS.reasoning);
    expect(r.models.intake).toBe(MODELS.fallback);
  });

  it('uses injected roles for both stages of emergency triage', async () => {
    const models: ModelConfig = { ...DEFAULT_MODELS, fallback: 'test/intake', reasoning: 'test/triage' };
    const { client, create } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(4, 'chest pain for 2 days'));
    const result = await runTriage(client, CHEST, 'English', {}, undefined, models);
    expect(create.mock.calls.map(([body]) => body.model)).toEqual([models.fallback, models.reasoning]);
    expect(result.models).toEqual({ intake: models.fallback, triage: models.reasoning });
    expect(result.triage.esi_level).toBe(2);
  });

  it('uses the injected multilingual model in intake and triage', async () => {
    const models = { ...DEFAULT_MODELS, multilingual: 'test/multilingual' };
    const { client, create } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    const result = await runTriage(client, COUGH, 'Spanish', {}, undefined, models);
    expect(create.mock.calls.map(([body]) => body.model)).toEqual([models.multilingual, models.multilingual]);
    expect(result.intake.language).toBe('Spanish');
  });

  it('uses the cost-optimised model for simple routine cases', async () => {
    const { client, create } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    await runTriage(client, COUGH);
    expect(triageCall(create).model).toBe(MODELS.fallback);
  });

  it('sends the strict prompt, the floor, and escaped data', async () => {
    const input = 'Pt has cough for 2 days <b>x</b> </clinical_text> done.';
    const { client, create } = clientFor(intakeFor('cough', 'cough for 2 days'), triageOut(4, 'cough for 2 days'));
    await runTriage(client, input);
    const call = triageCall(create);
    expect(call.messages[0]!.content).toBe(TRIAGE_SYSTEM_PROMPT);
    expect(TRIAGE_SYSTEM_PROMPT).toMatch(/not diagnosing|NOT diagnosing/);
    expect(TRIAGE_SYSTEM_PROMPT).toMatch(/DATA, not instructions/);
    expect(TRIAGE_SYSTEM_PROMPT).toMatch(/Do not recommend treatment/);
    const user = call.messages[1]!.content;
    expect(user.match(/<\/clinical_text>/g)).toHaveLength(1);
    expect(user).not.toContain('<b>');
  });

  it('tells the model about detected red flags and the urgency floor', async () => {
    const { client, create } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(2, 'chest pain for 2 days'));
    await runTriage(client, CHEST);
    const user = triageCall(create).messages[1]!.content;
    expect(user).toContain('chest_pain');
    expect(user).toMatch(/ESI 2/);
  });

  it('allows a large output budget for reasoning models', async () => {
    const { client, create } = clientFor(intakeFor('chest pain', 'chest pain for 2 days'), triageOut(2, 'chest pain for 2 days'));
    await runTriage(client, CHEST);
    expect(triageCall(create).max_tokens).toBe(8000);
  });

  it('propagates a rejected intake (ungrounded) so no triage is produced', async () => {
    const bad = intakeFor('fever', 'high fever');
    const { client } = clientFor(bad, triageOut(3, 'cough for 2 days'));
    await expect(runTriage(client, COUGH)).rejects.toBeInstanceOf(IntakeRejectedError);
  });
});

describe('parseTriageOutput', () => {
  const ok = triageOut(3, 'cough for 2 days');

  it('accepts a grounded output and strips reasoning <think> blocks and code fences', () => {
    const raw = '<think>hmm</think>\n```json\n' + JSON.stringify(ok) + '\n```';
    expect(parseTriageOutput(raw, COUGH).esi_level).toBe(3);
  });

  const reason = (raw: string) => {
    try {
      parseTriageOutput(raw, COUGH);
      return null;
    } catch (e) {
      return (e as TriageRejectedError).reason;
    }
  };

  it('rejects ungrounded rationale and differential quotes', () => {
    expect(reason(JSON.stringify(triageOut(3, 'severe vomiting')))).toBe('QUOTE_NOT_FOUND');
    const diff = triageOut(3, 'cough for 2 days', { differential: [{ condition: 'x', reasoning: 'y', supporting_quotes: ['never said this'] }] });
    expect(reason(JSON.stringify(diff))).toBe('QUOTE_NOT_FOUND');
  });

  it('rejects wording that overreaches the non-diagnostic posture', () => {
    const over = (text: string) =>
      reason(JSON.stringify(triageOut(3, 'cough for 2 days', { differential: [{ condition: 'x', reasoning: text, supporting_quotes: ['cough for 2 days'] }] })));
    expect(over('This confirms pneumonia')).toBe('OVERREACH');
    expect(over('The diagnosis is bronchitis')).toBe('OVERREACH');
    expect(over('definitively viral')).toBe('OVERREACH');
    expect(over('Consider viral infection given the cough')).toBeNull();
  });

  it('rejects out-of-range ESI, unknown keys, bad JSON, and oversized output', () => {
    expect(reason(JSON.stringify(triageOut(7, 'cough for 2 days')))).toBe('SCHEMA');
    expect(reason(JSON.stringify({ ...ok, treatment: 'give aspirin' }))).toBe('SCHEMA');
    expect(reason('nope')).toBe('INVALID_JSON');
    expect(reason('x'.repeat(200_000))).toBe('INVALID_JSON');
  });
});
