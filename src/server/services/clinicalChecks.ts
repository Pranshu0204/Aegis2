import type { IntakeRecord } from '../types/intake.js';

export type Assertion = 'present' | 'absent' | 'uncertain';
export type Experiencer = 'patient' | 'other';
export type VitalName = keyof IntakeRecord['vitals'];
export type VitalValue = { value: number; unit: string; source_quote: string };

const NEGATION = /\b(no|not|denies|denied|denying|without|negative for|neg for|none|never|absent|ruled out)\b/;
const FAMILY =
  /\b(family history|family hx|fhx|fh|mother|father|mom|dad|sister|brother|sibling|grandmother|grandfather|grandparents?|parents?|aunt|uncle|son|daughter)\b/;
// Where a negation/family scope stops: sentence breaks and contrast or "reports" phrases.
const SCOPE_BREAK =
  /[.;\n]|\b(but|however|although|except|reports?|states?|endorses|complains? of|c\/o|admits|positive for|presents? with)\b/g;

function scopes(text: string, quote: string) {
  const t = text.toLowerCase();
  const q = quote.toLowerCase();
  const found: { negated: boolean; family: boolean }[] = [];
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + 1)) {
    let start = 0;
    for (const m of t.slice(0, i).matchAll(SCOPE_BREAK)) start = m.index + m[0].length;
    const clause = t.slice(start, i + q.length);
    found.push({ negated: NEGATION.test(clause), family: FAMILY.test(clause) });
  }
  return found;
}

// Server-side cross-check of the model's assertion/experiencer labels against the source text.
// Fails safe: a finding is only accepted as present/patient if some occurrence supports it.
export function assertionMatches(text: string, quote: string, assertion: Assertion, experiencer: Experiencer): boolean {
  const occ = scopes(text, quote);
  if (occ.length === 0) return true; // quote grounding is enforced separately
  if (assertion === 'present' && !occ.some((o) => !o.negated)) return false;
  if (assertion === 'absent' && !occ.some((o) => o.negated)) return false;
  if (experiencer === 'patient' && !occ.some((o) => !o.family)) return false;
  return true;
}

const VITAL_RULES: Record<VitalName, { units: string[]; range: (unit: string) => [number, number] }> = {
  hr: { units: ['bpm', '/min'], range: () => [20, 300] },
  sbp: { units: ['mmhg'], range: () => [40, 300] },
  dbp: { units: ['mmhg'], range: () => [20, 200] },
  rr: { units: ['/min', 'breaths/min', 'bpm'], range: () => [4, 80] },
  spo2: { units: ['%'], range: () => [50, 100] },
  temp: { units: ['c', 'f', '°c', '°f'], range: (u) => (u.endsWith('f') ? [77, 113] : [25, 45]) },
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// The model must copy numbers and units as written. It may never convert or rescale them.
export function checkVital(name: VitalName, v: VitalValue): 'ok' | 'NOT_IN_QUOTE' | 'INVALID' {
  const num = new RegExp(`(?<![\\d.])${escapeRe(String(v.value))}(?![\\d])`);
  if (!num.test(v.source_quote)) return 'NOT_IN_QUOTE';
  const rule = VITAL_RULES[name];
  const unit = v.unit.trim().toLowerCase();
  if (!rule.units.includes(unit)) return 'INVALID';
  const [lo, hi] = rule.range(unit);
  if (v.value < lo || v.value > hi) return 'INVALID';
  if (name === 'temp') {
    const letter = unit.replace('°', '');
    if (!new RegExp(`(?:\\d|\\s|°)${letter}\\b`, 'i').test(v.source_quote)) return 'INVALID';
  }
  return 'ok';
}

export type Omission = 'allergies' | 'medications' | 'vitals';

// Extraction proves what was found is real, not that nothing was missed: flag likely gaps for the clinician.
export function detectOmissions(
  input: string,
  r: Pick<IntakeRecord, 'allergies' | 'medications' | 'missing_information' | 'vitals'>,
): Omission[] {
  const flagged = (f: string) => r.missing_information.some((m) => m === f || m.startsWith(f));
  const out: Omission[] = [];
  if (/\ballerg/i.test(input) && r.allergies.length === 0 && !flagged('allergies')) out.push('allergies');
  if (/\b\d+(\.\d+)?\s?(mg|mcg|g|ml|units?)\b/i.test(input) && r.medications.length === 0 && !flagged('medications')) {
    out.push('medications');
  }
  const vitalMention = /\b(bp|blood pressure|heart rate|hr|pulse|spo2|o2 sat(?:uration)?|resp(?:iratory)? rate|rr|temp(?:erature)?)\b/i;
  if (vitalMention.test(input) && Object.values(r.vitals).every((v) => v === null) && !flagged('vital')) out.push('vitals');
  return out;
}
