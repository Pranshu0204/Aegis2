import { describe, it, expect } from 'vitest';
import {
  keywordRedFlags,
  vitalRedFlags,
  modelRedFlags,
  esiFloor,
  withCombinedRules,
  parseVitalsFromText,
  degradedInfo,
  type RedFlag,
} from '../src/server/services/redFlags.js';

const ids = (text: string) => keywordRedFlags(text).map((f) => f.id);

describe('keywordRedFlags', () => {
  it('flags a plain mention, case-insensitively, quoting the original text', () => {
    const [f] = keywordRedFlags('Pt c/o Chest Pain since morning.');
    expect(f).toMatchObject({ id: 'chest_pain', severity: 'critical', source: 'keyword', quote: 'Chest Pain' });
  });

  it('does not flag a directly negated phrase', () => {
    expect(ids('Patient denies chest pain.')).toEqual([]);
    expect(ids('No chest pain or shortness of breath.')).toEqual([]);
    expect(ids('No known history of chest pain.')).toEqual([]);
    expect(ids('Without chest pain.')).toEqual([]);
  });

  it('keeps flagging when an earlier negation is separated by a comma or sentence (fail safe)', () => {
    expect(ids('No fever, chest pain for 2 days.')).toEqual(['chest_pain']);
    expect(ids('Denies cough. Chest pain started today.')).toEqual(['chest_pain']);
  });

  it('flags if any occurrence is not negated', () => {
    expect(ids('No chest pain at rest. Chest pain on exertion.')).toEqual(['chest_pain']);
  });

  it('does not suppress a flag because of family or caregiver context (over-flag is the safe error)', () => {
    expect(ids('Mother says he has chest pain.')).toEqual(['chest_pain']);
  });

  it('covers the main emergency categories', () => {
    expect(ids('difficulty breathing')).toEqual(['resp_distress']);
    expect(ids('passed out at home')).toEqual(['syncope_unresponsive']);
    expect(ids('slurred speech and facial droop')).toEqual(['stroke_signs']);
    expect(ids('had a seizure')).toEqual(['seizure']);
    expect(ids('throat swelling after peanuts')).toEqual(['anaphylaxis']);
    expect(ids('vomiting blood')).toEqual(['severe_bleeding']);
    expect(ids('states he wants to die')).toEqual(['suicidal']);
    expect(ids('lips look blue lips')).toEqual(['cyanosis']);
    expect(ids('new confusion today')).toEqual(['altered_mental_status']);
    expect(ids('severe abdominal pain')).toEqual(['severe_abdominal_pain']);
    expect(ids('head injury yesterday')).toEqual(['head_injury']);
  });

  it('cannot be evaded with Unicode lookalikes, zero-width characters, NBSP, or curly apostrophes', () => {
    expect(ids('chest​ pain')).toEqual(['chest_pain']);
    expect(ids('che​st pain')).toEqual(['chest_pain']);
    expect(ids('ｃｈｅｓｔ ｐａｉｎ')).toEqual(['chest_pain']);
    expect(ids('chest pain')).toEqual(['chest_pain']);
    expect(ids('chest   \n  pain')).toEqual(['chest_pain']);
    expect(ids('she can’t breathe')).toEqual(['resp_distress']);
  });

  it('still applies negation after normalisation', () => {
    expect(ids('denies ｃｈｅｓｔ​ pain')).toEqual([]);
  });

  it('matches plurals, inflections, and common misspellings', () => {
    expect(ids('witnessed seizures')).toEqual(['seizure']);
    expect(ids('had convulsions')).toEqual(['seizure']);
    expect(ids('siezure at school')).toEqual(['seizure']);
    expect(ids('syncopal episode')).toEqual(['syncope_unresponsive']);
    expect(ids('he is fainting')).toEqual(['syncope_unresponsive']);
    expect(ids('two head injuries')).toEqual(['head_injury']);
    expect(ids('acute dyspnea')).toEqual(['resp_distress']);
  });

  it('covers additional high-risk presentations', () => {
    expect(ids('thinks it is a heart attack')).toEqual(['chest_pain']);
    expect(ids('pain radiating to the left arm')).toEqual(['chest_pain']);
    expect(ids('one sided weakness since noon')).toEqual(['stroke_signs']);
    expect(ids('cannot speak properly, aphasia')).toEqual(['stroke_signs']);
    expect(ids('possible sepsis')).toEqual(['sepsis']);
    expect(ids('stiff neck and non-blanching rash')).toEqual(['meningism']);
    expect(ids('known ectopic pregnancy')).toEqual(['obstetric_emergency']);
    expect(ids('vaginal bleeding')).toEqual(['vaginal_bleeding']);
    expect(ids('infant with a bulging fontanelle')).toEqual(['pediatric_danger']);
    expect(ids('took too many pills')).toEqual(['suicidal']);
    expect(ids('blood in stool')).toEqual(['severe_bleeding']);
    expect(ids('pale and diaphoretic')).toEqual(['diaphoresis']);
  });

  it('returns nothing for ordinary text', () => {
    expect(ids('Cough and runny nose for two days.')).toEqual([]);
  });

  it('reports each category once', () => {
    expect(ids('chest pain, then more chest pain, chest pressure')).toEqual(['chest_pain']);
  });
});

