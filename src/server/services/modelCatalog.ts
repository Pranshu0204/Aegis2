import { z } from 'zod';
import { MODEL_ROLES, type ModelConfig } from '../config/models.js';

export const MODEL_CATALOG_URL = 'https://openrouter.ai/api/v1/models';
export const CATALOG_TIMEOUT_MS = 10_000;

const nonempty = z.string().min(1).refine((value) => value === value.trim());
const catalogSchema = z.object({
  data: z.array(z.object({
    id: nonempty,
    architecture: z.object({
      input_modalities: z.array(nonempty),
      output_modalities: z.array(nonempty),
    }),
    supported_parameters: z.array(nonempty),
    endpoints: z.array(nonempty).optional(),
  })).refine((models) => new Set(models.map((m) => m.id)).size === models.length),
});

export type CatalogFailureReason = 'timeout' | 'network' | 'http' | 'invalid_json' | 'invalid_metadata';

// Fixed diagnostics deliberately exclude upstream bodies and exception messages.
export class ModelCatalogError extends Error {
  constructor(
    readonly code: 'CATALOG_UNAVAILABLE' | 'CATALOG_SCHEMA',
    readonly reason: CatalogFailureReason,
    readonly status?: number,
  ) {
    super(code === 'CATALOG_SCHEMA' ? 'Model catalog response is invalid.' : 'Model catalog is unavailable.');
    this.name = 'ModelCatalogError';
  }
}

export type ModelCapability = 'text input' | 'text output' | 'max_tokens' | 'chat completions';

export interface ModelCatalogCheck {
  role: (typeof MODEL_ROLES)[number];
  id: string;
  status: 'available' | 'missing' | 'incompatible';
  missingCapabilities: ModelCapability[];
}

export interface ModelCatalogReport {
  valid: boolean;
  checks: ModelCatalogCheck[];
}

export interface ModelCatalogOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// Public metadata only: no authenticated request and no inference call. This is
// an operator check, never a dependency of gateway startup or request handling.
export async function checkModelCatalog(models: ModelConfig, options: ModelCatalogOptions = {}): Promise<ModelCatalogReport> {
  const timeoutMs = options.timeoutMs ?? CATALOG_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new RangeError('Catalog timeout must be between 1 and 60000 milliseconds.');
  }
  const fetchCatalog = options.fetch ?? fetch;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new ModelCatalogError('CATALOG_UNAVAILABLE', 'timeout'));
    }, timeoutMs);
  });

  const read = async () => {
    let response: Response;
    try {
      response = await fetchCatalog(MODEL_CATALOG_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
        redirect: 'error',
      });
    } catch {
      throw new ModelCatalogError('CATALOG_UNAVAILABLE', controller.signal.aborted ? 'timeout' : 'network');
    }
    if (!response.ok) {
      // Do not consume an error body: it is not catalog metadata.
      await response.body?.cancel().catch(() => {});
      throw new ModelCatalogError('CATALOG_UNAVAILABLE', 'http', response.status);
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch (error) {
      if (controller.signal.aborted) throw new ModelCatalogError('CATALOG_UNAVAILABLE', 'timeout');
      throw new ModelCatalogError(error instanceof SyntaxError ? 'CATALOG_SCHEMA' : 'CATALOG_UNAVAILABLE',
        error instanceof SyntaxError ? 'invalid_json' : 'network');
    }
    const parsed = catalogSchema.safeParse(json);
    if (!parsed.success) throw new ModelCatalogError('CATALOG_SCHEMA', 'invalid_metadata');
    return new Map(parsed.data.data.map((model) => [model.id, model]));
  };

  try {
    // The same deadline covers headers and the complete response body. Racing
    // also bounds an injected transport which does not honor AbortSignal.
    const catalog = await Promise.race([read(), timeout]);
    const checks = MODEL_ROLES.map((role): ModelCatalogCheck => {
      const id = models[role];
      const model = catalog.get(id);
      if (!model) return { role, id, status: 'missing', missingCapabilities: [] };
      const missingCapabilities: ModelCapability[] = [];
      if (!model.architecture.input_modalities.includes('text')) missingCapabilities.push('text input');
      if (!model.architecture.output_modalities.includes('text')) missingCapabilities.push('text output');
      if (!model.supported_parameters.includes('max_tokens')) missingCapabilities.push('max_tokens');
      if (model.endpoints && !model.endpoints.includes('/api/v1/chat/completions')) missingCapabilities.push('chat completions');
      return { role, id, status: missingCapabilities.length > 0 ? 'incompatible' : 'available', missingCapabilities };
    });
    return { valid: checks.every((check) => check.status === 'available'), checks };
  } finally {
    clearTimeout(timer);
  }
}
