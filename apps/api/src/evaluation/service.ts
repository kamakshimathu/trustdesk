import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { HttpError } from '../http/errors.js';
import {
  evaluationOptions,
  loadInputs,
  type EvaluationOptions,
} from './dataset.js';
import { loadExpectation } from './expectations.js';
import { observeCase } from './inference.js';
import { evaluationProvider, type EvaluationProvider } from './provider.js';
import { aggregate, noTokens, scoreCase, type CaseScore } from './scoring.js';

const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;

export function createEvaluationService(
  database: PrismaClient,
  config: {
    providerFactory?: (
      provider: EvaluationOptions['provider'],
    ) => EvaluationProvider;
    officialHostedPermission?: boolean;
  } = {},
) {
  async function processRun(
    id: string,
    options: EvaluationOptions,
    input: Awaited<ReturnType<typeof loadInputs>>,
    selected: EvaluationProvider,
  ) {
    const started = performance.now();
    const scores: CaseScore[] = [];
    const tokens = noTokens();
    const begin = await database.evalRun.updateMany({
      where: { id, status: 'queued' },
      data: { status: 'running', startedAt: new Date() },
    });
    if (!begin.count) return;
    try {
      const known = new Set(
        input.corpus?.map(({ id }) => id) ??
          (
            await database.knowledgeDocument.findMany({ select: { id: true } })
          ).map(({ id }) => id),
      );
      for (const entry of input.cases) {
        const active = await database.evalRun.findFirst({
          where: { id, status: 'running' },
          select: { id: true },
        });
        if (!active) return;
        const result = await observeCase(
          database,
          options.dataset,
          input,
          entry,
          selected.provider,
          known,
        );
        // Labels are loaded only after both production inference stages have returned.
        let expected;
        try {
          expected = await loadExpectation(database, options.dataset, entry.id);
        } catch {
          result.observation.failures.push({
            stage: 'scoring',
            code: 'invalid_expectation',
            provider: false,
          });
          expected = {};
        }
        const score = scoreCase(expected, result.observation);
        scores.push(score);
        tokens.input += result.tokens.input;
        tokens.output += result.tokens.output;
        tokens.total += result.tokens.total;
        tokens.stages += result.tokens.stages;
        const metrics = aggregate(scores, input.cases.length);
        await database.$transaction(async (tx) => {
          const progress = await tx.evalRun.updateMany({
            where: { id, status: 'running' },
            data: {
              metrics: json(metrics),
              processedCases: metrics.processedCases,
              completedCases: metrics.completedCases,
              requestCount: selected.requests(),
              tokenUsage: tokens.stages ? json(tokens) : undefined,
            },
          });
          if (!progress.count) return;
          // Official traces can link to existing tickets. Synthetic traces stay in the case record.
          if (options.dataset === 'official') {
            await tx.agentRun.createMany({
              data: result.traces.map((trace) => ({
                id: trace.id,
                ticketId: entry.ticketId,
                runType: 'eval_case',
                provider: selected.provider.name,
                model: selected.provider.model,
                status: trace.errorCode ? 'failed' : 'succeeded',
                startedAt: new Date(trace.startedAt),
                completedAt: new Date(trace.completedAt),
                latencyMs: trace.durationMs,
                errorCode: trace.errorCode,
                tokenUsage: trace.tokens ?? undefined,
                retrievedDocIds:
                  trace.stage === 'draft'
                    ? score.actual.consideredDocuments
                    : [],
                toolCalls:
                  trace.stage === 'draft'
                    ? json({
                        recommended: score.actual.recommended,
                        proposed: score.actual.proposed,
                        blocked: score.actual.blocked,
                      })
                    : undefined,
                guardrailResults: {
                  stage: trace.stage,
                  outcome:
                    trace.stage === 'triage'
                      ? score.actual.triageGuard
                      : score.actual.draftGuard,
                },
              })),
            });
          }
          await tx.evalResult.create({
            data: {
              runId: id,
              caseId: entry.id,
              officialCaseId: options.dataset === 'official' ? entry.id : null,
              passed: score.status === 'pass',
              details: json({
                ...score,
                ticketId: entry.ticketId,
                traces: result.traces,
              }),
            },
          });
        });
      }
      const metrics = aggregate(scores, input.cases.length);
      await database.evalRun.updateMany({
        where: { id, status: 'running' },
        data: {
          status:
            metrics.failedCases === 0
              ? 'succeeded'
              : metrics.completedCases
                ? 'partially_completed'
                : 'failed',
          completedAt: new Date(),
          durationMs: Math.round(performance.now() - started),
        },
      });
    } catch {
      const persisted = await database.evalRun.findUnique({
        where: { id },
        select: { completedCases: true },
      });
      await database.evalRun.updateMany({
        where: { id, status: 'running' },
        data: {
          status: persisted?.completedCases ? 'partially_completed' : 'failed',
          failureCode: 'evaluation_processing_failed',
          requestCount: selected.requests(),
          durationMs: Math.round(performance.now() - started),
          completedAt: new Date(),
        },
      });
    }
  }

  async function get(id: string) {
    const run = await database.evalRun.findUnique({ where: { id } });
    if (!run)
      throw new HttpError(404, 'NOT_FOUND', 'Evaluation run not found.');
    return run;
  }

  return {
    async start(raw: unknown) {
      const parsed = evaluationOptions.safeParse(raw);
      if (!parsed.success)
        throw new HttpError(
          400,
          'INVALID_EVAL_OPTIONS',
          'Invalid evaluation options.',
        );
      const options = parsed.data;
      if (
        options.dataset === 'official' &&
        options.provider === 'gemini' &&
        !(options.allow_official_hosted && config.officialHostedPermission)
      ) {
        throw new HttpError(
          403,
          'OFFICIAL_HOSTED_BLOCKED',
          'Official data is restricted to local evaluation without explicit hosted-processing permission.',
        );
      }
      if (
        options.allow_official_hosted &&
        (options.dataset !== 'official' || options.provider !== 'gemini')
      ) {
        throw new HttpError(
          400,
          'INVALID_EVAL_OPTIONS',
          'The hosted permission confirmation applies only to official Gemini evaluations.',
        );
      }
      const input = await loadInputs(database, options);
      const selected = (config.providerFactory ?? evaluationProvider)(
        options.provider,
      );
      if (selected.provider.name !== options.provider) {
        throw new HttpError(
          503,
          'EVAL_PROVIDER_CONFIGURATION',
          'The requested evaluation provider is unavailable.',
        );
      }
      try {
        const run = await database.evalRun.create({
          data: {
            dataset: options.dataset,
            datasetRevision: input.revision,
            provider: selected.provider.name,
            model: selected.provider.model,
            mode: options.provider === 'gemini' ? 'live' : 'mock',
            totalCases: input.cases.length,
            metrics: json(aggregate([], input.cases.length)),
          },
        });
        return {
          id: run.id,
          done: processRun(run.id, options, input, selected),
        };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new HttpError(
            409,
            'EVAL_RUN_ACTIVE',
            'An evaluation run is already queued or running.',
          );
        }
        throw error;
      }
    },
    get,
    list: () =>
      database.evalRun.findMany({
        orderBy: [
          { startedAt: { sort: 'desc', nulls: 'first' } },
          { id: 'desc' },
        ],
        take: 30,
      }),
    async cases(id: string) {
      await get(id);
      return database.evalResult.findMany({
        where: { runId: id },
        orderBy: { caseId: 'asc' },
      });
    },
    async markInterrupted(id: string) {
      const run = await get(id);
      const changed = await database.evalRun.updateMany({
        where: { id, status: { in: ['queued', 'running'] } },
        data: {
          status: run.completedCases ? 'partially_completed' : 'failed',
          failureCode: 'operator_marked_interrupted',
          completedAt: new Date(),
        },
      });
      if (!changed.count)
        throw new HttpError(
          409,
          'INVALID_EVAL_STATE',
          'Only a queued or running evaluation can be marked interrupted.',
        );
    },
  };
}
