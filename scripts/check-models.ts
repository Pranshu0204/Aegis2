import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadModelConfig } from '../src/server/config/models.js';
import { checkModelCatalog, ModelCatalogError, type ModelCatalogOptions } from '../src/server/services/modelCatalog.js';

export interface ModelCheckOptions extends ModelCatalogOptions {
  source?: NodeJS.ProcessEnv;
  output?: (line: string) => void;
}

export async function runModelCheck(options: ModelCheckOptions = {}): Promise<number> {
  const output = options.output ?? console.log;
  let models;
  try {
    if (!options.source) loadDotenv({ quiet: true });
    models = loadModelConfig(options.source ?? process.env);
  } catch {
    output('MODEL_CONFIG_INVALID: model configuration is invalid.');
    return 1;
  }

  try {
    const report = await checkModelCatalog(models, options);
    for (const check of report.checks) {
      const detail = check.status === 'incompatible' ? ` (requires: ${check.missingCapabilities.join(', ')})` : '';
      output(`${check.status.toUpperCase()} ${check.role}: ${check.id}${detail}`);
    }
    output(report.valid
      ? 'Catalog check passed. Public metadata does not verify account access, inference, or clinical suitability.'
      : 'Catalog check failed. Set valid model IDs in the model configuration and rerun.');
    return report.valid ? 0 : 1;
  } catch (error) {
    if (error instanceof ModelCatalogError) {
      const status = error.status === undefined ? '' : ` (HTTP ${error.status})`;
      output(`${error.code}: ${error.reason}${status}.`);
    } else {
      output('CATALOG_CHECK_FAILED: unable to check model configuration.');
    }
    return 1;
  }
}

// Importing this module for tests never performs a network request or exits.
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await runModelCheck();
}
