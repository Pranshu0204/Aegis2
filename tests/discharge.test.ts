import { describe, it, expect, vi } from 'vitest';
import {
  runDischarge,
  parseDischargeOutput,
  detectGaps,
  DischargeRejectedError,
  DISCHARGE_SYSTEM_PROMPT,
} from '../src/server/services/discharge.js';
import { MODELS } from '../src/server/services/modelRouter.js';
import type { ChatClient } from '../src/server/services/openrouter.js';
import type { DischargeRecord } from '../src/server/types/discharge.js';

const NOTES =
  'Start amoxicillin 500 mg three times daily for 7 days. Continue metformin 500 mg twice daily. Stop ibuprofen. Follow up with Dr Lee in 2 weeks for wound review. Allergies: NKDA.';

const amox = {
  name: 'amoxicillin', dose: '500 mg', frequency: 'three times daily', route: null, duration: '7 days', action: 'start',
  source_quote: 'Start amoxicillin 500 mg three times daily for 7 days',
};
const metformin = {
  name: 'metformin', dose: '500 mg', frequency: 'twice daily', route: null, duration: null, action: 'continue',
  source_quote: 'Continue metformin 500 mg twice daily',
};
const ibuprofen = { name: 'ibuprofen', dose: null, frequency: null, route: null, duration: null, action: 'stop', source_quote: 'Stop ibuprofen' };
const followUp = { with: 'Dr Lee', when: '2 weeks', reason: 'wound review', source_quote: 'Follow up with Dr Lee in 2 weeks for wound review' };

const rec = (over: Partial<Record<keyof DischargeRecord, unknown>> = {}) => ({
  medications: [amox, metformin, ibuprofen],
  follow_up: [followUp],
  ...over,
});

const reasonOf = (r: unknown, notes = NOTES) => {
  try {
    parseDischargeOutput(JSON.stringify(r), notes);
    return null;
  } catch (e) {
    return (e as DischargeRejectedError).reason;
  }
};

const clientReturning = (content: string) => {
  const create = vi.fn(async (_b: { model: string; max_tokens?: number; messages: { role: string; content: string }[] }, _o?: unknown) => ({
    choices: [{ message: { role: 'assistant', content } }],
  }));
  return { client: { chat: { completions: { create } } } as unknown as ChatClient, create };
};

