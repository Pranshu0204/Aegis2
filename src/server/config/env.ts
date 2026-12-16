import 'dotenv/config';
import { z } from 'zod';
import { modelEnvSchema } from './models.js';

// `KEY=` in a .env file arrives as '' and must mean "unset".
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());

const schema = z.object({
  ...modelEnvSchema.shape,
  GATEWAY_AUTH_TOKEN: z.string().min(32, 'must be at least 32 chars'),
  OPENROUTER_API_KEY: optional(z.string()),
  PORT: z.coerce.number().int().default(8787),
  SITE_URL: optional(z.string().url().regex(/^https?:\/\//)),
  HOST: z.string().default('127.0.0.1'),
});

// Reports failing variable names only; zod errors can echo secret values.
export function loadEnv() {
  const r = schema.safeParse(process.env);
  if (!r.success) {
    const keys = [...new Set(r.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Invalid environment: ${keys.join(', ')}`);
  }
  return r.data;
}
