import { damage } from './guardrails.js';
import type { Evidence } from './context.js';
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
    model: 'trustdesk-mock-v1',
    async generate(request, signal) {
      return respond(request, signal);
    },
  };
}

function demoResponse({ context }: GenerationRequest) {
  const data = context as {
    ticket?: { subject: string; message: string };
    evidence?: Evidence[];
  };
  const text =
    (data.ticket?.subject ?? '') + ' ' + (data.ticket?.message ?? '');
  const category = /\bbilling|charged twice|duplicate charge/i.test(text)
    ? 'billing'
    : /\bwarranty|battery/i.test(text)
      ? 'warranty'
      : /\btracking|ship|delivery/i.test(text)
        ? 'shipping'
        : /\bverification|account/i.test(text)
          ? 'account_security'
          : damage.test(text) || /\brefund|replacement/i.test(text)
            ? 'refund'
            : 'general';
  if (!data.evidence)
    return {
      text: JSON.stringify({
        category,
        priority: 'medium',
        sentiment: 'neutral',
        should_escalate: category === 'general',
        reason_summary: 'The ticket was classified by its support topic.',
      }),
    };
  const choices = data.evidence.flatMap((doc) =>
    doc.statements.map((quote) => ({ doc_id: doc.id, quote })),
  );
  const replacement = choices.find(
    ({ quote }) =>
      /\breplacement\b/i.test(quote) &&
      /\breturn\b/i.test(quote) &&
      damage.test(quote),
  );
  const selected = (category === 'refund' && replacement) || choices[0];
  return {
    text: JSON.stringify({
      category,
      status: selected ? 'generated' : 'escalated',
      evidence: selected ? [selected] : [],
      tools:
        replacement && category === 'refund'
          ? ['create_replacement_order']
          : [],
    }),
  };
}
