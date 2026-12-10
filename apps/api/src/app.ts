import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';
import { createApiRouter, type ApiDependencies } from './http/router.js';
import { HttpError, requestError } from './http/errors.js';

interface AppDependencies {
  checkDatabase: () => Promise<unknown>;
  log: (event: Record<string, string | number>) => void;
  api?: ApiDependencies;
}

export function createApp({ checkDatabase, log, api }: AppDependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    const startedAt = performance.now();
    const requestId = randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store');
    res.on('finish', () => {
      log({
        event: 'request_completed',
        requestId,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - startedAt),
      });
    });
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.get('/ready', async (_req, res) => {
    try {
      await checkDatabase();
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database is unavailable.',
        },
      });
    }
  });

  if (api) app.use('/api/v1', createApiRouter(api));

  app.use((_req, res) => {
    res
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    if (res.headersSent) {
      next(new Error('Request failed.'));
      return;
    }
    const clientError =
      error instanceof HttpError ? error : requestError(error);
    if (clientError) {
      res.status(clientError.status).json({
        error: { code: clientError.code, message: clientError.message },
      });
      return;
    }
    log({ event: 'request_failed', requestId: res.locals.requestId });
    res
      .status(500)
      .json({ error: { code: 'INTERNAL_ERROR', message: 'Request failed.' } });
  };
  app.use(handleError);
  return app;
}
