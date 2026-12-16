import { z } from 'zod';

const str = z.string().min(1).max(500);
const nstr = z.string().max(500).nullable();
const quote = z.string().max(400).refine((s) => s.trim().length >= 3, 'source_quote must be at least 3 characters');

export const MED_ACTIONS = ['start', 'continue', 'stop', 'change', 'unspecified'] as const;
export type MedAction = (typeof MED_ACTIONS)[number];

// Purely extractive: every value must appear in its own source_quote, which must appear in the clinician's notes.
export const dischargeRecordSchema = z.strictObject({
  medications: z
    .array(
      z.strictObject({
        name: str,
        dose: nstr,
        frequency: nstr,
        route: nstr,
        duration: nstr,
        action: z.enum(MED_ACTIONS),
        source_quote: quote,
      }),
    )
    .max(50),
  follow_up: z.array(z.strictObject({ with: nstr, when: nstr, reason: nstr, source_quote: quote })).max(20),
});

export type DischargeRecord = z.infer<typeof dischargeRecordSchema>;

// Gaps are computed by the server from the verified record and fixed wording, never written by the model.
export const GAP_MESSAGES = {
  MED_MISSING_DOSE: 'Dose is not documented in the notes. Clinician to confirm.',
  MED_MISSING_FREQUENCY: 'Frequency is not documented in the notes. Clinician to confirm.',
  POSSIBLE_MISSED_MEDICATION: 'The notes appear to mention medication, but none was extracted. Clinician to review.',
  NO_FOLLOW_UP_DOCUMENTED: 'No follow-up arrangement is documented in the notes. Clinician to confirm.',
  POSSIBLE_MISSED_FOLLOW_UP: 'The notes appear to mention follow-up, but none was extracted. Clinician to review.',
  FOLLOW_UP_MISSING_TIMEFRAME: 'Follow-up timeframe is not documented in the notes. Clinician to confirm.',
  ALLERGY_STATUS_NOT_DOCUMENTED: 'Allergy status is not documented in the notes. Clinician to confirm.',
  COMPLEX_SCHEDULE:
    'Complex or conditional instruction (taper, dose change, as-needed, or maximum dose). Clinician to verify against the source quote.',
  ACTION_UNVERIFIED_NON_ENGLISH:
    'Notes are not in English, so start, stop, or continue is not verified. Clinician to verify against the source quote.',
} as const;

export type GapCode = keyof typeof GAP_MESSAGES;
export interface Gap {
  code: GapCode;
  item: string | null;
  message: string;
}