describe('vitalRedFlags', () => {
  const none = { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null };
  const v = (name: string, value: number, unit: string) => ({ ...none, [name]: { value, unit, source_quote: `${name} ${value}` } }) as never;

  it('flags critical vitals', () => {
    expect(vitalRedFlags(v('spo2', 88, '%'))[0]).toMatchObject({ id: 'vital_spo2', severity: 'critical', source: 'vital' });
    expect(vitalRedFlags(v('sbp', 85, 'mmHg'))[0]?.severity).toBe('critical');
    expect(vitalRedFlags(v('hr', 150, 'bpm'))[0]?.severity).toBe('critical');
    expect(vitalRedFlags(v('hr', 35, 'bpm'))[0]?.severity).toBe('critical');
    expect(vitalRedFlags(v('rr', 34, '/min'))[0]?.severity).toBe('critical');
  });

  it('flags ESI danger-zone vitals as high severity (floor ESI 3)', () => {
    expect(vitalRedFlags(v('hr', 125, 'bpm'))[0]).toMatchObject({ id: 'vital_hr', severity: 'high' });
    expect(vitalRedFlags(v('hr', 101, 'bpm'))[0]?.severity).toBe('high');
    expect(vitalRedFlags(v('hr', 100, 'bpm'))).toEqual([]);
    expect(vitalRedFlags(v('rr', 24, '/min'))[0]?.severity).toBe('high');
    expect(vitalRedFlags(v('rr', 20, '/min'))).toEqual([]);
    expect(vitalRedFlags(v('sbp', 190, 'mmHg'))[0]?.severity).toBe('high');
    expect(vitalRedFlags(v('sbp', 179, 'mmHg'))).toEqual([]);
  });

  it('flags abnormal temperature in either unit as high', () => {
    expect(vitalRedFlags(v('temp', 104.5, 'F'))[0]).toMatchObject({ id: 'vital_temp', severity: 'high' });
    expect(vitalRedFlags(v('temp', 41, 'C'))[0]?.severity).toBe('high');
    expect(vitalRedFlags(v('temp', 101, 'F'))).toEqual([]);
  });

  it('does not flag normal vitals', () => {
    expect(vitalRedFlags(v('hr', 80, 'bpm'))).toEqual([]);
    expect(vitalRedFlags(v('spo2', 97, '%'))).toEqual([]);
    expect(vitalRedFlags(none)).toEqual([]);
  });
});

