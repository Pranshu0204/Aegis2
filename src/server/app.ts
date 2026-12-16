import express, { type ErrorRequestHandler, type RequestHandler } from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { bearerAuth } from './middleware/auth.js';
import { defaultLog, requestLogger } from './middleware/requestLogger.js';
import { makeModuleHandler } from './controllers/moduleController.js';
import type { ChatClient } from './services/openrouter.js';
import { DISCLAIMER } from './config/disclaimer.js';
import type { ModelConfig } from './config/models.js';
import { MODULES, type ClinicalModule, type LogEntry } from './types/modules.js';

export interface AppOptions {
  authToken: string;
  log?: (e: LogEntry) => void;
  rateLimitMax?: number;
  client?: ChatClient;
  models?: ModelConfig;
  maxInFlight?: number;
}

const knownModule: RequestHandler = (req, res, next) => {
  if (MODULES.includes(req.params.module as ClinicalModule)) return next();
  res.status(404).json({ error: 'UNKNOWN_MODULE' });
};

const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 500 ? err.status : 500;
  // Name and status only: error messages can echo request-body fragments (PHI).
  if (status === 500) console.error(JSON.stringify({ msg: 'unhandled error', name: err?.name }));
  res
    .status(status)
    .json({ error: status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST', disclaimer: DISCLAIMER });
};

export function createApp({ authToken, log = defaultLog, rateLimitMax = 100, client, models, maxInFlight }: AppOptions) {
  const auth = bearerAuth(authToken);
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(requestLogger(log));
  // ponytail: per-instance memory store and no trust-proxy; use Redis/KV store and trust proxy behind the Cloudflare Worker.
  app.use(rateLimit({ windowMs: 60_000, limit: rateLimitMax, standardHeaders: true, legacyHeaders: false }));

  app.get('/health', (_req, res) => void res.json({ status: 'ok' }));

  // Brute-force guard on the bearer token: only 401 responses count toward this limit.
  const authFailureLimiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api', noStore, authFailureLimiter, auth);
  app.post('/api/v1/:module', knownModule, express.json({ limit: '100kb' }), makeModuleHandler({ client, models, maxInFlight }));

  app.use(errorHandler);
  return app;
}
