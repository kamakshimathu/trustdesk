import express, { Router } from 'express';
import { z } from 'zod';
import { syntheticTickets } from './synthetic.js';
import { regressionTickets } from './regression.js';
import { HttpError, validate } from '../http/errors.js';
import type { createEvaluationService } from './service.js';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const noQuery = z.strictObject({});

export function createEvaluationRouter(
  service: ReturnType<typeof createEvaluationService>,
) {
  const router = Router();
  router.post(
    '/eval-runs',
    express.json({ limit: '8kb', inflate: false }),
    async (req, res) => {
      validate(noQuery, req.query, 'query');
      if (
        req.get('content-length') !== '0' &&
        req.is('application/json') === false
      ) {
        throw new HttpError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Use application/json.',
        );
      }
      const job = await service.start(req.body ?? {});
      void job.done.catch(() => undefined);
      res
        .status(202)
        .location('/api/v1/eval-runs/' + job.id)
        .json({ eval_run_id: job.id, status: 'queued' });
    },
  );
  router.get('/eval-runs', async (req, res) => {
    validate(noQuery, req.query, 'query');
    res.json({ runs: await service.list() });
  });
  router.get('/eval-runs/:id', async (req, res) => {
    validate(noQuery, req.query, 'query');
    res.json({
      run: await service.get(validate(idSchema, req.params.id, 'run ID')),
    });
  });
  router.get('/eval-runs/:id/cases', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const id = validate(idSchema, req.params.id, 'run ID');
    const run = await service.get(id);
    const scenarios =
      run.dataset === 'synthetic'
        ? syntheticTickets
        : run.dataset === 'regression'
          ? regressionTickets
          : undefined;
    res.json({
      cases: (await service.cases(id)).map((entry) => ({
        ...entry,
        scenarioName: scenarios?.get(entry.caseId)?.subject ?? null,
      })),
    });
  });
  return router;
}
