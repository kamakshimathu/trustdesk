import type { Category } from '../generated/prisma/enums.js';
import {
  authorisedEvidence,
  buildAiContext,
  type Evidence,
  type EvidenceDocument,
} from './context.js';
import { damage } from './guardrails.js';
import { duplicatePayment, stalledTracking } from './guidance.js';

export interface ToolFacts {
  name: string;
  allowedCategories: Category[];
  requiresHumanApproval: boolean;
  requiredFields: string[];
  riskLevel: string;
  maxAmountInr: number | null;
}

type RecommendationContext = ReturnType<typeof buildAiContext>;
export interface EvidenceChoice {
  doc_id: string;
  quote: string;
}

export type Recommendation = {
  tool_name: string;
  requires_human_approval: boolean;
  execution_mode: 'approval_gated' | 'recommendation_only';
  reason: string;
};

export function referral(tool: ToolFacts, reason: string): Recommendation {
  return {
    tool_name: tool.name,
    requires_human_approval: tool.requiresHumanApproval,
    execution_mode: 'recommendation_only',
    reason,
  };
}

export function toolMode(name: string): Recommendation['execution_mode'] {
  return name === 'create_replacement_order'
    ? 'approval_gated'
    : 'recommendation_only';
}

const negative =
  /\b(?:not|never|no|without|prohibit\w*|ineligible|unavailable|exclud\w*)\b/iu;

export const replacementEvidence = (quote: string) =>
  damage.test(quote) &&
  /\breturn\b/i.test(quote) &&
  /\b(?:may (?:offer|consider)\b.{0,45}\breplacement|replacement may be (?:offered|considered))\b/iu.test(
    quote,
  ) &&
  !negative.test(quote);

export const carrierEvidence = (quote: string) =>
  /\b(?:carrier|courier) investigation\b/i.test(quote) &&
  /\b(?:may|can|next step|eligible|should)\b/i.test(quote) &&
  !/\b(?:cannot|never|prohibit\w*|ineligible|unavailable)\b|\b(?:may|can|should) not\b/i.test(
    quote,
  );

export const billingEvidence = (quote: string) =>
  /\b(?:refund review|billing investigation|billing desk.{0,35}investigat\w*)\b/i.test(
    quote,
  ) &&
  !/\b(?:cannot|never|prohibit\w*|ineligible|unavailable)\b|\b(?:may|can|should|do) not\b.{0,18}\b(?:review|investigate|start)\b/i.test(
    quote,
  );

const numbers = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];
function workdayNumbers(text: string) {
  return [
    ...text.matchAll(
      /\b(\d{1,2}|zero|one|two|three|four|five|six|seven|eight|nine|ten)(?:\s+or more)?\s+(?:business|working)\s+days?\b/gi,
    ),
  ].map(([, value]) =>
    /^\d/.test(value) ? Number(value) : numbers.indexOf(value.toLowerCase()),
  );
}

export function chooseRecommendation(
  tool: ToolFacts,
  category: Category,
  context: RecommendationContext,
  choices: EvidenceChoice[],
  evidence: Evidence[],
  policyDocuments: EvidenceDocument[],
): Recommendation | undefined {
  if (!tool.allowedCategories.includes(category)) return;
  const text = context.ticket.subject + '\n' + context.ticket.message;
  if (tool.name === 'escalate_to_human')
    return referral(tool, 'A specialist can review the request.');
  if (
    tool.name === 'create_replacement_order' &&
    category === 'refund' &&
    tool.requiresHumanApproval &&
    context.eligibility.returns.status === 'eligible' &&
    damage.test(text) &&
    choices.some(({ quote }) => replacementEvidence(quote))
  ) {
    return {
      ...referral(
        tool,
        'The reported damage and historical return window support review.',
      ),
      execution_mode: 'approval_gated',
    };
  }
  function policyFor(matches: (quote: string) => boolean) {
    const citedIds = new Set(
      choices.filter(({ quote }) => matches(quote)).map(({ doc_id }) => doc_id),
    );
    return authorisedEvidence(policyDocuments)
      .filter(
        ({ id }) => citedIds.has(id) && evidence.some((doc) => doc.id === id),
      )
      .flatMap(({ statements }) => statements);
  }
  if (
    tool.name === 'start_refund_review' &&
    category === 'billing' &&
    tool.requiresHumanApproval &&
    context.order?.paymentStatus === 'paid' &&
    duplicatePayment(text)
  ) {
    if (policyFor(billingEvidence).some(duplicatePayment)) {
      return referral(
        tool,
        'A reported duplicate payment on a linked paid order warrants review.',
      );
    }
    return;
  }
  if (
    tool.name === 'open_carrier_investigation' &&
    category === 'shipping' &&
    ['in_transit', 'shipped'].includes(context.order?.status ?? '') &&
    stalledTracking(text)
  ) {
    // Read all applicable statements from the cited, authorised policy, even if the draft quotes only one.
    const authority = policyFor(carrierEvidence).filter(
      (line) => carrierEvidence(line) && stalledTracking(line),
    );
    if (!authority.length) return;
    const minimum = Math.max(0, ...authority.flatMap(workdayNumbers));
    const observed = Math.max(0, ...workdayNumbers(context.ticket.message));
    if (observed < minimum) return;
    return referral(
      tool,
      'The reported tracking stall on an in-transit order warrants carrier review.',
    );
  }
}
