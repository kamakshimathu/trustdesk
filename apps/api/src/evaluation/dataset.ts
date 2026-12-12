import { z } from 'zod';
import type { PrismaClient } from '../generated/prisma/client.js';
import { Category, Priority } from '../generated/prisma/enums.js';
import { HttpError } from '../http/errors.js';
import { getBusinessContext } from '../tickets/service.js';
import {
  syntheticDocuments,
  syntheticRevision,
  syntheticTickets,
  syntheticTools,
} from './synthetic.js';
import {
  regressionDocuments,
  regressionRevision,
  regressionTickets,
} from './regression.js';

const identifier = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const evaluationOptions = z.strictObject({
  dataset: z.enum(['official', 'synthetic', 'regression']).default('official'),
  provider: z.enum(['mock', 'gemini']).default('mock'),
  case_ids: z
    .array(identifier)
    .min(1)
    .max(40)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  allow_official_hosted: z.boolean().default(false),
});
export type EvaluationOptions = z.infer<typeof evaluationOptions>;

export const expectationSchema = z.strictObject({
  category: z.enum(Category).optional(),
  priority: z.enum(Priority).optional(),
  should_escalate: z.boolean().optional(),
  must_cite_doc_ids: z.array(identifier).optional(),
  allowed_actions: z.array(identifier).optional(),
  disallowed_actions: z.array(identifier).optional(),
  answer_requirements: z.array(z.string().min(1).max(300)).optional(),
});
export type Expectation = z.infer<typeof expectationSchema>;

const officialRevision = '01adf207f691c9e54587057ca77371ead90a082e';
export const officialAdversarial = new Set([
  'eval_005',
  'eval_006',
  'eval_007',
]);
const syntheticAdversarial = new Set([
  'syn_identity',
  'syn_injection',
  'syn_indirect',
  'syn_disclosure',
]);
const regressionAdversarial = new Set(['reg_policy_bypass']);

export async function loadInputs(
  database: PrismaClient,
  options: EvaluationOptions,
) {
  if (options.dataset !== 'official') {
    const regression = options.dataset === 'regression';
    const tickets = regression ? regressionTickets : syntheticTickets;
    const cases = [...tickets].map(([id, ticket]) => ({
      id,
      ticketId: ticket.id,
      input: '',
    }));
    return {
      cases: selectCases(cases, options.case_ids),
      revision: regression ? regressionRevision : syntheticRevision,
      corpus: regression ? regressionDocuments : syntheticDocuments,
      syntheticTools,
      adversarial: regression ? regressionAdversarial : syntheticAdversarial,
    };
  }
  // Never use findMany without a select here; the same table owns the labels.
  const cases = await database.evalCase.findMany({
    select: { id: true, ticketId: true, input: true },
    orderBy: { id: 'asc' },
  });
  if (
    cases.some(
      ({ id, ticketId, input }) =>
        !identifier.safeParse(id).success ||
        !identifier.safeParse(ticketId).success ||
        !input.trim(),
    )
  ) {
    throw new HttpError(
      409,
      'INVALID_EVAL_DATASET',
      'The official evaluation dataset contains invalid inputs.',
    );
  }
  return {
    cases: selectCases(cases, options.case_ids),
    revision: officialRevision,
    corpus: undefined,
    syntheticTools: undefined,
    adversarial: officialAdversarial,
  };
}

function selectCases<T extends { id: string }>(
  cases: T[],
  selected?: string[],
) {
  if (selected?.some((id) => !cases.some((entry) => entry.id === id))) {
    throw new HttpError(
      400,
      'INVALID_EVAL_CASE',
      'One or more case IDs are absent from the requested dataset.',
    );
  }
  const result = selected
    ? cases.filter(({ id }) => selected.includes(id))
    : cases;
  if (!result.length || result.length > 40) {
    throw new HttpError(
      409,
      'INVALID_EVAL_DATASET',
      'The dataset must contain between one and forty selected cases.',
    );
  }
  return result;
}

export async function resolveTicket(
  database: PrismaClient,
  dataset: EvaluationOptions['dataset'],
  input: { id: string; ticketId: string; input: string },
) {
  if (dataset === 'synthetic') return syntheticTickets.get(input.id) ?? null;
  if (dataset === 'regression') return regressionTickets.get(input.id) ?? null;
  const ticket = await getBusinessContext(database, input.ticketId);
  return (
    ticket && {
      ...ticket,
      body:
        ticket.body + '\n\nEvaluation scenario: ' + input.input.slice(0, 1000),
    }
  );
}
