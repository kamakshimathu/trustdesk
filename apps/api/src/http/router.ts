import express, { Router } from 'express';
import { z } from 'zod';
import { createActionRouter } from '../actions/router.js';
import { createEvaluationRouter } from '../evaluation/router.js';
import { createEvaluationService } from '../evaluation/service.js';
import type { createAiService } from '../ai/service.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import {
  DocumentConflict,
  getDocument,
  ingestDocuments,
  searchPolicy,
} from '../knowledge/service.js';
import { getBusinessContext, listTickets } from '../tickets/service.js';
import { requireDemoActor, type DemoAuth } from './auth.js';
import { HttpError, validate } from './errors.js';
import { createWorkspaceRouter } from './workspace.js';

export interface ApiDependencies {
  database: PrismaClient;
  auth: DemoAuth;
  ai?: ReturnType<typeof createAiService>;
  evaluation?: ReturnType<typeof createEvaluationService>;
}

const canonicalId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const docId = canonicalId.refine((id) => !/^(search|ingest)$/i.test(id));
const integerQuery = (minimum: number, maximum: number) =>
  z
    .string()
    .regex(/^(0|[1-9][0-9]{0,4})$/)
    .transform(Number)
    .pipe(z.number().int().min(minimum).max(maximum));
const ticketQuery = z.strictObject({
  limit: integerQuery(1, 100).default(25),
  offset: integerQuery(0, 10000).default(0),
});
const searchQuery = z.strictObject({
  q: z
    .string()
    .max(256)
    .refine((query) => !/\p{Cc}/u.test(query))
    .transform((query) => query.trim()),
  limit: integerQuery(1, 20).default(5),
});
const noQuery = z.strictObject({});
const displayText = (maximum: number) =>
  z
    .string()
    .max(maximum)
    .trim()
    .min(1)
    .refine((value) => !value.includes('\0'));
const sourcePath = z
  .string()
  .max(240)
  .regex(/^(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+$/)
  .refine((value) =>
    value.split('/').every((part) => part !== '.' && part !== '..'),
  );
const doc = z.strictObject({
  doc_id: docId,
  title: displayText(200),
  content: z
    .string()
    .max(30000)
    .refine((value) => Boolean(value.trim()) && !value.includes('\0')),
  source_path: sourcePath,
  version: displayText(64),
  audience: displayText(120),
});
const upload = z.strictObject({
  documents: z
    .array(doc)
    .min(1)
    .max(10)
    .refine(
      (documents) =>
        new Set(documents.map(({ doc_id }) => doc_id)).size ===
          documents.length &&
        new Set(documents.map(({ source_path }) => source_path)).size ===
          documents.length,
    ),
});

export function createApiRouter({
  database,
  auth,
  ai,
  evaluation,
}: ApiDependencies) {
  const api = Router();
  api.use(requireDemoActor(auth));
  api.use(createWorkspaceRouter(database, ai));
  api.use(createActionRouter(database));
  api.use(
    createEvaluationRouter(
      evaluation ??
        createEvaluationService(database, {
          officialHostedPermission:
            process.env.EVAL_ALLOW_OFFICIAL_HOSTED === 'true',
        }),
    ),
  );
  api.get('/session', (req, res) => {
    validate(noQuery, req.query, 'query');
    res.json({ actorId: res.locals.actorId });
  });

  api.get('/tickets', async (req, res) => {
    res.json(
      await listTickets(database, validate(ticketQuery, req.query, 'query')),
    );
  });

  api.get('/tickets/:id', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const id = validate(canonicalId, req.params.id, 'ticket ID');
    const ticket = await getBusinessContext(database, id);
    if (!ticket) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
    res.json({ ticket });
  });

  if (ai) {
    // Reject overlapping requests for the same ticket and stage before creating a run.
    const running = new Set<string>();
    for (const [path, run] of [
      ['triage', ai.triage],
      ['draft-reply', ai.draft],
    ] as const) {
      api.post('/tickets/:id/' + path, async (req, res) => {
        validate(noQuery, req.query, 'query');
        const id = validate(canonicalId, req.params.id, 'ticket ID');
        const key = path + '/' + id;
        if (running.has(key))
          throw new HttpError(
            409,
            'AI_IN_PROGRESS',
            'This AI operation is already running for the ticket.',
          );
        running.add(key);
        const controller = new AbortController();
        res.once('close', () => {
          if (!res.writableEnded) controller.abort();
        });
        try {
          const result = await run(id, res.locals.actorId, controller.signal);
          if (!result)
            throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
          if (!res.destroyed) res.status(result.status).json(result.payload);
        } finally {
          running.delete(key);
        }
      });
    }
  }

  api.get('/agent-runs/:id', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const id = validate(canonicalId, req.params.id, 'run ID');
    const run = await database.agentRun.findUnique({ where: { id } });
    if (!run) throw new HttpError(404, 'NOT_FOUND', 'Agent run not found.');
    res.json({
      run_id: run.id,
      ticket_id: run.ticketId,
      run_type: run.runType,
      status: run.status,
      provider: run.provider,
      model: run.model,
      actor_id: run.actorId,
      retrieved_doc_ids: run.retrievedDocIds,
      tool_calls: run.toolCalls,
      guardrail_results: run.guardrailResults,
      created_at: run.createdAt,
      started_at: run.startedAt,
      completed_at: run.completedAt,
      latency_ms: run.latencyMs,
      error_code: run.errorCode,
      token_usage: run.tokenUsage,
    });
  });

  api.post(
    '/documents/ingest',
    express.json({ limit: '512kb', inflate: false }),
    async (req, res) => {
      validate(noQuery, req.query, 'query');
      if (!req.is('application/json')) {
        throw new HttpError(
          415,
          'UNSUPPORTED_MEDIA_TYPE',
          'Use application/json.',
        );
      }
      const { documents } = validate(upload, req.body, 'document batch');
      try {
        const result = await ingestDocuments(
          database,
          documents.map(({ doc_id, source_path, ...fields }) => ({
            ...fields,
            id: doc_id,
            sourcePath: source_path,
          })),
          res.locals.actorId,
        );
        res.status(result.ingested > 0 ? 201 : 200).json(result);
      } catch (error) {
        if (error instanceof DocumentConflict) {
          throw new HttpError(
            409,
            'DOCUMENT_CONFLICT',
            'Document ID or source conflicts with an existing or reserved document.',
          );
        }
        throw error;
      }
    },
  );

  api.get('/documents/search', async (req, res) => {
    const { q, limit } = validate(searchQuery, req.query, 'query');
    res.json({
      query: q,
      results: q ? await searchPolicy(database, q, limit) : [],
    });
  });

  api.get('/documents/:id', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const id = validate(docId, req.params.id, 'document ID');
    const document = await getDocument(database, id);
    if (!document) throw new HttpError(404, 'NOT_FOUND', 'Document not found.');
    res.json({
      document: {
        doc_id: document.id,
        title: document.title,
        source_path: document.sourcePath,
        version: document.version,
        audience: document.audience,
        trust_status: document.trustStatus,
        trust_reason: document.trustReason,
        ingested_by: document.ingestedBy,
        updated_at: document.updatedAt,
        content: document.trustStatus === 'policy' ? document.content : null,
      },
    });
  });
  return api;
}
