import { z } from 'zod';

const str = z.string().min(1).max(500);
const quote = z.string().max(1000).refine((s) => s.trim().length >= 3, 'source_quote must be at least 3 characters');
const nstr = z.string().max(500).nullable();
const list = <T extends z.ZodType>(item: T) => z.array(item).max(100);

// Both labels are cross-checked against the source text on the server (see clinicalChecks.ts).
const ctx = {
  assertion: z.enum(['present', 'absent', 'uncertain']),
  experiencer: z.enum(['patient', 'other']),
};

const vital = z
  .strictObject({ value: z.number().finite(), unit: str, source_quote: quote })
  .nullable();

// A fixed vocabulary: free text here could smuggle in diagnoses or instructions.
export const MISSING_FIELDS = [
  'chief_complaint',
  'symptoms',
  'vital_hr',
  'vital_sbp',
  'vital_dbp',
  'vital_rr',
  'vital_spo2',
  'vital_temp',
  'medications',
  'allergies',
  'comorbidities',
] as const;

export const intakeRecordSchema = z.strictObject({
  chief_complaint: z.strictObject({ text: str, source_quote: quote }).nullable(),
  symptoms: list(z.strictObject({ name: str, onset: nstr, duration: nstr, severity: nstr, source_quote: quote, ...ctx })),
  vitals: z.strictObject({ hr: vital, sbp: vital, dbp: vital, rr: vital, spo2: vital, temp: vital }),
  medications: list(z.strictObject({ name: str, dose: nstr, frequency: nstr, source_quote: quote, ...ctx })),
  allergies: list(z.strictObject({ substance: str, reaction: nstr, source_quote: quote, ...ctx })),
  comorbidities: list(z.strictObject({ name: str, source_quote: quote, ...ctx })),
  red_flag_mentions: list(z.strictObject({ phrase: str, source_quote: quote, ...ctx })),
  missing_information: z.array(z.enum(MISSING_FIELDS)).max(MISSING_FIELDS.length),
  language: str,
});

export type IntakeRecord = z.infer<typeof intakeRecordSchema>;

export interface GroundedItem {
  quote: string;
  values: (string | null)[];
  assertion?: 'present' | 'absent' | 'uncertain';
  experiencer?: 'patient' | 'other';
}

// Every quoted item with the values it claims, so each value can be checked against its own quote.
export const collectItems = (r: IntakeRecord): GroundedItem[] => [
  ...(r.chief_complaint ? [{ quote: r.chief_complaint.source_quote, values: [r.chief_complaint.text] }] : []),
  ...r.symptoms.map((x) => ({ quote: x.source_quote, values: [x.name, x.onset, x.duration, x.severity], assertion: x.assertion, experiencer: x.experiencer })),
  ...r.medications.map((x) => ({ quote: x.source_quote, values: [x.name, x.dose, x.frequency], assertion: x.assertion, experiencer: x.experiencer })),
  ...r.allergies.map((x) => ({ quote: x.source_quote, values: [x.substance, x.reaction], assertion: x.assertion, experiencer: x.experiencer })),
  ...r.comorbidities.map((x) => ({ quote: x.source_quote, values: [x.name], assertion: x.assertion, experiencer: x.experiencer })),
  ...r.red_flag_mentions.map((x) => ({ quote: x.source_quote, values: [x.phrase], assertion: x.assertion, experiencer: x.experiencer })),
  ...Object.values(r.vitals).flatMap((v) => (v ? [{ quote: v.source_quote, values: [] }] : [])),
];
