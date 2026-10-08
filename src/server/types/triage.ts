import { z } from 'zod';

const str = z.string().min(1).max(1000);
const quote = z.string().max(1000).refine((s) => s.trim().length >= 3, 'source_quote must be at least 3 characters');

export const triageOutputSchema = z.strictObject({
  esi_level: z.number().int().min(1).max(5),
  rationale: z.array(z.strictObject({ statement: str, source_quote: quote })).min(1).max(10),
  differential: z
    .array(z.strictObject({ condition: str, reasoning: str, supporting_quotes: z.array(quote).min(1).max(5) }))
    .max(5),
});

export type TriageOutput = z.infer<typeof triageOutputSchema>;
