import { Router } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import {
  Category,
  Priority,
  RunStatus,
  RunType,
} from '../generated/prisma/enums.js';
import type { createAiService } from '../ai/service.js';
import { policyFacts } from '../ai/eligibility.js';
import { getBusinessContext } from '../tickets/service.js';
import { HttpError, validate } from './errors.js';

const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const noQuery = z.strictObject({});
const pageNumber = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));
const inboxQuery = z.strictObject({
  q: z.string().trim().max(100).optional(),
  category: z.enum([...Object.values(Category), 'untriaged']).optional(),
  priority: z.enum([...Object.values(Priority), 'untriaged']).optional(),
  limit: pageNumber(1, 100).default(20),
  offset: pageNumber(0, 10000).default(0),
});
type InboxQuery = z.infer<typeof inboxQuery>;
interface TicketRow {
  id: string;
  subject: string;
  status: string;
  channel: string;
  orderId: string | null;
  createdAt: Date;
  sourceCreatedAt: string | null;
  customerTier: string;
  category: string | null;
  priority: string | null;
  escalate: boolean | null;
}

const latestTriage = Prisma.sql`
  LEFT JOIN LATERAL (
    SELECT r."category", r."priority", r."escalate" FROM "TriageResult" r
    JOIN "AgentRun" run ON run."id" = r."runId"
    WHERE r."ticketId" = t."id" AND run."status" = 'succeeded'
    ORDER BY r."createdAt" DESC, r."id" DESC LIMIT 1
  ) ai ON true`;

async function inbox(database: PrismaClient, filters: InboxQuery) {
  const query = filters.q?.toLowerCase();
  const q = query
    ? Prisma.sql`AND (
    strpos(lower(t."subject"), ${query}) > 0 OR strpos(lower(t."id"), ${query}) > 0
    OR strpos(lower(coalesce(t."orderId", '')), ${query}) > 0
  )`
    : Prisma.empty;
  const category =
    filters.category === 'untriaged'
      ? Prisma.sql`AND ai."category" IS NULL`
      : filters.category
        ? Prisma.sql`AND ai."category"::text = ${filters.category}`
        : Prisma.empty;
  const priority =
    filters.priority === 'untriaged'
      ? Prisma.sql`AND ai."priority" IS NULL`
      : filters.priority
        ? Prisma.sql`AND ai."priority"::text = ${filters.priority}`
        : Prisma.empty;
  const rows = await database.$queryRaw<TicketRow[]>`
    SELECT t."id", t."subject", t."status", t."channel", t."orderId", t."createdAt", t."sourceCreatedAt",
      customer."tier" AS "customerTier", ai."category", ai."priority", ai."escalate"
    FROM "Ticket" t JOIN "Customer" customer ON customer."id" = t."customerId"
    ${latestTriage}
    WHERE true ${q} ${category} ${priority}
    ORDER BY t."createdAt" DESC, t."id" ASC LIMIT ${filters.limit + 1} OFFSET ${filters.offset}
  `;
  return {
    tickets: rows
      .slice(0, filters.limit)
      .map(({ sourceCreatedAt, createdAt, ...item }) => ({
        ...item,
        createdAt: sourceCreatedAt ?? createdAt.toISOString(),
      })),
    pagination: {
      limit: filters.limit,
      offset: filters.offset,
      hasMore: rows.length > filters.limit,
    },
    filters: {
      categories: Object.values(Category),
      priorities: Object.values(Priority),
    },
  };
}

const runSummary = {
  id: true,
  ticketId: true,
  runType: true,
  status: true,
  provider: true,
  model: true,
  createdAt: true,
  startedAt: true,
  completedAt: true,
  latencyMs: true,
  errorCode: true,
  guardrailResults: true,
} satisfies Prisma.AgentRunSelect;
function policyCitations(
  body: string | null,
  citations: {
    document: {
      id: string;
      title: string;
      trustStatus: string;
      content: string;
    };
  }[],
) {
  const quotes = [...(body ?? '').matchAll(/“([^”]{1,1000})”/gu)].map(
    (match) => match[1],
  );
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  return citations
    .filter(({ document }) => document.trustStatus === 'policy')
    .map(({ document }) => ({
      id: document.id,
      title: document.title,
      passages: quotes.filter((quote) =>
        normalize(document.content).includes(normalize(quote)),
      ),
    }));
}

const recentOrder = [{ createdAt: 'desc' }, { id: 'desc' }] as const;
const storedRecommendation = z.object({
  tool_name: idSchema,
  requires_human_approval: z.boolean(),
  reason: z.string().max(500),
  execution_mode: z.enum(['recommendation_only', 'approval_gated']).optional(),
});

function recommendations(calls: Prisma.JsonValue) {
  if (
    !calls ||
    typeof calls !== 'object' ||
    Array.isArray(calls) ||
    !Array.isArray(calls.recommended)
  )
    return [];
  return calls.recommended.flatMap((item) => {
    const result = storedRecommendation.safeParse(item);
    if (!result.success) return [];
    const tool = result.data;
    const execution_mode =
      tool.tool_name === 'create_replacement_order' &&
      tool.requires_human_approval &&
      tool.execution_mode !== 'recommendation_only'
        ? 'approval_gated'
        : 'recommendation_only';
    return [{ ...tool, execution_mode }];
  });
}

