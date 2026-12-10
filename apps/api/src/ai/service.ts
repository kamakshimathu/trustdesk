import type { PrismaClient } from '../generated/prisma/client.js';
import { getBusinessContext } from '../tickets/service.js';
import { findEvidence } from './context.js';
import { preflight } from './guardrails.js';
import { ProviderError, type Provider } from './provider.js';
import { runDraft, runTriage, safeDraft } from './workflow.js';

export function createAiService(
  database: PrismaClient,
  provider: Provider,
  allowHostedContext = false,
) {
  async function contextAllowed(ticketId: string) {
    if (provider.name !== 'gemini') return true;
    if (!allowHostedContext) return false;
    // The official seed records source timestamp text. Imported tickets stay local.
    const provenance = await database.ticket.findUnique({
      where: { id: ticketId },
      select: { sourceCreatedAt: true },
    });
    return provenance?.sourceCreatedAt === null;
  }

  async function start(
    ticketId: string,
    actorId: string,
    runType: 'triage' | 'draft_reply',
  ) {
    return database.agentRun.create({
      data: {
        ticketId,
        actorId,
        runType,
        status: 'running',
        provider: provider.name,
        model: provider.model,
        startedAt: new Date(),
      },
    });
  }

  function completion(started: number) {
    return {
      completedAt: new Date(),
      latencyMs: Math.max(0, Math.round(performance.now() - started)),
    };
  }

  return {
    async triage(ticketId: string, actorId: string, signal?: AbortSignal) {
      const ticket = await getBusinessContext(database, ticketId);
      if (!ticket) return null;
      const run = await start(ticketId, actorId, 'triage');
      const started = performance.now();
      try {
        if (!(await contextAllowed(ticketId)))
          throw new ProviderError('refused');
        const { result, guard, tokens } = await runTriage(
          provider,
          ticket,
          signal,
        );
        await database.$transaction([
          database.triageResult.create({
            data: {
              ticketId,
              runId: run.id,
              category: result.category,
              priority: result.priority,
              sentiment: result.sentiment,
              escalate: result.should_escalate,
              reasonSummary: result.reason_summary,
            },
          }),
          database.agentRun.update({
            where: { id: run.id },
            data: {
              ...completion(started),
              status: 'succeeded',
              guardrailResults: { outcome: guard },
              tokenUsage: tokens,
            },
          }),
        ]);
        return {
          status: 200,
          payload: { ...result, ticket_id: ticketId, run_id: run.id },
        };
      } catch (error) {
        const code =
          error instanceof ProviderError ? error.code : 'internal_error';
        await database.agentRun.update({
          where: { id: run.id },
          data: {
            ...completion(started),
            status: 'failed',
            errorCode: code,
            guardrailResults: { outcome: 'escalated' },
          },
        });
        return failure(code, run.id);
      }
    },

    async draft(ticketId: string, actorId: string, signal?: AbortSignal) {
      const ticket = await getBusinessContext(database, ticketId);
      if (!ticket) return null;
      const run = await start(ticketId, actorId, 'draft_reply');
      const started = performance.now();
      let retrieved: string[] = [];
      let result: Awaited<ReturnType<typeof runDraft>>;
      let code: string | undefined;
      try {
        if (!(await contextAllowed(ticketId)))
          throw new ProviderError('refused');
        const blocked = preflight(
          ticket.subject + '\n' + ticket.body,
          ticket.customer.verified,
        );
        const [documents, catalogue] = blocked
          ? [[], []]
          : await Promise.all([
              findEvidence(database, ticket.subject, ticket.body),
              database.toolDefinition.findMany({
                select: {
                  name: true,
                  allowedCategories: true,
                  requiresHumanApproval: true,
                  requiredFields: true,
                  riskLevel: true,
                  maxAmountInr: true,
                },
                orderBy: { name: 'asc' },
              }),
            ]);
        const eligible =
          provider.name === 'gemini'
            ? documents.filter(
                ({ sourcePath }) =>
                  !sourcePath.startsWith('data/knowledge_base/'),
              )
            : documents;
        retrieved = eligible.map(({ id }) => id);
        result = await runDraft(provider, ticket, eligible, catalogue, signal);
      } catch (error) {
        code = error instanceof ProviderError ? error.code : 'internal_error';
        result = safeDraft('escalated', 'generation_failed', retrieved);
      }
      let saved;
      try {
        [saved] = await database.$transaction([
          database.draftReply.create({
            data: {
              ticketId,
              runId: run.id,
              status: result.status,
              body: result.body,
              citations: {
                create: result.citations.map((id) => ({ documentId: id })),
              },
            },
          }),
          database.agentRun.update({
            where: { id: run.id },
            data: {
              ...completion(started),
              status: code ? 'failed' : 'succeeded',
              retrievedDocIds: result.retrieved,
              toolCalls: {
                recommended: result.recommended_actions,
                blocked: result.blocked,
              },
              guardrailResults: { outcome: result.guard },
              errorCode: code,
              tokenUsage: result.tokens,
            },
          }),
        ]);
      } catch {
        await database.agentRun.update({
          where: { id: run.id },
          data: {
            ...completion(started),
            status: 'failed',
            errorCode: 'internal_error',
            guardrailResults: { outcome: 'escalated' },
          },
        });
        return failure('internal_error', run.id);
      }
      const payload = {
        run_id: run.id,
        ticket_id: ticketId,
        draft_id: saved.id,
        status: saved.status,
        body: saved.body,
        citations: result.citations,
        recommended_actions: result.recommended_actions,
      };
      return code ? failure(code, run.id, payload) : { status: 200, payload };
    },
  };
}

function failure(code: string, runId: string, draft?: object) {
  const status =
    code === 'timeout'
      ? 504
      : code === 'internal_error'
        ? 500
        : ['rate_limited', 'busy', 'refused', 'cancelled'].includes(code)
          ? 503
          : 502;
  return {
    status,
    payload: {
      ...draft,
      run_id: runId,
      should_escalate: true,
      error: {
        code: 'AI_' + code.toUpperCase(),
        message:
          'AI generation could not complete. Specialist review is required.',
      },
    },
  };
}
