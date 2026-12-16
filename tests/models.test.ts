import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  configuredModelIds,
  DEFAULT_MODELS,
  loadModelConfig,
  MODEL_ROLES,
  type ModelConfig,
} from '../src/server/config/models.js';

const modelVariables = [
  'OPENROUTER_MODEL_REASONING',
  'OPENROUTER_MODEL_MULTIMODAL',
  'OPENROUTER_MODEL_FALLBACK',
  'OPENROUTER_MODEL_MULTILINGUAL',
] as const;

afterEach(() => vi.unstubAllEnvs());

describe('loadModelConfig', () => {
  it('loads immutable defaults without gateway credentials or an API key', () => {
    const models = loadModelConfig({});
    expect(models).toEqual(DEFAULT_MODELS);
    expect(Object.isFrozen(DEFAULT_MODELS)).toBe(true);
    expect(Object.isFrozen(models)).toBe(true);
    expect(MODEL_ROLES).toEqual(['reasoning', 'multimodal', 'fallback', 'multilingual']);
  });

  it('normalizes explicit role overrides and leaves unset roles at their defaults', () => {
    const models = loadModelConfig({
      OPENROUTER_MODEL_REASONING: ' example/reasoning-v2 ',
      OPENROUTER_MODEL_MULTILINGUAL: 'example/language:free',
    });
    expect(models).toEqual({
      ...DEFAULT_MODELS,
      reasoning: 'example/reasoning-v2',
      multilingual: 'example/language:free',
    });
  });

  it('reads configured roles from the environment when no source is supplied', () => {
    vi.stubEnv('OPENROUTER_MODEL_REASONING', 'example/reasoning');
    vi.stubEnv('OPENROUTER_MODEL_MULTIMODAL', 'example/vision');
    vi.stubEnv('OPENROUTER_MODEL_FALLBACK', 'example/routine');
    vi.stubEnv('OPENROUTER_MODEL_MULTILINGUAL', 'example/language');
    expect(loadModelConfig()).toEqual({
      reasoning: 'example/reasoning',
      multimodal: 'example/vision',
      fallback: 'example/routine',
      multilingual: 'example/language',
    });
  });

  it.each(modelVariables)('rejects an explicitly blank %s instead of silently falling back', (name) => {
    for (const value of ['', '   ']) {
      expect(() => loadModelConfig({ [name]: value })).toThrow(name);
    }
  });

  it.each(['no-provider', 'provider/', '/model', 'provider/model with spaces', 'provider/model/extra', 42])(
    'rejects malformed model identifiers (%s)',
    (value) => {
      expect(() => loadModelConfig({ OPENROUTER_MODEL_FALLBACK: value })).toThrow('OPENROUTER_MODEL_FALLBACK');
    },
  );

  it('reports variable names without echoing rejected values or unrelated secrets', () => {
    const rejected = 'PHI-SECRET-NOT-A-MODEL';
    let message = '';
    try {
      loadModelConfig({
        OPENROUTER_MODEL_REASONING: rejected,
        OPENROUTER_MODEL_MULTILINGUAL: '',
        OPENROUTER_API_KEY: 'SECRET-API-KEY',
      });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('OPENROUTER_MODEL_REASONING');
    expect(message).toContain('OPENROUTER_MODEL_MULTILINGUAL');
    expect(message).not.toContain(rejected);
    expect(message).not.toContain('SECRET-API-KEY');
  });
});

describe('configuredModelIds', () => {
  it('deduplicates models reused across roles', () => {
    const models: ModelConfig = {
      reasoning: 'example/reasoning',
      multimodal: 'example/shared',
      fallback: 'example/shared',
      multilingual: 'example/language',
    };
    expect(configuredModelIds(models)).toEqual(['example/reasoning', 'example/shared', 'example/language']);
  });
});
