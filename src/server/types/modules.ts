import { z } from 'zod';

export const MODULES = ['triage', 'discharge', 'intake', 'caregiver', 'chatbot', 'voice'] as const;
export type ClinicalModule = (typeof MODULES)[number];

export const moduleRequestSchema = z.strictObject({
  input: z.string().min(1).max(20_000),
  language: z.string().min(1).max(40).optional(),
  // Required: clinical ranges depend on it. Decimal years, e.g. 0.5 for six months. Below age 12 pediatric ranges apply.
  age_years: z.number().min(0).max(120),
});

export interface LogEntry {
  ts: string;
  module: string | null;
  model: string | null;
  latency_ms: number;
  status: number;
}
