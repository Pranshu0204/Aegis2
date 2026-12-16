import { z } from 'zod';

export const MODEL_ROLES = ['reasoning', 'multimodal', 'fallback', 'multilingual'] as const;
export type ModelRole = (typeof MODEL_ROLES)[number];
export type ModelConfig = Readonly<Record<ModelRole, string>>;

// Listed OpenRouter IDs, not a claim of clinical validation. Roles can share a model.
export const DEFAULT_MODELS: ModelConfig = Object.freeze({
  reasoning: 'deepseek/deepseek-r1-0528',
  multimodal: 'google/gemini-3-flash-preview',
  fallback: 'google/gemini-3-flash-preview',
  multilingual: 'google/gemini-3-flash-preview',
});

// Only an unset variable selects the default. Explicitly blank IDs are configuration errors.
const modelId = z.string().trim().regex(/^[A-Za-z0-9._~-]+\/[A-Za-z0-9._~:-]+$/).optional();
export const modelEnvSchema = z.object({
  OPENROUTER_MODEL_REASONING: modelId,
  OPENROUTER_MODEL_MULTIMODAL: modelId,
  OPENROUTER_MODEL_FALLBACK: modelId,
  OPENROUTER_MODEL_MULTILINGUAL: modelId,
});

// Separate from gateway auth so public catalog checks need no secrets.
export function loadModelConfig(source: Record<string, unknown> = process.env): ModelConfig {
  const parsed = modelEnvSchema.safeParse(source);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`Invalid model configuration: ${keys.join(', ')}`);
  }
  const env = parsed.data;
  return Object.freeze({
    reasoning: env.OPENROUTER_MODEL_REASONING ?? DEFAULT_MODELS.reasoning,
    multimodal: env.OPENROUTER_MODEL_MULTIMODAL ?? DEFAULT_MODELS.multimodal,
    fallback: env.OPENROUTER_MODEL_FALLBACK ?? DEFAULT_MODELS.fallback,
    multilingual: env.OPENROUTER_MODEL_MULTILINGUAL ?? DEFAULT_MODELS.multilingual,
  });
}

export const configuredModelIds = (models: ModelConfig): string[] => [...new Set(MODEL_ROLES.map((role) => models[role]))];
