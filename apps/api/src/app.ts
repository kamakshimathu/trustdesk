import { randomUUID } from 'node:crypto';
import express, { type ErrorRequestHandler } from 'express';

interface AppDependencies {
  checkDatabase: () => Promise<unknown>;
  log: (event: Record<string, string | number>) => void;
}

export function createApp({ checkDatabase, log }: AppDependencies) {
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

  app.use((_req, res) => {
    res
      .status(404)
      .json({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
  });

  const handleError: ErrorRequestHandler = (_error, _req, res, next) => {
    if (res.headersSent) {
      next(new Error('Request failed.'));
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