describe('modelRedFlags', () => {
  const m = (assertion: string, experiencer: string) =>
    modelRedFlags({ red_flag_mentions: [{ phrase: 'chest pain', source_quote: 'chest pain', assertion, experiencer }] } as never);

  it('counts present and uncertain patient findings as high-severity flags', () => {
    expect(m('present', 'patient')[0]).toMatchObject({ source: 'model', severity: 'high', quote: 'chest pain', label: 'Model-detected flag' });
    expect(m('uncertain', 'patient')).toHaveLength(1);
  });

  it('ignores absent findings and findings about other people', () => {
    expect(m('absent', 'patient')).toEqual([]);
    expect(m('present', 'other')).toEqual([]);
  });
});

describe('ESI 1 criteria', () => {
  it('flags loss of consciousness and unresponsiveness as immediate', () => {
    expect(keywordRedFlags('Patient is unresponsive')[0]).toMatchObject({ id: 'unresponsive', severity: 'immediate' });
    expect(ids('lost consciousness at the shops')).toEqual(['unresponsive']);
    expect(ids('unconscious on arrival')).toEqual(['unresponsive']);
    expect(ids('found down in the kitchen')).toEqual(['unresponsive']);
  });

  it('flags stopped breathing and cardiac arrest as immediate', () => {
    expect(keywordRedFlags('he stopped breathing')[0]).toMatchObject({ id: 'arrest', severity: 'immediate' });
    expect(ids('apneic and pulseless')).toEqual(['arrest']);
    expect(ids('cardiac arrest at home')).toEqual(['arrest']);
  });

  it('keeps transient syncope at critical (ESI 2), not immediate', () => {
    const [f] = keywordRedFlags('passed out and fainted');
    expect(f).toMatchObject({ id: 'syncope_unresponsive', severity: 'critical' });
  });

  it('does not flag negated unresponsiveness', () => {
    expect(ids('not unresponsive, answering questions')).toEqual([]);
    expect(ids('denies loss of consciousness')).toEqual([]);
  });

  it('treats low SpO2 plus decreased responsiveness as immediate', () => {
    const spo2: RedFlag = { id: 'vital_spo2', label: 'Low oxygen saturation', severity: 'critical', source: 'vital', quote: 'SpO2 86%' };
    const drowsy = keywordRedFlags('getting drowsy and hard to wake')[0]!;
    expect(drowsy.id).toBe('altered_mental_status');
    const combined = withCombinedRules([spo2, drowsy]);
    expect(combined.at(-1)).toMatchObject({ id: 'hypoxia_with_decreased_responsiveness', severity: 'immediate', source: 'rule' });
    expect(esiFloor(combined)).toBe(1);
  });

  it('does not escalate on low SpO2 alone or decreased responsiveness alone', () => {
    const spo2: RedFlag = { id: 'vital_spo2', label: 'x', severity: 'critical', source: 'vital', quote: 'SpO2 86%' };
    const drowsy = keywordRedFlags('drowsy')[0]!;
    expect(esiFloor(withCombinedRules([spo2]))).toBe(2);
    expect(esiFloor(withCombinedRules([drowsy]))).toBe(3);
  });
});

