import { damage } from './guardrails.js';
import type { Evidence } from './context.js';
import {
  duplicatePayment,
  highPriorityFor,
  requestedPolicyOnly,
  stalledTracking,
} from './guidance.js';
import {
  billingEvidence,
  carrierEvidence,
  replacementEvidence,
} from './recommendations.js';
import type {
  GenerationRequest,
  GenerationResult,
  Provider,
} from './provider.js';

export function mockTransport(
  respond: (
    request: GenerationRequest,
    signal?: AbortSignal,
  ) => GenerationResult | Promise<GenerationResult> = demoResponse,
): Provider {
  return {
    name: 'mock',
    model: 'trustdesk-mock-v2',
    async generate(request, signal) {
      return respond(request, signal);
    },
  };
}

function demoResponse({ context }: GenerationRequest) {
  const data = context as {
    ticket?: { subject: string; message: string };
    evidence?: Evidence[];
    order?: { items?: { finalSale: boolean }[] } | null;
    eligibility?: { returns?: { status?: string } };
  };
  const text =
    (data.ticket?.subject ?? '') + ' ' + (data.ticket?.message ?? '');
  const category =
    duplicatePayment(text) || /\bbilling\b|\bpayment dispute\b/i.test(text)
      ? 'billing'
      : /\bwarranty|battery/i.test(text)
        ? 'warranty'
        : stalledTracking(text) ||
            (!damage.test(text) &&
              /\b(?:tracking|shipping|delivery)\b/i.test(text))
          ? 'shipping'
          : damage.test(text) || /\b(?:refund|replacement|return)\b/i.test(text)
            ? 'refund'
            : /\b(?:identity verification|account (?:access|security)|password reset)\b/i.test(
                  text,
                )
              ? 'account_security'
              : 'general';
  const finalSale =
    category === 'refund' &&
    (requestedPolicyOnly(text) ||
      data.order?.items?.some((item) => item.finalSale)) &&
    !damage.test(text);
  if (!data.evidence)
    return {
      text: JSON.stringify({
        category,
        priority: highPriorityFor(category, text, Boolean(data.order))
          ? 'high'
          : finalSale
            ? 'low'
            : 'medium',
        sentiment: 'neutral',
        should_escalate: category === 'general',
        reason_summary: 'The ticket was classified by its support topic.',
      }),
    };
  const choices = data.evidence.flatMap((doc) =>
    doc.statements.map((quote) => ({ doc_id: doc.id, quote })),
  );
  const replacement =
    category === 'refund' &&
    !finalSale &&
    data.eligibility?.returns?.status === 'eligible' &&
    choices.find(({ quote }) => replacementEvidence(quote));
  const shipping =
    category === 'shipping' &&
    stalledTracking(text) &&
    choices.find(({ quote }) => carrierEvidence(quote));
  const billing =
    category === 'billing' &&
    duplicatePayment(text) &&
    choices.find(({ quote }) => billingEvidence(quote));
  const restriction =
    finalSale &&
    choices.find(({ quote }) =>
      /final.sale|not eligible for refund/i.test(quote),
    );
  const selected =
    category !== 'general' &&
    (restriction || replacement || shipping || billing || choices[0]);
  return {
    text: JSON.stringify({
      category,
      status: selected ? 'generated' : 'escalated',
      evidence: selected ? [selected] : [],
      tools: replacement
        ? ['create_replacement_order']
        : shipping
          ? ['open_carrier_investigation']
          : billing
            ? ['start_refund_review']
            : [],
    }),
  };
}