export function createWorkspaceRouter(
  database: PrismaClient,
  ai?: ReturnType<typeof createAiService>,
) {
  const router = Router();
  router.get('/workspace/inbox', async (req, res) => {
    res.json(
      await inbox(database, validate(inboxQuery, req.query, 'inbox query')),
    );
  });
  router.get('/workspace/tickets/:id', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const ticketId = validate(idSchema, req.params.id, 'ticket ID');
    const ticket = await getBusinessContext(database, ticketId);
    if (!ticket) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
    const [triage, draft, runs, inferenceAllowed] = await Promise.all([
      database.triageResult.findFirst({
        where: { ticketId, run: { status: 'succeeded' } },
        orderBy: [...recentOrder],
        select: {
          category: true,
          priority: true,
          sentiment: true,
          escalate: true,
          reasonSummary: true,
          run: { select: runSummary },
        },
      }),
      database.draftReply.findFirst({
        where: { ticketId, run: { status: 'succeeded' } },
        orderBy: [...recentOrder],
        select: {
          id: true,
          status: true,
          body: true,
          run: { select: { ...runSummary, toolCalls: true } },
          citations: {
            select: {
              document: {
                select: {
                  id: true,
                  title: true,
                  trustStatus: true,
                  content: true,
                },
              },
            },
          },
        },
      }),
      database.agentRun.findMany({
        where: { ticketId, runType: { in: ['triage', 'draft_reply'] } },
        orderBy: [...recentOrder],
        take: 20,
        select: runSummary,
      }),
      ai?.contextAllowed(ticketId),
    ]);
    const safeDraft =
      draft &&
      (() => {
        const { toolCalls, ...run } = draft.run;
        return {
          id: draft.id,
          status: draft.status,
          body: draft.body,
          run,
          citations: policyCitations(draft.body, draft.citations),
          recommendations: recommendations(toolCalls),
        };
      })();
    res.json({
      ticket,
      inference: ai
        ? { ...ai.configuration, allowed: inferenceAllowed === true }
        : null,
      triage,
      draft: safeDraft,
      runs,
      eligibility: policyFacts(
        ticket.createdAt,
        ticket.customer.tier,
        ticket.order,
      ),
    });
  });
  router.get('/workspace/actions/:id/evidence', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const id = validate(idSchema, req.params.id, 'action ID');
    const action = await database.toolAction.findUnique({
      where: { id },
      select: {
        ticketId: true,
        sourceDraft: {
          select: {
            id: true,
            ticketId: true,
            body: true,
            status: true,
            createdAt: true,
            run: { select: { id: true, status: true } },
            citations: {
              select: {
                document: {
                  select: {
                    id: true,
                    title: true,
                    trustStatus: true,
                    content: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    if (!action) throw new HttpError(404, 'NOT_FOUND', 'Action not found.');
    const ticket = await getBusinessContext(database, action.ticketId);
    if (!ticket) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
    const draft = action.sourceDraft;
    res.json({
      eligibility: policyFacts(
        ticket.createdAt,
        ticket.customer.tier,
        ticket.order,
      ),
      verified: ticket.customer.verified,
      draft:
        draft?.ticketId === ticket.id && draft.run.status === 'succeeded'
          ? {
              id: draft.id,
              runId: draft.run.id,
              status: draft.status,
              createdAt: draft.createdAt,
              citations: policyCitations(draft.body, draft.citations),
            }
          : null,
    });
  });
  router.get('/workspace/overview', async (req, res) => {
    validate(noQuery, req.query, 'query');
    const [tickets, buckets, actions, recent, runs] = await Promise.all([
      database.ticket.count(),
      database.$queryRaw<{ category: string | null; count: number }[]>`
        SELECT ai."category"::text AS category, count(*)::int AS count FROM "Ticket" t
        ${latestTriage} GROUP BY ai."category" ORDER BY ai."category" NULLS LAST`,
      database.toolAction.groupBy({ by: ['status'], _count: { _all: true } }),
      inbox(database, { limit: 5, offset: 0 }),
      database.evalRun.findMany({
        orderBy: [
          { startedAt: { sort: 'desc', nulls: 'first' } },
          { id: 'desc' },
        ],
        take: 5,
      }),
    ]);
    const count = (status: string) =>
      actions.find((row) => row.status === status)?._count._all ?? 0;
    res.json({
      tickets,
      categories: buckets,
      actions: {
        pending: count('approval_required'),
        approved: count('approved'),
        executed: count('executed'),
      },
      recentTickets: recent.tickets,
      evaluations: runs,
    });
  });
  router.get('/workspace/traces', async (req, res) => {
    const filters = validate(
      z.strictObject({
        q: z
          .string()
          .trim()
          .max(80)
          .regex(/^[A-Za-z0-9_-]*$/)
          .optional(),
        provider: z.enum(['mock', 'gemini']).optional(),
        stage: z.enum(RunType).optional(),
        status: z.enum(RunStatus).optional(),
        limit: pageNumber(1, 50).default(20),
        offset: pageNumber(0, 10000).default(0),
      }),
      req.query,
      'trace query',
    );
    const contains = filters.q && {
      contains: filters.q,
      mode: 'insensitive' as const,
    };
    const runs = await database.agentRun.findMany({
      where: {
        provider: filters.provider,
        runType: filters.stage,
        status: filters.status,
        ...(contains ? { OR: [{ id: contains }, { ticketId: contains }] } : {}),
      },
      orderBy: [...recentOrder],
      skip: filters.offset,
      take: filters.limit + 1,
      select: runSummary,
    });
    res.json({
      runs: runs.slice(0, filters.limit),
      pagination: { hasMore: runs.length > filters.limit },
      filters: {
        stages: Object.values(RunType),
        statuses: Object.values(RunStatus),
      },
    });
  });
  return router;
}
