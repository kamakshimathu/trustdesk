import express, { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { ActionStatus } from '../generated/prisma/enums.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { HttpError, validate } from '../http/errors.js';
import {
  actionId,
  actionRequest,
  emptyRequest,
  reviewRequest,
} from './contracts.js';
import { createActionService } from './service.js';

const parseJson = express.json({ limit: '8kb', inflate: false });
const requireJson: RequestHandler = (req, _res, next) => {
  if (
    req.get('content-length') !== '0' &&
    req.is('application/json') === false
  ) {
    next(new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use application/json.'));
    return;
  }
  next();
};

export function createActionRouter(database: PrismaClient) {
  const router = Router();
  const service = createActionService(database);

  router.get('/tool-actions', async (req, res) => {
    const { status } = validate(
      z.strictObject({ status: z.enum(ActionStatus).optional() }),
      req.query,
      'action filter',
    );
    res.json(await service.listWorkspace(status));
  });

  router.post('/tool-actions', requireJson, parseJson, async (req, res) => {
    validate(emptyRequest, req.query, 'query');
    const input = validate(actionRequest, req.body, 'action request');
    const result = await service.request(input, res.locals.actorId);
    res.status(result.created ? 201 : 200).json({ action: result.action });
  });

  for (const [route, decision] of [
    ['approve', 'approved'],
    ['reject', 'rejected'],
  ] as const) {
    router.post(
      '/tool-actions/:id/' + route,
      requireJson,
      parseJson,
      async (req, res) => {
        validate(emptyRequest, req.query, 'query');
        const id = validate(actionId, req.params.id, 'action ID');
        const { reason } = validate(
          reviewRequest,
          req.body ?? {},
          'review request',
        );
        res.json({
          action: await service.review(
            id,
            res.locals.actorId,
            decision,
            reason,
          ),
        });
      },
    );
  }

  router.post(
    '/tool-actions/:id/execute',
    requireJson,
    parseJson,
    async (req, res) => {
      validate(emptyRequest, req.query, 'query');
      validate(emptyRequest, req.body ?? {}, 'execution request');
      const id = validate(actionId, req.params.id, 'action ID');
      res.json({ action: await service.execute(id, res.locals.actorId) });
    },
  );

  router.get('/tool-actions/:id', async (req, res) => {
    validate(emptyRequest, req.query, 'query');
    res.json({
      action: await service.inspect(
        validate(actionId, req.params.id, 'action ID'),
      ),
    });
  });

  router.get('/tickets/:id/tool-actions', async (req, res) => {
    validate(emptyRequest, req.query, 'query');
    res.json({
      actions: await service.list(
        validate(actionId, req.params.id, 'ticket ID'),
      ),
    });
  });

  return router;
}