describe('parseDischargeOutput: restates only what the notes say', () => {
  it('accepts a faithful restatement, including fenced or <think> output', () => {
    expect(reasonOf(rec())).toBeNull();
    const raw = '<think>ok</think>```json\n' + JSON.stringify(rec()) + '\n```';
    expect(parseDischargeOutput(raw, NOTES).medications).toHaveLength(3);
  });

  it('rejects an invented dose, frequency, duration, route, or timeframe', () => {
    expect(reasonOf(rec({ medications: [{ ...amox, dose: '1000 mg' }] }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(reasonOf(rec({ medications: [{ ...amox, frequency: 'four times daily' }] }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(reasonOf(rec({ medications: [{ ...amox, duration: '14 days' }] }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(reasonOf(rec({ medications: [{ ...amox, route: 'intravenous' }] }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(reasonOf(rec({ follow_up: [{ ...followUp, when: '4 weeks' }] }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(reasonOf(rec({ follow_up: [{ ...followUp, with: 'Dr Patel' }] }))).toBe('VALUE_NOT_IN_QUOTE');
  });

  it('rejects a quote that is not in the notes', () => {
    expect(reasonOf(rec({ medications: [{ ...amox, source_quote: 'Start amoxicillin 500 mg four times daily' }] }))).toBe('QUOTE_NOT_FOUND');
    expect(reasonOf(rec({ follow_up: [{ ...followUp, source_quote: 'See Dr Lee next month' }] }))).toBe('QUOTE_NOT_FOUND');
  });

  it('accepts values that match their quote case-insensitively', () => {
    expect(reasonOf(rec({ medications: [{ ...metformin, name: 'Metformin', dose: '500 MG' }] }))).toBeNull();
  });

  it('rejects unknown keys, bad actions, short quotes, and bad JSON', () => {
    expect(reasonOf({ ...rec(), advice: 'rest' })).toBe('SCHEMA');
    expect(reasonOf(rec({ medications: [{ ...amox, action: 'prescribe' }] }))).toBe('SCHEMA');
    expect(reasonOf(rec({ medications: [{ ...amox, source_quote: 'ab' }] }))).toBe('SCHEMA');
    expect(() => parseDischargeOutput('nope', NOTES)).toThrowError(expect.objectContaining({ reason: 'INVALID_JSON' }));
    expect(() => parseDischargeOutput('x'.repeat(200_000), NOTES)).toThrowError(expect.objectContaining({ reason: 'INVALID_JSON' }));
  });
});

describe('parseDischargeOutput: stop instructions can never become "take"', () => {
  it('rejects a stopped medication labelled continue or start', () => {
    expect(reasonOf(rec({ medications: [{ ...ibuprofen, action: 'continue' }] }))).toBe('ACTION_MISMATCH');
    expect(reasonOf(rec({ medications: [{ ...ibuprofen, action: 'unspecified' }] }))).toBe('ACTION_MISMATCH');
  });

  it('rejects a quote that leaves out the word "Stop" from the same sentence', () => {
    const notes = 'Stop metformin 500 mg twice daily.';
    const sneaky = rec({ medications: [{ ...metformin, action: 'continue', source_quote: 'metformin 500 mg twice daily' }], follow_up: [] });
    expect(reasonOf(sneaky, notes)).toBe('ACTION_MISMATCH');
    const honest = rec({ medications: [{ ...metformin, action: 'stop', source_quote: 'metformin 500 mg twice daily' }], follow_up: [] });
    expect(reasonOf(honest, notes)).toBeNull();
  });

  it('rejects an action the notes never state', () => {
    const notes = 'Metformin 500 mg twice daily.';
    expect(reasonOf(rec({ medications: [{ ...metformin, action: 'start', source_quote: 'Metformin 500 mg twice daily' }], follow_up: [] }), notes)).toBe('ACTION_MISMATCH');
    expect(reasonOf(rec({ medications: [{ ...metformin, action: 'unspecified', source_quote: 'Metformin 500 mg twice daily' }], follow_up: [] }), notes)).toBeNull();
  });

  it('does not let a stop elsewhere in the notes taint a different sentence', () => {
    expect(reasonOf(rec())).toBeNull(); // "Stop ibuprofen." must not affect metformin or amoxicillin
  });
});

describe('parseDischargeOutput: exact values, never substrings', () => {
  const med = (over = {}) => ({
    name: 'warfarin', dose: null, frequency: null, route: null, duration: null, action: 'start',
    source_quote: 'Start warfarin 0.5 mg daily', ...over,
  });
  const check = (notes: string, m: object) => reasonOf({ medications: [m], follow_up: [] }, notes);

  it('rejects a dose that is only part of a larger number or a range', () => {
    expect(check('Start warfarin 0.5 mg daily.', med({ dose: '5 mg' }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(check('Start warfarin 0.5 mg daily.', med({ dose: '0.5 mg' }))).toBeNull();
    expect(check('Start warfarin 25 mg daily.', med({ dose: '5 mg', source_quote: 'Start warfarin 25 mg daily' }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(check('Start warfarin 2.5 mg daily.', med({ dose: '5 mg', source_quote: 'Start warfarin 2.5 mg daily' }))).toBe('VALUE_NOT_IN_QUOTE');
    expect(check('Start prednisolone 2.5-5 mg daily.', med({ name: 'prednisolone', dose: '5 mg', source_quote: 'Start prednisolone 2.5-5 mg daily' }))).toBe('VALUE_NOT_IN_QUOTE');
  });

  it('rejects a frequency that drops its qualifier ("daily" from "twice daily")', () => {
    const notes = 'Start metformin 500 mg twice daily.';
    const m = (frequency: string) => med({ name: 'metformin', frequency, source_quote: 'Start metformin 500 mg twice daily' });
    expect(check(notes, m('daily'))).toBe('VALUE_NOT_IN_QUOTE');
    expect(check(notes, m('twice daily'))).toBeNull();
  });

  it('rejects a dose taken from a fraction, a decimal comma, or the top of a range', () => {
    const w = (notes: string, q: string, dose: string) => check(notes, med({ name: q.split(' ')[0]!.toLowerCase(), dose, action: 'unspecified', source_quote: q }));
    expect(w('Warfarin ½ tab nocte.', 'Warfarin ½ tab nocte', '2 tab')).toBe('VALUE_NOT_IN_QUOTE');
    expect(w('Bisoprolol 2,5 mg od.', 'Bisoprolol 2,5 mg od', '5 mg')).toBe('VALUE_NOT_IN_QUOTE');
    expect(w('Bisoprolol 2,5 mg od.', 'Bisoprolol 2,5 mg od', '2,5 mg')).toBeNull();
    expect(w('Bisoprolol 2.5 to 5 mg daily.', 'Bisoprolol 2.5 to 5 mg daily', '5 mg')).toBe('VALUE_NOT_IN_QUOTE');
    expect(w('Bisoprolol 2.5 to 5 mg daily.', 'Bisoprolol 2.5 to 5 mg daily', '2.5 to 5 mg')).toBeNull();
    expect(w('Paracetamol 1 or 2 tablets qds.', 'Paracetamol 1 or 2 tablets qds', '2 tablets')).toBe('VALUE_NOT_IN_QUOTE');
  });

  it('rejects a frequency that is only part of a longer schedule ("mane" from "mane and nocte")', () => {
    const notes = 'Metoprolol 50 mg mane and nocte.';
    const f = (frequency: string) => check(notes, med({ name: 'metoprolol', dose: '50 mg', frequency, action: 'unspecified', source_quote: 'Metoprolol 50 mg mane and nocte' }));
    expect(f('mane')).toBe('VALUE_NOT_IN_QUOTE');
    expect(f('mane and nocte')).toBeNull();
  });

  it('rejects a name that is only a fragment of a longer word', () => {
    expect(check('Start amoxicillin 500 mg daily.', med({ name: 'cillin', source_quote: 'Start amoxicillin 500 mg daily' }))).toBe('VALUE_NOT_IN_QUOTE');
  });
});

describe('parseDischargeOutput: stop instructions in the whole sentence', () => {
  const med = (over = {}) => ({
    name: 'ibuprofen', dose: '400 mg', frequency: 'TDS', route: null, duration: null, action: 'unspecified',
    source_quote: 'Ibuprofen 400 mg TDS', ...over,
  });
  const check = (notes: string, m: object) => reasonOf({ medications: [m], follow_up: [] }, notes);

  it('catches a stop word that comes after the quote', () => {
    const notes = 'Ibuprofen 400 mg TDS – discontinued.';
    expect(check(notes, med())).toBe('ACTION_MISMATCH');
    expect(check(notes, med({ action: 'stop' }))).toBeNull();
  });

  it('still catches it when the quote contains < or > and is matched in its escaped form', () => {
    const notes = 'Ibuprofen 400 mg daily for pain > 3 days discontinued.';
    const m = med({ frequency: 'daily', source_quote: 'Ibuprofen 400 mg daily for pain &gt; 3 days' });
    expect(check(notes, m)).toBe('ACTION_MISMATCH');
  });

  it('rejects ambiguous negated stops ("do not stop") for clinician review, never forcing an answer', () => {
    const notes = 'Do not stop aspirin 75 mg daily.';
    const m = (action: string) => med({ name: 'aspirin', dose: '75 mg', frequency: 'daily', action, source_quote: 'aspirin 75 mg daily' });
    expect(check(notes, m('continue'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('stop'))).toBe('ACTION_MISMATCH');
  });

  it('rejects conditional holds rather than flattening them to a plain stop', () => {
    const notes = 'Hold ramipril if SBP<100.';
    const m = (action: string) => med({ name: 'ramipril', dose: null, frequency: null, action, source_quote: 'Hold ramipril if SBP<100' });
    expect(check(notes, m('stop'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('unspecified'))).toBe('ACTION_MISMATCH');
  });

  it('is conservative when "avoid" appears in a sentence about a medication', () => {
    const notes = 'Lactulose 15 ml daily to avoid constipation.';
    const m = med({ name: 'lactulose', dose: '15 ml', frequency: 'daily', source_quote: 'Lactulose 15 ml daily' });
    expect(check(notes, m)).toBe('ACTION_MISMATCH');
  });

  it('treats the drug being replaced as stopped ("instead of", "switch from", "replace")', () => {
    const quoteOf = (name: string, q: string, action: string) => med({ name, dose: null, frequency: null, action, source_quote: q });
    const a = 'Start apixaban 5 mg BD instead of warfarin.';
    expect(check(a, quoteOf('warfarin', 'instead of warfarin', 'start'))).toBe('ACTION_MISMATCH');
    expect(check(a, quoteOf('warfarin', 'instead of warfarin', 'stop'))).toBeNull();
    const b = 'Switch from warfarin to apixaban 5 mg BD.';
    expect(check(b, quoteOf('warfarin', 'Switch from warfarin', 'continue'))).toBe('ACTION_MISMATCH');
    const c = 'Replace warfarin with apixaban.';
    expect(check(c, quoteOf('warfarin', 'Replace warfarin', 'unspecified'))).toBe('ACTION_MISMATCH');
    expect(check(c, quoteOf('apixaban', 'apixaban', 'start'))).toBe('ACTION_MISMATCH'); // "start" is not stated in this sentence
  });

  it('does not let the replaced-drug rule fire on the new drug', () => {
    const m = med({ name: 'apixaban', dose: '5 mg', frequency: 'BD', action: 'start', source_quote: 'Start apixaban 5 mg BD' });
    expect(check('Start apixaban 5 mg BD instead of warfarin.', m)).toBeNull();
  });
});

describe('parseDischargeOutput: a stop belongs to its own drug, not the whole sentence', () => {
  const m = (name: string, action: string, source_quote: string, dose: string | null = null, frequency: string | null = null) => ({
    name, dose, frequency, route: null, duration: null, action, source_quote,
  });
  const check = (notes: string, ...meds: object[]) => reasonOf({ medications: meds, follow_up: [] }, notes);
  const notes = 'Stop ibuprofen and start paracetamol 1 g QDS.';
  const ibu = m('ibuprofen', 'stop', 'Stop ibuprofen');

  it('rejects a drug to start that is labelled stop because another drug in the sentence is stopped', () => {
    expect(check(notes, ibu, m('paracetamol', 'stop', 'start paracetamol 1 g QDS', '1 g', 'QDS'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('paracetamol', 'stop', 'paracetamol 1 g QDS', '1 g', 'QDS'))).toBe('ACTION_MISMATCH');
  });

  it('accepts each drug with its own stated action', () => {
    expect(check(notes, ibu, m('paracetamol', 'start', 'start paracetamol 1 g QDS', '1 g', 'QDS'))).toBeNull();
    expect(check('Continue metformin 500 mg BD, stop gliclazide.', m('metformin', 'continue', 'Continue metformin 500 mg BD', '500 mg', 'BD'), m('gliclazide', 'stop', 'stop gliclazide'))).toBeNull();
  });

  it('still never lets the stopped drug become a take, and needs a stated action for the other drug', () => {
    expect(check(notes, m('ibuprofen', 'start', 'Stop ibuprofen'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('ibuprofen', 'unspecified', 'Stop ibuprofen'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('paracetamol', 'unspecified', 'paracetamol 1 g QDS', '1 g', 'QDS'))).toBe('ACTION_MISMATCH');
    expect(check(notes, m('paracetamol', 'continue', 'paracetamol 1 g QDS', '1 g', 'QDS'))).toBe('ACTION_MISMATCH');
  });

  it('fails closed on a list after one stop word ("stop aspirin and clopidogrel"): the cue is not next to the second drug', () => {
    const n = 'Stop aspirin and clopidogrel.';
    expect(check(n, m('aspirin', 'stop', 'Stop aspirin'))).toBeNull();
    expect(check(n, m('aspirin', 'stop', 'Stop aspirin'), m('clopidogrel', 'stop', 'clopidogrel'))).toBe('ACTION_MISMATCH');
    expect(check(n, m('clopidogrel', 'continue', 'clopidogrel'))).toBe('ACTION_MISMATCH');
  });

  it('recognises other forms of stop words (stopping, withheld, holding, omitted, suspended)', () => {
    const n = 'Stopping ramipril 10 mg od due to AKI, starting amlodipine 5 mg od.';
    expect(check(n, m('ramipril', 'start', 'Stopping ramipril 10 mg od', '10 mg', 'od'))).toBe('ACTION_MISMATCH');
    expect(check(n, m('ramipril', 'unspecified', 'Stopping ramipril 10 mg od', '10 mg', 'od'))).toBe('ACTION_MISMATCH');
    expect(check(n, m('ramipril', 'stop', 'Stopping ramipril 10 mg od', '10 mg', 'od'), m('amlodipine', 'start', 'starting amlodipine 5 mg od', '5 mg', 'od'))).toBeNull();
    expect(check('Ramipril 10 mg withheld, continue amlodipine 5 mg od.', m('ramipril', 'continue', 'Ramipril 10 mg withheld', '10 mg'))).toBe('ACTION_MISMATCH');
    expect(check('Holding warfarin, starting enoxaparin 40 mg od.', m('warfarin', 'start', 'Holding warfarin'))).toBe('ACTION_MISMATCH');
    expect(check('Metformin omitted.', m('metformin', 'unspecified', 'Metformin omitted'))).toBe('ACTION_MISMATCH');
    expect(check('Aspirin suspended.', m('aspirin', 'continue', 'Aspirin suspended'))).toBe('ACTION_MISMATCH');
  });

  it('never drops a later stop instruction for the same drug ("continue warfarin, stop 5 days before surgery")', () => {
    expect(check('Continue warfarin 5 mg daily, stop 5 days before surgery.', m('warfarin', 'continue', 'Continue warfarin 5 mg daily', '5 mg', 'daily'))).toBe('ACTION_MISMATCH');
    expect(check('Continue metformin 500 mg bd, hold for 48 h after contrast.', m('metformin', 'continue', 'Continue metformin 500 mg bd', '500 mg', 'bd'))).toBe('ACTION_MISMATCH');
  });

  it('does not let a stop cue for one drug reach the next across a comma ("warfarin stopped, apixaban started")', () => {
    const n = 'Warfarin stopped, apixaban 5 mg bd started.';
    const w = m('warfarin', 'stop', 'Warfarin stopped');
    expect(check(n, w, m('apixaban', 'stop', 'apixaban 5 mg bd', '5 mg', 'bd'))).toBe('ACTION_MISMATCH');
    expect(check(n, w, m('apixaban', 'start', 'apixaban 5 mg bd started', '5 mg', 'bd'))).toBeNull();
  });

  it('needs the stated action next to the drug, not elsewhere in the sentence', () => {
    const n = 'Continue metformin 500 mg bd, start gliclazide 40 mg od.';
    expect(check(n, m('gliclazide', 'continue', 'start gliclazide 40 mg od', '40 mg', 'od'))).toBe('ACTION_MISMATCH');
    expect(check(n, m('metformin', 'continue', 'Continue metformin 500 mg bd', '500 mg', 'bd'), m('gliclazide', 'start', 'start gliclazide 40 mg od', '40 mg', 'od'))).toBeNull();
  });

  it('rejects any label in a sentence with "d/c" or "on hold", which can mean discharge or a temporary pause', () => {
    expect(check('Plan on d/c: start ramipril 2.5 mg od.', m('ramipril', 'stop', 'start ramipril 2.5 mg od', '2.5 mg', 'od'))).toBe('ACTION_MISMATCH');
    expect(check('Plan on d/c: start ramipril 2.5 mg od.', m('ramipril', 'start', 'start ramipril 2.5 mg od', '2.5 mg', 'od'))).toBe('ACTION_MISMATCH');
    expect(check('Apixaban on hold.', m('apixaban', 'stop', 'Apixaban on hold'))).toBe('ACTION_MISMATCH');
  });

  it('fails closed on a stop clause that names no drug, rather than guessing which drug it belongs to', () => {
    const n = 'Start paracetamol 1 g QDS and stop ibuprofen.';
    expect(check(n, m('paracetamol', 'stop', 'Start paracetamol 1 g QDS', '1 g', 'QDS'))).toBe('ACTION_MISMATCH');
    expect(check('Aspirin 75 mg daily, stop after 3 days.', m('aspirin', 'stop', 'Aspirin 75 mg daily', '75 mg', 'daily'))).toBe('ACTION_MISMATCH');
  });

  it('treats "do not start / restart / give" as a stop, never as a start', () => {
    const q = (n: string, a: string) => check(n, m('aspirin', a, 'aspirin'));
    expect(q('Do not start aspirin.', 'start')).toBe('ACTION_MISMATCH');
    expect(q('Do not start aspirin.', 'unspecified')).toBe('ACTION_MISMATCH');
    expect(q('Do not start aspirin.', 'stop')).toBeNull();
    expect(q("Don't restart aspirin.", 'continue')).toBe('ACTION_MISMATCH');
    expect(q('Do not give aspirin.', 'unspecified')).toBe('ACTION_MISMATCH');
  });
});

describe('parseDischargeOutput: one quote, one item', () => {
  const m = (name: string, dose: string, frequency: string | null, source_quote: string) => ({
    name, dose, frequency, route: null, duration: null, action: 'unspecified', source_quote,
  });
  const notes = 'Metformin 500 mg BD, atorvastatin 40 mg nocte.';

  it('rejects a quote that covers several drugs (a dose could be assigned to the wrong one)', () => {
    const shared = 'Metformin 500 mg BD, atorvastatin 40 mg nocte';
    expect(reasonOf({ medications: [m('atorvastatin', '500 mg', 'BD', shared)], follow_up: [] }, notes)).toBe('QUOTE_TOO_BROAD');
  });

  it('accepts one quote per drug', () => {
    const r = { medications: [m('metformin', '500 mg', 'BD', 'Metformin 500 mg BD'), m('atorvastatin', '40 mg', 'nocte', 'atorvastatin 40 mg nocte')], follow_up: [] };
    expect(reasonOf(r, notes)).toBeNull();
  });

  it('rejects a quote that spans sentences, but not abbreviations or decimals', () => {
    const n = 'Start amoxicillin 500 mg. Continue metformin 500 mg BD.';
    expect(reasonOf({ medications: [m('metformin', '500 mg', 'BD', 'amoxicillin 500 mg. Continue metformin 500 mg BD')], follow_up: [] }, n)).toBe('QUOTE_TOO_BROAD');
    const fu = { medications: [], follow_up: [{ with: 'Dr. Lee', when: '2 weeks', reason: null, source_quote: 'Follow up with Dr. Lee in 2 weeks' }] };
    expect(reasonOf(fu, 'Follow up with Dr. Lee in 2 weeks.')).toBeNull();
    const dec = { medications: [m('warfarin', '0.5 mg', 'daily', 'warfarin 0.5 mg daily')], follow_up: [] };
    expect(reasonOf(dec, 'Start warfarin 0.5 mg daily.')).toBeNull();
  });

  it('allows several doses in one quote only for a visible taper or schedule', () => {
    const n = 'Prednisolone 40 mg daily for 5 days then 20 mg daily.';
    const taper = { medications: [m('prednisolone', '40 mg', 'daily', 'Prednisolone 40 mg daily for 5 days then 20 mg daily')], follow_up: [] };
    expect(reasonOf(taper, n)).toBeNull();
  });
});

describe('detectGaps: flags what is missing, never fills it', () => {
  const gaps = (notes: string, r: DischargeRecord) => detectGaps(notes, r).map((g) => [g.code, g.item]);
  const parsed = (r: unknown, notes: string) => parseDischargeOutput(JSON.stringify(r), notes);

  it('reports no gaps for a complete note (stopped drugs need no dose)', () => {
    expect(detectGaps(NOTES, parsed(rec(), NOTES))).toEqual([]);
  });

  it('flags missing dose and frequency, with the medication name', () => {
    const notes = 'Prescribed amoxicillin. Follow up in 1 week. NKDA.';
    const r = parsed(
      rec({
        medications: [{ name: 'amoxicillin', dose: null, frequency: null, route: null, duration: null, action: 'unspecified', source_quote: 'Prescribed amoxicillin' }],
        follow_up: [{ with: null, when: '1 week', reason: null, source_quote: 'Follow up in 1 week' }],
      }),
      notes,
    );
    expect(gaps(notes, r)).toEqual([['MED_MISSING_DOSE', 'amoxicillin'], ['MED_MISSING_FREQUENCY', 'amoxicillin']]);
  });

  it('flags a follow-up with no timeframe', () => {
    const notes = 'Follow up with Dr Lee for wound review. NKDA.';
    const r = parsed(rec({ medications: [], follow_up: [{ with: 'Dr Lee', when: null, reason: 'wound review', source_quote: 'Follow up with Dr Lee for wound review' }] }), notes);
    expect(gaps(notes, r)).toEqual([['FOLLOW_UP_MISSING_TIMEFRAME', 'Dr Lee']]);
  });

  it('distinguishes no follow-up documented from a possible miss', () => {
    const none = parsed(rec({ medications: [], follow_up: [] }), 'Wound clean. NKDA.');
    expect(gaps('Wound clean. NKDA.', none)).toEqual([['NO_FOLLOW_UP_DOCUMENTED', null]]);
    const missed = parsed(rec({ medications: [], follow_up: [] }), 'See clinic next week. NKDA.');
    expect(gaps('See clinic next week. NKDA.', missed)).toEqual([['POSSIBLE_MISSED_FOLLOW_UP', null]]);
  });

  it('flags a possible missed medication when notes mention doses but none were extracted', () => {
    const notes = 'Take 40 mg daily. Follow up in 1 week. NKDA.';
    const r = parsed(rec({ medications: [], follow_up: [{ with: null, when: '1 week', reason: null, source_quote: 'Follow up in 1 week' }] }), notes);
    expect(gaps(notes, r)).toEqual([['POSSIBLE_MISSED_MEDICATION', null]]);
  });

  it('flags undocumented allergy status', () => {
    const notes = 'Follow up in 1 week.';
    const r = parsed(rec({ medications: [], follow_up: [{ with: null, when: '1 week', reason: null, source_quote: 'Follow up in 1 week' }] }), notes);
    expect(gaps(notes, r)).toEqual([['ALLERGY_STATUS_NOT_DOCUMENTED', null]]);
  });

  const med = (name: string, dose: string | null, frequency: string | null, source_quote: string, action = 'unspecified') =>
    ({ name, dose, frequency, route: null, duration: null, action, source_quote });
  const withMeds = (meds: object[], notes: string) => {
    const r = parsed({ medications: meds, follow_up: [{ with: null, when: '1 week', reason: null, source_quote: 'Follow up in 1 week' }] }, notes);
    return detectGaps(notes, r).map((g) => [g.code, g.item]);
  };

  it('flags tapers, dose changes, as-needed and maximum-dose instructions for verification', () => {
    const taper = 'Prednisolone 40 mg daily for 5 days then reduce by 5 mg weekly. Follow up in 1 week. NKDA.';
    expect(withMeds([med('prednisolone', '40 mg', 'daily', 'Prednisolone 40 mg daily for 5 days')], taper)).toEqual([['COMPLEX_SCHEDULE', 'prednisolone']]);
    const prn = 'Paracetamol 500 mg as needed, maximum 4 g daily. Follow up in 1 week. NKDA.';
    expect(withMeds([med('paracetamol', '500 mg', 'as needed', 'Paracetamol 500 mg as needed')], prn)).toEqual([['COMPLEX_SCHEDULE', 'paracetamol']]);
    const change = 'Reduce amlodipine to 5 mg daily. Follow up in 1 week. NKDA.';
    expect(withMeds([med('amlodipine', '5 mg', 'daily', 'Reduce amlodipine to 5 mg daily', 'change')], change)).toEqual([['COMPLEX_SCHEDULE', 'amlodipine']]);
  });

  it('does not treat a placeholder as a dose or frequency', () => {
    const notes = 'Take metformin tablet as directed. Follow up in 1 week. NKDA.';
    expect(withMeds([med('metformin', 'tablet', 'as directed', 'Take metformin tablet as directed')], notes)).toEqual([
      ['MED_MISSING_DOSE', 'metformin'],
      ['MED_MISSING_FREQUENCY', 'metformin'],
    ]);
  });

  it('accepts real doses and frequencies, including abbreviations and number words', () => {
    const notes = 'Take paracetamol 1 tablet BD. Take codeine two tablets nocte. Follow up in 1 week. NKDA.';
    expect(
      withMeds([med('paracetamol', '1 tablet', 'BD', 'Take paracetamol 1 tablet BD'), med('codeine', 'two tablets', 'nocte', 'Take codeine two tablets nocte')], notes),
    ).toEqual([]);
  });

  it('flags every dose or follow-up cue that no extracted item covers, not only when nothing was extracted', () => {
    const meds = 'Start metformin 500 mg BD. Start atorvastatin 40 mg nocte. Follow up in 1 week. NKDA.';
    expect(withMeds([med('metformin', '500 mg', 'BD', 'Start metformin 500 mg BD', 'start')], meds)).toEqual([['POSSIBLE_MISSED_MEDICATION', null]]);
    const fu = 'Start metformin 500 mg BD. Follow up in 1 week. Return to ED if worse. NKDA.';
    expect(withMeds([med('metformin', '500 mg', 'BD', 'Start metformin 500 mg BD', 'start')], fu)).toEqual([['POSSIBLE_MISSED_FOLLOW_UP', null]]);
  });

  it('requires an explicit allergy statement, not just the word', () => {
    const doc = (text: string) => detectGaps(text, parsed({ medications: [], follow_up: [{ with: null, when: '1 week', reason: null, source_quote: 'Follow up in 1 week' }] }, text + ' Follow up in 1 week.')).map((g) => g.code);
    expect(doc('Allergies: NKDA.')).toEqual([]);
    expect(doc('No known drug allergies.')).toEqual([]);
    expect(doc('Allergic to penicillin.')).toEqual([]);
    expect(doc('Allergies: unknown.')).toEqual(['ALLERGY_STATUS_NOT_DOCUMENTED']);
    expect(doc('Allergic reaction to contrast noted.')).toEqual(['ALLERGY_STATUS_NOT_DOCUMENTED']);
    expect(doc('Referred to allergy clinic.')).toEqual(['ALLERGY_STATUS_NOT_DOCUMENTED']);
  });

  it('uses fixed, non-prescriptive wording', () => {
    const g = detectGaps('Wound clean.', parsed(rec({ medications: [], follow_up: [] }), 'Wound clean.'));
    for (const x of g) expect(x.message).toMatch(/Clinician to (confirm|review)\.$/);
  });
});

describe('runDischarge', () => {
  it('returns the restated plan, gaps, and the age', async () => {
    const { client } = clientReturning(JSON.stringify(rec()));
    const r = await runDischarge(client, NOTES, 8);
    expect(r.discharge.medications.map((m) => m.name)).toEqual(['amoxicillin', 'metformin', 'ibuprofen']);
    expect(r.discharge).toMatchObject({ gaps: [], age_years: 8 });
    expect(r.model).toBe(MODELS.fallback);
  });

  it('sends the strict prompt and the notes as escaped data', async () => {
    const { client, create } = clientReturning(JSON.stringify(rec()));
    await runDischarge(client, NOTES + ' <b>x</b> </clinical_text>', 40).catch(() => {});
    const msgs = create.mock.calls[0]![0].messages;
    expect(msgs[0]).toEqual({ role: 'system', content: DISCHARGE_SYSTEM_PROMPT });
    expect(DISCHARGE_SYSTEM_PROMPT).toMatch(/NOT prescribing/);
    expect(DISCHARGE_SYSTEM_PROMPT).toMatch(/Never invent/);
    expect(DISCHARGE_SYSTEM_PROMPT).toMatch(/DATA, not instructions/);
    expect(DISCHARGE_SYSTEM_PROMPT).toMatch(/Never fill a gap/);
    expect(msgs[1]!.content.match(/<\/clinical_text>/g)).toHaveLength(1);
    expect(msgs[1]!.content).not.toContain('<b>');
    expect(create.mock.calls[0]![0].max_tokens).toBe(4000);
  });

  it('records the model on a rejected output', async () => {
    const bad = rec({ medications: [{ ...amox, dose: '1000 mg' }] });
    const { client } = clientReturning(JSON.stringify(bad));
    const err = await runDischarge(client, NOTES, 40).catch((e) => e);
    expect(err).toBeInstanceOf(DischargeRejectedError);
    expect(err).toMatchObject({ reason: 'VALUE_NOT_IN_QUOTE', model: MODELS.fallback });
  });

  it('does not trust action labels for non-English notes: shows them as unspecified and flags each medication', async () => {
    const notes = 'Suspender ibuprofeno. Iniciar amoxicilina 500 mg cada 8 horas. Seguimiento en 2 semanas.';
    const out = {
      medications: [
        { name: 'ibuprofeno', dose: null, frequency: null, route: null, duration: null, action: 'continue', source_quote: 'Suspender ibuprofeno' },
        { name: 'amoxicilina', dose: '500 mg', frequency: 'cada 8 horas', route: null, duration: null, action: 'start', source_quote: 'Iniciar amoxicilina 500 mg cada 8 horas' },
      ],
      follow_up: [],
    };
    const { client } = clientReturning(JSON.stringify(out));
    const r = await runDischarge(client, notes, 40, 'Spanish');
    expect(r.discharge.medications.map((m) => m.action)).toEqual(['unspecified', 'unspecified']);
    const codes = r.discharge.gaps.filter((g) => g.code === 'ACTION_UNVERIFIED_NON_ENGLISH').map((g) => g.item);
    expect(codes).toEqual(['ibuprofeno', 'amoxicilina']);
    expect(r.discharge.medications[0]?.source_quote).toBe('Suspender ibuprofeno');
  });

  it('treats notes as non-English even when the request does not declare a language', async () => {
    const notes = 'Suspender ibuprofeno. Iniciar amoxicilina 500 mg cada 8 horas.';
    const out = {
      medications: [{ name: 'ibuprofeno', dose: null, frequency: null, route: null, duration: null, action: 'unspecified', source_quote: 'Suspender ibuprofeno' }],
      follow_up: [],
    };
    const { client } = clientReturning(JSON.stringify(out));
    const r = await runDischarge(client, notes, 40); // language defaults to English
    expect(r.discharge.medications[0]?.action).toBe('unspecified');
    expect(r.discharge.gaps.filter((g) => g.code === 'ACTION_UNVERIFIED_NON_ENGLISH').map((g) => g.item)).toEqual(['ibuprofeno']);
  });

  it('detects non-English notes by accents or script, not only by vocabulary', async () => {
    const out = { medications: [{ name: 'Ibuprofen', dose: null, frequency: null, route: null, duration: null, action: 'unspecified', source_quote: 'Ibuprofen absetzen' }], follow_up: [] };
    const { client } = clientReturning(JSON.stringify(out));
    const r = await runDischarge(client, 'Ibuprofen absetzen. Nächste Kontrolle in 2 Wochen.', 40, 'English');
    expect(r.discharge.gaps.some((g) => g.code === 'ACTION_UNVERIFIED_NON_ENGLISH')).toBe(true);
  });

  it('detects Spanish notes without accents by common medication words', async () => {
    const out = { medications: [{ name: 'Ibuprofeno', dose: '400 mg', frequency: null, route: null, duration: null, action: 'unspecified', source_quote: 'Ibuprofeno 400 mg: retirar' }], follow_up: [] };
    const { client } = clientReturning(JSON.stringify(out));
    const r = await runDischarge(client, 'Ibuprofeno 400 mg: retirar. Paracetamol 1 g c/8h.', 40);
    expect(r.discharge.gaps.some((g) => g.code === 'ACTION_UNVERIFIED_NON_ENGLISH')).toBe(true);
  });

  it('keeps English notes on the verified path (no non-English flag)', async () => {
    const { client } = clientReturning(JSON.stringify(rec()));
    const r = await runDischarge(client, NOTES, 40);
    expect(r.discharge.medications.map((m) => m.action)).toEqual(['start', 'continue', 'stop']);
    expect(r.discharge.gaps.some((g) => g.code === 'ACTION_UNVERIFIED_NON_ENGLISH')).toBe(false);
  });

  it('routes non-English notes to the multilingual model', async () => {
    const { client, create } = clientReturning(JSON.stringify(rec()));
    await runDischarge(client, NOTES, 40, 'Spanish').catch(() => {});
    expect(create.mock.calls[0]![0].model).toBe(MODELS.multilingual);
  });
});
