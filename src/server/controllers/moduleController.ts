import type { RequestHandler, Response } from 'express';
import { moduleRequestSchema } from '../types/modules.js';
import { DISCLAIMER } from '../config/disclaimer.js';
import { AllProvidersFailedError, type ChatClient } from '../services/openrouter.js';
import { IntakeRejectedError, runIntake } from '../services/intake.js';
import { TriageRejectedError, runTriage } from '../services/triage.js';
import { DischargeRejectedError, runDischarge } from '../services/discharge.js';
import { degradedFrom, degradedInfo, type RedFlag } from '../services/redFlags.js';

export interface ModuleDeps {
  client?: ChatClient;
  maxInFlight?: number;
}

// Total time one request may spend across all model attempts (intake + triage), then it stops falling back.
const REQUEST_BUDGET_MS = 70_000;
const DEFAULT_MAX_IN_FLIGHT = 16;

type Failure = { status: number; error: string };

// Maps a failed AI path to a response. Rejected output is reported by reason code only: it is never returned or logged.
function classify(e: unknown, res: Response): Failure | null {
  if (e instanceof IntakeRejectedError || e instanceof TriageRejectedError || e instanceof DischargeRejectedError) {
    res.locals.model = e.model;
    const module = e instanceof IntakeRejectedError ? 'intake' : e instanceof TriageRejectedError ? 'triage' : 'discharge';
    console.warn(JSON.stringify({ msg: `${module} output rejected`, reason: e.reason }));
    return { status: 502, error: 'OUTPUT_REJECTED' };
  }
  if (e instanceof AllProvidersFailedError) return { status: 503, error: 'AI_UNAVAILABLE' };
  return null;
}

export function makeModuleHandler({ client, maxInFlight = DEFAULT_MAX_IN_FLIGHT }: ModuleDeps): RequestHandler {
  let inFlight = 0;
  return async (req, res) => {
    const parsed = moduleRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'INVALID_REQUEST', fields: parsed.error.issues.map((i) => i.path.join('.')), disclaimer: DISCLAIMER });
      return;
    }
    const { input, language, age_years } = parsed.data;
    const mod = req.params.module;

    // Remaining modules plug in here as they are built.
    if (mod !== 'intake' && mod !== 'triage' && mod !== 'discharge') {
      res.status(501).json({ error: 'NOT_IMPLEMENTED', disclaimer: DISCLAIMER });
      return;
    }
    // Triage failures still carry the deterministic red-flag screen: a clinician must never lose it to an AI outage.
    const degraded = mod === 'triage' ? { degraded: degradedInfo(input, age_years) } : {};

    if (!client) {
      res.status(503).json({ error: 'PROVIDER_NOT_CONFIGURED', disclaimer: DISCLAIMER, ...degraded });
      return;
    }
    // Shed load instead of queueing: each slot can hold an upstream call open for up to a minute.
    if (inFlight >= maxInFlight) {
      res.set('Retry-After', '5').status(503).json({ error: 'BUSY', disclaimer: DISCLAIMER, ...degraded });
      return;
    }
    inFlight++;
    const abort = new AbortController();
    res.on('close', () => abort.abort()); // client disconnected: stop spending upstream calls
    const ctx = { signal: abort.signal, deadline: Date.now() + REQUEST_BUDGET_MS };
    try {
      if (mod === 'intake') {
        const { record, model } = await runIntake(client, input, language, ctx);
        res.locals.model = model;
        res.json({ record, model, disclaimer: DISCLAIMER });
      } else if (mod === 'discharge') {
        const { discharge, model } = await runDischarge(client, input, age_years, language, ctx);
        res.locals.model = model;
        res.json({ discharge, model, disclaimer: DISCLAIMER });
      } else {
        const result = await runTriage(client, input, age_years, language, ctx);
        res.locals.model = result.models.triage;
        res.json({ ...result, disclaimer: DISCLAIMER });
      }
    } catch (e) {
      // If triage got as far as the vital-sign and model flags, report those too, not just the keyword screen.
      const found = (e as { redFlags?: RedFlag[] } | null)?.redFlags;
      const info = mod === 'triage' ? { degraded: found ? degradedFrom(found) : degraded.degraded } : {};
      const f = classify(e, res);
      if (f) {
        res.status(f.status).json({ error: f.error, disclaimer: DISCLAIMER, ...info });
      } else if (mod === 'triage') {
        // Unexpected error: never lose the red-flag screen to it. Name only, never the message.
        console.error(JSON.stringify({ msg: 'unexpected triage error', name: (e as Error)?.name }));
        res.status(500).json({ error: 'INTERNAL_ERROR', disclaimer: DISCLAIMER, ...info });
      } else {
        throw e;
      }
    } finally {
      inFlight--;
    }
  };
}
