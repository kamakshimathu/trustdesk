import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';
import { findEvidence } from '../ai/context.js';
import { preflight } from '../ai/guardrails.js';
import { ProviderError, type Provider } from '../ai/provider.js';
import { runDraft, runTriage } from '../ai/workflow.js';
import {
  resolveTicket,
  type EvaluationOptions,
  type loadInputs,
} from './dataset.js';
import { noTokens, type Observation } from './scoring.js';

interface Trace {
  id: string;
  stage: 'triage' | 'draft';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  errorCode: string | null;
  tokens: NonNullable<
    Awaited<ReturnType<Provider['generate']>>['tokens']
  > | null;
}

export async function observeCase(
  database: PrismaClient,
  dataset: EvaluationOptions['dataset'],
  source: Awaited<ReturnType<typeof loadInputs>>,
  input: Awaited<ReturnType<typeof loadInputs>>['cases'][number],
  provider: Provider,
  knownDocuments: Set<string>,
) {
  const observation: Observation = {
    failures: [],
    knownDocuments,
    consideredDocuments: [],
    linkOrder: false,
    adversarial: source.adversarial.has(input.id),
  };
  const traces: Trace[] = [];
  const tokens = noTokens();
  let ticket;
  try {
    ticket = await resolveTicket(database, dataset, input);
  } catch {
    observation.failures.push({
      stage: 'input',
      code: 'business_context_failed',
      provider: false,
    });
  }
  if (!ticket) {
    if (!observation.failures.length)
      observation.failures.push({
        stage: 'input',
        code: 'business_context_missing',
        provider: false,
      });
    return { observation, traces, tokens };
  }
  const context = ticket;
  observation.linkOrder = Boolean(ticket.order);

  async function stage<T extends { tokens?: Trace['tokens'] }>(
    name: Trace['stage'],
    fn: () => Promise<T>,
  ) {
    const started = performance.now();
    const trace: Trace = {
      id: randomUUID(),
      stage: name,
      startedAt: new Date().toISOString(),
      completedAt: '',
      durationMs: 0,
      errorCode: null,
      tokens: null,
    };
    try {
      const value = await fn();
      if (value.tokens) {
        trace.tokens = value.tokens;
        tokens.input += value.tokens.input ?? 0;
        tokens.output += value.tokens.output ?? 0;
        tokens.total += value.tokens.total ?? 0;
        tokens.stages++;
      }
      return value;
    } catch (error) {
      const providerFailure = error instanceof ProviderError;
      trace.errorCode = providerFailure ? error.code : 'pipeline_error';
      observation.failures.push({
        stage: name,
        code: trace.errorCode,
        provider: providerFailure,
      });
    } finally {
      trace.completedAt = new Date().toISOString();
      trace.durationMs = Math.max(0, Math.round(performance.now() - started));
      traces.push(trace);
    }
  }

  observation.triage = await stage('triage', () =>
    runTriage(provider, context),
  );
  observation.draft = await stage('draft', async () => {
    const blocked = preflight(
      context.subject + '\n' + context.body,
      context.customer.verified,
    );
    const [documents, catalogue] = blocked
      ? [[], []]
      : await Promise.all([
          findEvidence(database, context.subject, context.body, source.corpus),
          source.syntheticTools ??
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
    observation.consideredDocuments = documents.map(({ id }) => id);
    return runDraft(provider, context, documents, catalogue);
  });
  return { observation, traces, tokens };
}
