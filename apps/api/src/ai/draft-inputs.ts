import type { PrismaClient } from '../generated/prisma/client.js';
import { findEvidence, type TicketContext } from './context.js';
import { preflight } from './guardrails.js';
import {
  isOfficialDocument,
  OFFICIAL_SOURCE_PREFIX,
} from '../knowledge/trust.js';
import type { SearchDocument } from '../knowledge/service.js';
import type { ToolFacts } from './recommendations.js';

export const safetySearch = {
  product_safety: 'product safety',
  identity_verification: 'identity verification',
} as const;

export async function draftInputs(
  database: PrismaClient,
  ticket: TicketContext,
  options: {
    corpus?: SearchDocument[];
    catalogue?: ToolFacts[];
    excludeOfficial?: boolean;
  } = {},
) {
  const guard = preflight(
    ticket.subject + '\n' + ticket.body,
    ticket.customer.verified,
  );
  const topic =
    guard === 'product_safety' || guard === 'identity_verification'
      ? safetySearch[guard]
      : null;
  const [documents, catalogue] = await Promise.all([
    topic
      ? findEvidence(database, topic, topic, options.corpus)
      : guard
        ? []
        : findEvidence(database, ticket.subject, ticket.body, options.corpus),
    options.catalogue ??
      database.toolDefinition.findMany({
        where: guard ? { name: 'escalate_to_human' } : undefined,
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
  return {
    documents: options.excludeOfficial
      ? documents.filter(
          ({ id, sourcePath }) =>
            !isOfficialDocument(id) &&
            !sourcePath.startsWith(OFFICIAL_SOURCE_PREFIX),
        )
      : documents,
    catalogue,
  };
}
