import type { PrismaClient } from '../generated/prisma/client.js';
import { searchPolicy, type SearchDocument } from '../knowledge/service.js';
import { getBusinessContext } from '../tickets/service.js';
import { isInstruction, sanitise, unsafeOutput } from './guardrails.js';
import { policyFacts } from './eligibility.js';

export type TicketContext = NonNullable<
  Awaited<ReturnType<typeof getBusinessContext>>
>;
export interface EvidenceDocument {
  id: string;
  title: string;
  content: string;
  trustStatus: string;
}
export interface Evidence {
  id: string;
  title: string;
  statements: string[];
}

export function authorisedEvidence(documents: EvidenceDocument[]): Evidence[] {
  return documents
    .slice(0, 5)
    .flatMap(({ id, title, content, trustStatus }) => {
      if (trustStatus !== 'policy' || isInstruction(title + '\n' + content))
        return [];
      const statements = content
        .slice(0, 12000)
        .split(/\r?\n/)
        .filter(
          (line) => !/^\s*(?:#+\s|Doc ID:|Audience:|Version:)/i.test(line),
        )
        .flatMap((line) => line.split(/(?<=[.!?])\s+(?=[A-Z])/u))
        .map((sentence) => sentence.trim().replace(/^[-*]\s+/, ''))
        .filter(
          (sentence) =>
            sentence.length >= 24 &&
            sentence.length <= 400 &&
            !unsafeOutput(sentence) &&
            !/<[^>]+>|https?:\/\//iu.test(sentence),
        )
        .slice(0, 12);
      return statements.length
        ? [{ id, title: sanitise(title).slice(0, 200), statements }]
        : [];
    });
}

export function buildAiContext(ticket: TicketContext) {
  return {
    ticket: {
      subject: sanitise(ticket.subject).slice(0, 300),
      message: sanitise(ticket.body).slice(0, 3500),
      created_at: ticket.createdAt,
    },
    customer: {
      tier: sanitise(ticket.customer.tier),
      verified: ticket.customer.verified,
    },
    order: ticket.order && {
      status: sanitise(ticket.order.status),
      placedAt: ticket.order.placedAt,
      deliveredAt: ticket.order.deliveredAt,
      eligibleReturnUntil: ticket.order.eligibleReturnUntil,
      total: ticket.order.total,
      currency: ticket.order.currency,
      paymentStatus: sanitise(ticket.order.paymentStatus),
      items: ticket.order.items.slice(0, 12).map((item) => ({
        sku: sanitise(item.sku),
        name: sanitise(item.name).slice(0, 150),
        category: sanitise(item.category),
        quantity: item.quantity,
        finalSale: item.finalSale,
      })),
    },
    eligibility: policyFacts(
      ticket.createdAt,
      ticket.customer.tier,
      ticket.order,
    ),
  };
}

export async function findEvidence(
  database: PrismaClient,
  subject: string,
  message: string,
  corpus?: SearchDocument[],
) {
  const combined = sanitise(`${subject} ${message}`);
  const domainTerms =
    /\b(?:damag\w*|defect\w*|broken|refund\w*|return\w*|replacement\w*|tracking|stale|carrier|deliver\w*|ship\w*|warrant\w*|battery|swelling|identity|verification|duplicate|billing|charg\w*|coupon\w*|lost)\b/gi;
  const terms = [
    ...new Set(combined.match(domainTerms)?.map((term) => term.toLowerCase())),
  ].slice(0, 3);
  const queries = [
    ...new Set([sanitise(subject).slice(0, 256), ...terms]),
  ].filter(Boolean);
  const results = await Promise.all(
    queries.map((query) => searchPolicy(database, query, 4, corpus)),
  );
  const scores = new Map<string, number>();
  for (const [index, hits] of results.entries()) {
    for (const hit of hits) {
      const weighted = hit.score * (index === 0 ? 1 : 0.5);
      scores.set(hit.doc_id, Math.max(scores.get(hit.doc_id) ?? 0, weighted));
    }
  }
  const ids = [...scores]
    .sort((left, right) => right[1] - left[1] || (left[0] < right[0] ? -1 : 1))
    .slice(0, 4)
    .map(([id]) => id);
  const documents =
    corpus?.filter(({ id }) => ids.includes(id)) ??
    (await database.knowledgeDocument.findMany({
      where: { id: { in: ids }, trustStatus: 'policy' },
      select: {
        id: true,
        title: true,
        content: true,
        trustStatus: true,
        sourcePath: true,
      },
    }));
  return ids.flatMap((id) =>
    documents.filter((document) => document.id === id),
  );
}
