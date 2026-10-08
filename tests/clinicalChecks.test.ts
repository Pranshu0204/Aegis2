import { describe, it, expect } from 'vitest';
import { assertionMatches, checkVital, detectOmissions } from '../src/server/services/clinicalChecks.js';
import type { IntakeRecord } from '../src/server/types/intake.js';

const check = (text: string, quote: string, assertion: 'present' | 'absent' | 'uncertain', experiencer: 'patient' | 'other' = 'patient') =>
  assertionMatches(text, quote, assertion, experiencer);

describe('assertionMatches (negation)', () => {
  it('flags "denies X" marked present, accepts it marked absent', () => {
    expect(check('Patient denies chest pain.', 'chest pain', 'present')).toBe(false);
    expect(check('Patient denies chest pain.', 'chest pain', 'absent')).toBe(true);
  });

  it('flags absent when the text never negates the finding', () => {
    expect(check('Patient reports chest pain.', 'chest pain', 'absent')).toBe(false);
    expect(check('Patient reports chest pain.', 'chest pain', 'present')).toBe(true);
  });

  it('does not let a negation leak across "but" or a sentence break', () => {
    expect(check('No fever, but cough since Monday.', 'cough', 'present')).toBe(true);
    expect(check('No fever. Cough since Monday.', 'cough', 'present')).toBe(true);
    expect(check('Denies fever, reports cough.', 'cough', 'present')).toBe(true);
  });

  it('treats a list after a negation as negated (fail safe)', () => {
    expect(check('Denies fever, chills, chest pain.', 'chest pain', 'present')).toBe(false);
  });

  it('accepts present if any occurrence is not negated', () => {
    expect(check('No chest pain today. Chest pain started yesterday.', 'chest pain', 'present')).toBe(true);
  });

  it('skips the check for uncertain', () => {
    expect(check('Denies chest pain.', 'chest pain', 'uncertain')).toBe(true);
  });
});

describe('assertionMatches (experiencer)', () => {
  it('rejects a family-history finding attributed to the patient', () => {
    expect(check('Family history of MI in father.', 'MI in father', 'present', 'patient')).toBe(false);
    expect(check('Family history of MI in father.', 'MI in father', 'present', 'other')).toBe(true);
  });

  it('accepts a patient finding in text without family context', () => {
    expect(check('Hx of diabetes.', 'diabetes', 'present', 'patient')).toBe(true);
  });
});

describe('checkVital', () => {
  const v = (name: Parameters<typeof checkVital>[0], value: number, unit: string, source_quote: string) =>
    checkVital(name, { value, unit, source_quote });

  it('accepts a grounded, plausible vital', () => {
    expect(v('hr', 88, 'bpm', 'HR 88 bpm')).toBe('ok');
    expect(v('spo2', 95, '%', 'SpO2 95%')).toBe('ok');
    expect(v('temp', 38.2, 'C', 'temp 38.2 C')).toBe('ok');
  });

  it('rejects a value whose digits are not in the quote (0.95 vs 95%)', () => {
    expect(v('spo2', 0.95, '%', 'SpO2 95%')).toBe('NOT_IN_QUOTE');
  });

  it('rejects a model unit conversion (F in text, value converted to C)', () => {
    expect(v('temp', 38.3, 'C', 'temp 101 F')).toBe('NOT_IN_QUOTE');
  });

  it('rejects a temperature unit the text does not state', () => {
    expect(v('temp', 101, 'F', 'temp 101')).toBe('INVALID');
  });

  it('rejects wrong units and implausible values', () => {
    expect(v('hr', 88, 'mmHg', 'HR 88')).toBe('INVALID');
    expect(v('hr', 900, 'bpm', 'HR 900')).toBe('INVALID');
    expect(v('temp', 60, 'C', 'temp 60 C')).toBe('INVALID');
  });

  it('does not match a value inside a larger number', () => {
    expect(v('hr', 88, 'bpm', 'HR 1088 bpm')).toBe('NOT_IN_QUOTE');
  });
});

describe('detectOmissions', () => {
  const empty = { allergies: [], medications: [], missing_information: [] as IntakeRecord['missing_information'], vitals: { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null } };

  it('warns when the text mentions allergies, doses, or vitals but nothing was extracted', () => {
    expect(detectOmissions('Allergic to penicillin. Takes 40 mg daily. BP 120/80.', empty).sort()).toEqual(['allergies', 'medications', 'vitals']);
  });

  it('stays quiet when the model flagged the field as missing', () => {
    expect(detectOmissions('Allergies unclear.', { ...empty, missing_information: ['allergies'] })).toEqual([]);
  });

  it('stays quiet when nothing relevant is mentioned', () => {
    expect(detectOmissions('Cough for two days.', empty)).toEqual([]);
  });
});
