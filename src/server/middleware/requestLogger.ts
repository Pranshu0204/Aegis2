import type { RequestHandler } from 'express';
import type { LogEntry } from '../types/modules.js';

export const defaultLog = (e: LogEntry) => console.log(JSON.stringify(e));

// Logs metadata only. Never the body, query string, or headers (PHI risk).
export function requestLogger(log: (e: LogEntry) => void): RequestHandler {
  return (req, res, next) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      log({
        ts: new Date().toISOString(),
        module: /^\/api\/v1\/([a-z]+)/.exec(req.originalUrl)?.[1] ?? null,
        model: (res.locals.model as string | undefined) ?? null,
        latency_ms: Number(process.hrtime.bigint() - start) / 1e6,
        status: res.statusCode,
      });
    });
    next();
  };
}
