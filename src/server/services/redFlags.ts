import type { IntakeRecord } from '../types/intake.js';
import { checkVital, type VitalName } from './clinicalChecks.js';
import { norm } from './textUtils.js';

// immediate: ESI 1 (needs immediate life-saving intervention). critical: ESI 2 or more urgent. high: ESI 3 or more urgent.
export type Severity = 'immediate' | 'critical' | 'high';
export interface RedFlag {
  id: string;
  label: string;
  severity: Severity;
  source: 'keyword' | 'vital' | 'model' | 'rule';
  quote: string;
}

// Deterministic screen that runs before any model call. Sensitivity over specificity:
// a false flag costs a clinician a glance; a missed flag can cost a patient.
// The list and thresholds are engineering's first draft and need clinical sign-off before real use.
const KEYWORDS: { id: string; label: string; severity: Severity; re: RegExp }[] = [
  {
    id: 'unresponsive',
    label: 'Unresponsive or loss of consciousness',
    severity: 'immediate',
    re: /\b(?:unresponsive|unconscious|loss of consciousness|lost consciousness|not responding|found down)\b/gi,
  },
  {
    id: 'arrest',
    label: 'Not breathing or cardiac arrest',
    severity: 'immediate',
    re: /\b(?:stopped breathing|not breathing|isn['’]?t breathing|apnea|apneic|respiratory arrest|cardiac arrest|pulseless|no pulse|agonal)\b/gi,
  },
  {
    id: 'chest_pain',
    label: 'Chest pain or possible cardiac event',
    severity: 'critical',
    re: /\bchest (?:pain|pressure|tightness|discomfort|heaviness)\b|\bcrushing chest\b|\bheart attack\b|\bpain (?:radiating|spreading|going) to (?:the |his |her |my )?(?:left )?(?:arm|jaw)\b/gi,
  },
  { id: 'diaphoresis', label: 'Diaphoresis', severity: 'high', re: /\bdiaphore\w+|\bdiaphoretic\b/gi },
  {
    id: 'resp_distress',
    label: 'Breathing difficulty',
    severity: 'critical',
    re: /\b(?:shortness of breath|short of breath|sob|dyspne\w+|difficulty breathing|breathing difficult\w*|trouble breathing|labou?red breathing|can['’]?t breathe|cannot breathe|struggling to breathe|respiratory distress|gasping|grunting|retractions)\b/gi,
  },
  {
    id: 'syncope_unresponsive',
    label: 'Syncope or collapse',
    severity: 'critical',
    re: /\b(?:syncop\w+|faint\w*|passed out|collapsed)\b/gi,
  },
  {
    id: 'stroke_signs',
    label: 'Possible stroke signs',
    severity: 'critical',
    re: /\b(?:facial droop\w*|face droop\w*|drooping face|slurr(?:ed|ing)(?: speech)?|aphasia|can['’]?t speak|cannot speak|unable to speak|trouble speaking|one[- ]sided weakness|arm weakness|sudden (?:weakness|numbness|vision loss|loss of vision|confusion)|worst headache of (?:my|his|her|their) life|thunderclap headache)\b/gi,
  },
  { id: 'seizure', label: 'Seizure', severity: 'critical', re: /\b(?:seizures?|siezures?|seizing|convulsions?|convulsing|status epilepticus)\b/gi },
  {
    id: 'anaphylaxis',
    label: 'Possible anaphylaxis',
    severity: 'critical',
    re: /\b(?:anaphyla\w+|throat (?:swelling|closing)|tongue swelling|lip swelling|swollen (?:tongue|throat|lips)|swelling of (?:the )?(?:throat|tongue|lips|face))\b/gi,
  },
  {
    id: 'severe_bleeding',
    label: 'Severe or concerning bleeding',
    severity: 'critical',
    re: /\b(?:severe bleeding|uncontrolled bleeding|hemorrhag\w+|vomit\w* (?:up )?blood|hematemesis|coughing (?:up )?blood|hemoptysis|melena|black tarry stools?|blood in (?:the )?stools?|rectal bleeding)\b/gi,
  },
  {
    id: 'suicidal',
    label: 'Suicidal ideation, self-harm or overdose',
    severity: 'critical',
    re: /\b(?:suicid\w+|kill (?:myself|himself|herself|themselves)|wants? to die|end (?:my|his|her|their) life|hurt(?:ing)? (?:myself|himself|herself|themselves)|self[- ]harm|overdos\w+|too many (?:pills|tablets))\b/gi,
  },
  { id: 'cyanosis', label: 'Cyanosis', severity: 'critical', re: /\b(?:cyanosis|cyanotic|blue lips)\b/gi },
  { id: 'sepsis', label: 'Possible sepsis', severity: 'critical', re: /\b(?:sepsis|septic)\b/gi },
  {
    id: 'obstetric_emergency',
    label: 'Obstetric emergency',
    severity: 'critical',
    re: /\b(?:eclampsia|pre-?eclampsia|ectopic|(?:decreased|reduced|no) fetal movement)\b/gi,
  },
  {
    id: 'altered_mental_status',
    label: 'Altered mental status or decreased responsiveness',
    severity: 'high',
    re: /\b(?:altered mental status|new confusion|acute confusion|disoriented|lethargic|obtunded|drowsy|somnolent|(?:hard|difficult) to (?:wake|rouse|arouse)|decreased responsiveness|less responsive|barely responsive)\b/gi,
  },
  {
    id: 'meningism',
    label: 'Possible meningitis or severe infection signs',
    severity: 'high',
    re: /\b(?:stiff neck|neck stiffness|nuchal rigidity|petechia\w*|non[- ]?blanching rash|rigors?)\b/gi,
  },
  { id: 'severe_abdominal_pain', label: 'Severe abdominal pain', severity: 'high', re: /\bsevere (?:abdominal|belly|stomach) pain\b/gi },
  { id: 'head_injury', label: 'Head injury', severity: 'high', re: /\bhead (?:injur\w+|trauma)\b/gi },
  { id: 'vaginal_bleeding', label: 'Vaginal bleeding', severity: 'high', re: /\bvaginal bleeding\b/gi },
  {
    id: 'pediatric_danger',
    label: 'Pediatric danger sign',
    severity: 'high',
    re: /\b(?:bulging fontanell?e|inconsolable|floppy|not feeding|poor feeding|refusing to feed)\b/gi,
  },
  { id: 'poisoning', label: 'Possible poisoning', severity: 'high', re: /\b(?:poisoning|pinpoint pupils)\b|\b(?:ingested|swallowed) (?:pills?|bleach|chemicals?)\b/gi },
];

const FILLER = String.raw`(?:\s+(?:any|known|history of|hx of|evidence of|signs? of|episodes? of|complaints? of|c\/o|further|recent))*`;
const NEG = String.raw`\b(?:no|denies|denied|denying|without|negative for|neg for|never)\b`;
// "denies chest pain", "no known history of chest pain", "not ..."
const DIRECT_NEGATION = new RegExp(String.raw`(?:${NEG}|\bnot\b)${FILLER}\s*$`);
// "no fever or chest pain": a negation followed by a short or/nor list. A comma or period ends the scope.
const LIST_NEGATION = new RegExp(String.raw`${NEG}${FILLER}\s+(?:[\w'/-]+\s+){1,4}(?:or|nor)\s+$`);

// Narrow on purpose: negation applies only when it directly precedes the phrase.
const negatedAt = (text: string, index: number) => {
  const prefix = text.slice(Math.max(0, index - 80), index).toLowerCase();
  return DIRECT_NEGATION.test(prefix) || LIST_NEGATION.test(prefix);
};

export function keywordRedFlags(raw: string): RedFlag[] {
  // Scan the same normalised text the model sees, so lookalike or zero-width variants cannot evade the screen.
  const text = norm(raw);
  const out: RedFlag[] = [];
  for (const k of KEYWORDS) {
    for (const m of text.matchAll(k.re)) {
      if (negatedAt(text, m.index)) continue;
      out.push({ id: k.id, label: k.label, severity: k.severity, source: 'keyword', quote: m[0] });
      break;
    }
  }
  return out;
}

type Vitals = IntakeRecord['vitals'];
type VitalEntry = NonNullable<Vitals[VitalName]>;
const NO_VITALS: Vitals = { hr: null, sbp: null, dbp: null, rr: null, spo2: null, temp: null };

// Pediatric limits below age 12 (PALS-style ranges, first draft). "high" above the normal ceiling,
// "critical" well beyond it or below the floor. From age 12 the adult ranges apply.
interface PedsBand {
  hrHigh: number;
  hrCrit: number;
  hrLowCrit: number;
  rrHigh: number;
  rrCrit: number;
  rrLowCrit: number;
}
function pedsBand(age: number): PedsBand | null {
  if (age < 1) return { hrHigh: 160, hrCrit: 200, hrLowCrit: 80, rrHigh: 60, rrCrit: 70, rrLowCrit: 20 };
  if (age < 3) return { hrHigh: 150, hrCrit: 190, hrLowCrit: 70, rrHigh: 40, rrCrit: 60, rrLowCrit: 15 };
  if (age < 6) return { hrHigh: 140, hrCrit: 180, hrLowCrit: 60, rrHigh: 34, rrCrit: 50, rrLowCrit: 12 };
  if (age < 12) return { hrHigh: 120, hrCrit: 160, hrLowCrit: 50, rrHigh: 30, rrCrit: 40, rrLowCrit: 10 };
  return null;
}
// Hypotension: under 70 for infants, 70 + 2 x age to age 10, 90 from then on.
const pedsSbpCrit = (age: number) => (age < 1 ? 70 : Math.min(90, 70 + 2 * age));

export function vitalRedFlags(v: Vitals, ageYears?: number): RedFlag[] {
  const out: RedFlag[] = [];
  const add = (name: string, label: string, severity: Severity, quote: string) =>
    out.push({ id: `vital_${name}`, label, severity, source: 'vital', quote });
  const peds = ageYears !== undefined ? pedsBand(ageYears) : null;
  const age = ageYears ?? 0;

  if (v.spo2 && v.spo2.value < 92) add('spo2', 'Low oxygen saturation', 'critical', v.spo2.source_quote);

  if (v.sbp) {
    const crit = peds ? pedsSbpCrit(age) : 90;
    if (v.sbp.value < crit) add('sbp', 'Low systolic blood pressure', 'critical', v.sbp.source_quote);
    else if (!peds && v.sbp.value >= 180) add('sbp', 'High systolic blood pressure', 'high', v.sbp.source_quote);
  }
  if (v.hr) {
    const [high, crit, lowCrit] = peds ? [peds.hrHigh, peds.hrCrit, peds.hrLowCrit] : [100, 130, 40];
    if (v.hr.value > crit || v.hr.value < lowCrit) add('hr', 'Abnormal heart rate for age', 'critical', v.hr.source_quote);
    else if (v.hr.value > high) add('hr', 'Elevated heart rate for age', 'high', v.hr.source_quote);
  }
  if (v.rr) {
    const [high, crit, lowCrit] = peds ? [peds.rrHigh, peds.rrCrit, peds.rrLowCrit] : [20, 30, 8];
    if (v.rr.value > crit || v.rr.value < lowCrit) add('rr', 'Abnormal respiratory rate for age', 'critical', v.rr.source_quote);
    else if (v.rr.value > high) add('rr', 'Elevated respiratory rate for age', 'high', v.rr.source_quote);
  }
  if (v.temp) {
    const f = v.temp.unit.toLowerCase().includes('f');
    const celsius = f ? ((v.temp.value - 32) * 5) / 9 : v.temp.value;
    if (ageYears !== undefined && ageYears < 0.25 && celsius >= 38) {
      add('temp', 'Fever in an infant under 3 months', 'critical', v.temp.source_quote);
    } else if (f ? v.temp.value >= 104 || v.temp.value < 95 : v.temp.value >= 40 || v.temp.value < 35) {
      add('temp', 'Abnormal temperature', 'high', v.temp.source_quote);
    }
  }
  return out;
}

// Vitals read straight from the text, so the screen still works when the AI is down or misses them.
// Anything implausible, or that fails the same unit/range checks as AI-extracted vitals, is dropped.
export function parseVitalsFromText(raw: string): Vitals {
  const text = norm(raw);
  const out: Vitals = { ...NO_VITALS };
  const set = (name: VitalName, value: number, unit: string, source_quote: string) => {
    const entry: VitalEntry = { value, unit, source_quote };
    if (checkVital(name, entry) === 'ok') out[name] = entry;
  };
  const bp = /\b(?:bp|blood pressure)[:\s]*(\d{2,3})\s*\/\s*(\d{2,3})/i.exec(text);
  if (bp) {
    set('sbp', Number(bp[1]), 'mmHg', bp[0]);
    set('dbp', Number(bp[2]), 'mmHg', bp[0]);
  }
  const hr = /\b(?:hr|heart rate|pulse)[:\s]*(\d{2,3})\b/i.exec(text);
  if (hr) set('hr', Number(hr[1]), 'bpm', hr[0]);
  const rr = /\b(?:rr|resp(?:iratory)? rate|resps?)[:\s]*(\d{1,2})\b/i.exec(text);
  if (rr) set('rr', Number(rr[1]), '/min', rr[0]);
  const spo2 = /\b(?:spo2|sp02|o2 sats?|o2 saturation|oxygen saturation|pulse ox(?:imetry)?)[:\s]*(\d{2,3})\s*%?/i.exec(text);
  if (spo2) set('spo2', Number(spo2[1]), '%', spo2[0]);
  const temp = /\btemp(?:erature)?[:\s]*(\d{2,3}(?:\.\d)?)\s*°?\s*([cf])\b/i.exec(text);
  if (temp) set('temp', Number(temp[1]), temp[2]!, temp[0]);
  return out;
}

// The model's own red flags count unless it says they are absent or about someone else. Severity is unknown, so "high".
// The label is fixed: the model's free-text phrase is never shown as if it were screened content.
export function modelRedFlags(r: Pick<IntakeRecord, 'red_flag_mentions'>): RedFlag[] {
  return r.red_flag_mentions
    .filter((m) => m.assertion !== 'absent' && m.experiencer === 'patient')
    .map((m) => ({ id: 'model', label: 'Model-detected flag', severity: 'high' as const, source: 'model' as const, quote: m.source_quote }));
}

// Rules that need two signals together. Low SpO2 with decreased responsiveness (hypoxic deterioration) is ESI 1.
const DECREASED_RESPONSIVENESS = new Set(['unresponsive', 'altered_mental_status']);
export function withCombinedRules(flags: RedFlag[]): RedFlag[] {
  const spo2 = flags.find((f) => f.id === 'vital_spo2');
  const mental = flags.find((f) => DECREASED_RESPONSIVENESS.has(f.id));
  if (!spo2 || !mental) return flags;
  return [
    ...flags,
    {
      id: 'hypoxia_with_decreased_responsiveness',
      label: 'Low oxygen saturation with decreased responsiveness',
      severity: 'immediate',
      source: 'rule',
      quote: `${spo2.quote} + ${mental.quote}`,
    },
  ];
}

// Merge keyword, vital (AI-extracted and text-parsed) and model flags. Keyword and vital flags are unique by id.
export function collectRedFlags(text: string, aiVitals: Vitals | null, ageYears: number | undefined, model: RedFlag[] = []): RedFlag[] {
  const screened = [
    ...keywordRedFlags(text),
    ...(aiVitals ? vitalRedFlags(aiVitals, ageYears) : []),
    ...vitalRedFlags(parseVitalsFromText(text), ageYears),
  ];
  const seen = new Set<string>();
  const unique = screened.filter((f) => !seen.has(f.id) && seen.add(f.id));
  return withCombinedRules([...unique, ...model]);
}

// Most urgent allowed ESI: immediate = 1, critical = 2, any other flag = 3.
export function esiFloor(flags: RedFlag[]): number | null {
  if (flags.some((f) => f.severity === 'immediate')) return 1;
  if (flags.some((f) => f.severity === 'critical')) return 2;
  if (flags.length > 0) return 3;
  return null;
}

export const DEGRADED_ALERT = 'AI unavailable. Automated red-flag screening only; assess the patient directly.';

// What the gateway can still say when the AI path fails.
export function degradedFrom(red_flags: RedFlag[]) {
  return { red_flags, esi_floor: esiFloor(red_flags), alert: DEGRADED_ALERT };
}

export const degradedInfo = (text: string, ageYears?: number) => degradedFrom(collectRedFlags(text, null, ageYears));