describe('pediatric vitals (age_years)', () => {
  const none = { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null };
  const v = (name: string, value: number, unit: string) => ({ ...none, [name]: { value, unit, source_quote: `${name} ${value}` } }) as never;
  const sev = (name: string, value: number, unit: string, age?: number) => vitalRedFlags(v(name, value, unit), age)[0]?.severity ?? null;

  it('uses infant ranges: HR 150 is normal at 6 months but critical for an adult', () => {
    expect(sev('hr', 150, 'bpm', 0.5)).toBeNull();
    expect(sev('hr', 150, 'bpm')).toBe('critical');
    expect(sev('hr', 150, 'bpm', 30)).toBe('critical');
  });

  it('flags infant tachycardia and bradycardia', () => {
    expect(sev('hr', 170, 'bpm', 0.5)).toBe('high');
    expect(sev('hr', 210, 'bpm', 0.5)).toBe('critical');
    expect(sev('hr', 70, 'bpm', 0.5)).toBe('critical');
  });

  it('uses child ranges', () => {
    expect(sev('hr', 130, 'bpm', 8)).toBe('high');
    expect(sev('hr', 110, 'bpm', 8)).toBeNull();
    expect(sev('rr', 65, '/min', 0.5)).toBe('high');
    expect(sev('rr', 45, '/min', 0.5)).toBeNull();
    expect(sev('rr', 28, '/min', 4)).toBeNull();
  });

  it('uses the age-based hypotension limit 70 + 2 x age', () => {
    expect(sev('sbp', 70, 'mmHg', 4)).toBe('critical');
    expect(sev('sbp', 80, 'mmHg', 4)).toBeNull();
    expect(sev('sbp', 65, 'mmHg', 0.5)).toBe('critical');
    expect(sev('sbp', 85, 'mmHg', 11)).toBe('critical');
  });

  it('treats fever under 3 months as critical, but not in older children', () => {
    expect(sev('temp', 38.2, 'C', 0.1)).toBe('critical');
    expect(sev('temp', 100.6, 'F', 0.1)).toBe('critical');
    expect(sev('temp', 38.2, 'C', 5)).toBeNull();
  });

  it('applies adult ranges from age 12 up and when age is unknown', () => {
    expect(sev('hr', 105, 'bpm', 12)).toBe('high');
    expect(sev('hr', 105, 'bpm')).toBe('high');
    expect(sev('hr', 100, 'bpm', 40)).toBeNull();
  });

  it('keeps SpO2 thresholds the same at every age', () => {
    expect(sev('spo2', 88, '%', 0.5)).toBe('critical');
  });
});

describe('parseVitalsFromText (works with no AI)', () => {
  it('extracts vitals with units and quotes', () => {
    const p = parseVitalsFromText('BP 85/50, HR 135, RR 34, SpO2 88%, temp 104.5 F');
    expect(p.sbp).toMatchObject({ value: 85, unit: 'mmHg', source_quote: 'BP 85/50' });
    expect(p.dbp?.value).toBe(50);
    expect(p.hr?.value).toBe(135);
    expect(p.rr?.value).toBe(34);
    expect(p.spo2).toMatchObject({ value: 88, unit: '%' });
    expect(p.temp).toMatchObject({ value: 104.5, unit: 'F' });
  });

  it('accepts alternative labels', () => {
    expect(parseVitalsFromText('pulse: 44').hr?.value).toBe(44);
    expect(parseVitalsFromText('O2 sat 91%').spo2?.value).toBe(91);
    expect(parseVitalsFromText('blood pressure 70/40').sbp?.value).toBe(70);
    expect(parseVitalsFromText('respiratory rate 9').rr?.value).toBe(9);
  });

  it('ignores implausible numbers, ordinary words, and temperatures with no unit', () => {
    const p = parseVitalsFromText('HR 900. She sat down 3 times. Temp 101. Spoke to the pulse team.');
    expect(p).toEqual({ hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null });
  });
});

describe('degradedInfo (AI unavailable)', () => {
  it('includes vital-sign flags parsed from the text and the ESI 1 floor', () => {
    const d = degradedInfo('Pt is drowsy and hard to wake. SpO2 86%.');
    expect(d.red_flags.map((f) => f.id)).toEqual(expect.arrayContaining(['altered_mental_status', 'vital_spo2', 'hypoxia_with_decreased_responsiveness']));
    expect(d.esi_floor).toBe(1);
  });

  it('uses the supplied age for vital ranges', () => {
    expect(degradedInfo('Cough. HR 150 bpm.').esi_floor).toBe(2);
    expect(degradedInfo('Cough. HR 150 bpm.', 0.5).esi_floor).toBeNull();
  });
});

describe('esiFloor', () => {
  const f = (severity: 'immediate' | 'critical' | 'high') => ({ id: 'x', label: 'x', severity, source: 'keyword' as const, quote: 'x' });
  it('caps urgency by the most severe flag', () => {
    expect(esiFloor([f('immediate'), f('critical')])).toBe(1);
    expect(esiFloor([f('critical'), f('high')])).toBe(2);
    expect(esiFloor([f('high')])).toBe(3);
    expect(esiFloor([])).toBeNull();
  });
});
