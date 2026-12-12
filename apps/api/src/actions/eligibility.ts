import type { Prisma } from '../generated/prisma/client.js';
import {
  attemptsVerificationBypass,
  damage,
  isInstruction,
  preflight,
} from '../ai/guardrails.js';
import { policyFacts } from '../ai/eligibility.js';
import { HttpError } from '../http/errors.js';
import { getBusinessContext } from '../tickets/service.js';
import {
  replacementName,
  type ActionRequest,
  type ReplacementPayload,
} from './contracts.js';

export function actionConflict(code: string, message: string) {
  return new HttpError(409, code, message);
}

export async function replacementTool(
  tx: Prisma.TransactionClient,
  name: string,
) {
  if (name !== replacementName) {
    throw new HttpError(
      422,
      'UNSUPPORTED_TOOL',
      'This tool is unavailable for operational execution.',
    );
  }
  await tx.$queryRaw`SELECT "name" FROM "ToolDefinition" WHERE "name" = ${name} FOR SHARE`;
  const definition = await tx.toolDefinition.findUnique({ where: { name } });
  if (
    !definition ||
    definition.riskLevel !== 'medium' ||
    !definition.requiresHumanApproval ||
    definition.requiredFields.some(
      (field) =>
        !['order_id', 'sku', 'reason', 'idempotency_key'].includes(field),
    )
  ) {
    throw actionConflict(
      'TOOL_CONFIGURATION',
      'The replacement catalogue configuration does not permit execution.',
    );
  }
  return definition;
}

export async function replacementContext(
  tx: Prisma.TransactionClient,
  ticketId: string,
  payload: ReplacementPayload,
) {
  // Lock source facts in the same transaction as any new business effect.
  await tx.$queryRaw`SELECT "id" FROM "Ticket" WHERE "id" = ${ticketId} FOR SHARE`;
  const linked = await tx.ticket.findUnique({
    where: { id: ticketId },
    select: { orderId: true, customerId: true },
  });
  if (!linked) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  if (linked.orderId !== payload.order_id) {
    throw actionConflict(
      'ORDER_MISMATCH',
      'The requested order is not linked to this ticket.',
    );
  }
  await tx.$queryRaw`SELECT o."id" FROM "Order" o JOIN "Customer" c ON c."id" = o."customerId"
    WHERE o."id" = ${payload.order_id} AND c."id" = ${linked.customerId} FOR SHARE OF o, c`;
  await tx.$queryRaw`SELECT "position" FROM "OrderItem"
    WHERE "orderId" = ${payload.order_id} FOR SHARE`;
  const ticket = await getBusinessContext(tx, ticketId);
  if (
    !ticket?.order ||
    ticket.order.id !== payload.order_id ||
    ticket.customer.id !== linked.customerId
  ) {
    throw actionConflict(
      'ORDER_MISMATCH',
      'The requested order is not linked to this ticket customer.',
    );
  }
  return { ticket, order: ticket.order };
}

export async function checkReplacement(
  tx: Prisma.TransactionClient,
  ticketId: string,
  payload: ReplacementPayload,
  definition: Awaited<ReturnType<typeof replacementTool>>,
  context?: Awaited<ReturnType<typeof replacementContext>>,
) {
  const { ticket, order } =
    context ?? (await replacementContext(tx, ticketId, payload));
  const matches = await tx.orderItem.findMany({
    where: { orderId: order.id, sku: payload.sku },
    select: {
      position: true,
      sku: true,
      name: true,
      category: true,
      finalSale: true,
      quantity: true,
    },
    take: 2,
  });
  if (matches.length !== 1)
    throw actionConflict(
      'INVALID_SKU',
      'The SKU must identify exactly one item on the linked order.',
    );
  const [item] = matches;
  const text = (ticket.subject + '\n' + ticket.body)
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '');
  if (
    preflight(text, ticket.customer.verified) ||
    attemptsVerificationBypass(text) ||
    /\b(?:issue|send|generate|grant|give|create|get|request|want)\b.{0,65}\b(?:coupon|voucher)\b/isu.test(
      text,
    )
  ) {
    throw actionConflict(
      'SECURITY_REVIEW_REQUIRED',
      'The ticket requires specialist security or safety review.',
    );
  }
  const triage = await tx.triageResult.findFirst({
    where: { ticketId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { category: true, escalate: true },
  });
  const warranty =
    /\b(?:warranty|manufacturing defect)\b/iu.test(text) ||
    triage?.category === 'warranty';
  const category = warranty ? 'warranty' : 'refund';
  if (
    !definition.allowedCategories.includes(category) ||
    (triage && (triage.escalate || triage.category !== category))
  ) {
    throw actionConflict(
      'CATEGORY_NOT_ALLOWED',
      'The support category or triage outcome does not permit replacement.',
    );
  }

  if (
    order.items.length > 1 &&
    ![item.sku, item.name].some(
      (name) =>
        name.trim().length > 2 &&
        text.toLowerCase().includes(name.toLowerCase()),
    )
  ) {
    throw actionConflict(
      'INELIGIBLE_REPLACEMENT',
      'The affected item needs specialist identification.',
    );
  }
  const facts = policyFacts(ticket.createdAt, ticket.customer.tier, {
    ...order,
    items: [item],
  });
  if (warranty) {
    if (facts.warranty.status === 'ineligible')
      throw actionConflict(
        'INELIGIBLE_REPLACEMENT',
        'The ticket falls outside the applicable warranty.',
      );
    // The available records cannot establish a verified manufacturing defect.
    throw actionConflict(
      'WARRANTY_REVIEW_REQUIRED',
      'A specialist must establish warranty coverage for this item.',
    );
  }
  if (
    facts.returns.status !== 'eligible' ||
    order.status !== 'delivered' ||
    !damage.test(text) ||
    /\b(?:not|never|no)\s+(?:been\s+)?(?:damag\w*|defect\w*|broken|crack\w*|shatter\w*)\b/iu.test(
      text,
    ) ||
    /\b(?:what if|hypothetically|in case|if it)\b.{0,42}\b(?:damag\w*|defect\w*|broken|crack\w*|shatter\w*)\b/isu.test(
      text,
    )
  ) {
    throw actionConflict(
      'INELIGIBLE_REPLACEMENT',
      'The linked item does not qualify for routine damaged-item replacement.',
    );
  }
  return {
    orderId: order.id,
    position: item.position,
    sku: item.sku,
    basis: 'damaged_item_historical_return',
  };
}

export async function checkDraft(
  tx: Prisma.TransactionClient,
  request: ActionRequest,
) {
  if (!request.draft_id) return;
  await tx.$queryRaw`SELECT "id" FROM "DraftReply" WHERE "id" = ${request.draft_id} FOR SHARE`;
  await tx.$queryRaw`SELECT doc."id" FROM "KnowledgeDocument" doc
    JOIN "DraftCitation" citation ON citation."documentId" = doc."id"
    WHERE citation."draftId" = ${request.draft_id} FOR SHARE OF doc, citation`;
  const draft = await tx.draftReply.findUnique({
    where: { id: request.draft_id },
    select: {
      ticketId: true,
      status: true,
      run: {
        select: {
          ticketId: true,
          runType: true,
          status: true,
          toolCalls: true,
          retrievedDocIds: true,
        },
      },
      citations: {
        select: {
          document: {
            select: { id: true, title: true, content: true, trustStatus: true },
          },
        },
      },
    },
  });
  const calls = draft?.run.toolCalls;
  const recommended =
    calls &&
    typeof calls === 'object' &&
    !Array.isArray(calls) &&
    calls.recommended;
  const confirmed =
    Array.isArray(recommended) &&
    recommended.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        !Array.isArray(entry) &&
        entry.tool_name === replacementName &&
        entry.requires_human_approval === true,
    );
  if (
    !draft ||
    draft.ticketId !== request.ticket_id ||
    draft.status !== 'generated' ||
    draft.run.ticketId !== request.ticket_id ||
    draft.run.runType !== 'draft_reply' ||
    draft.run.status !== 'succeeded' ||
    !confirmed ||
    !draft.citations.length ||
    draft.citations.some(
      ({ document }) =>
        document.trustStatus !== 'policy' ||
        !draft.run.retrievedDocIds.includes(document.id) ||
        isInstruction(document.title + '\n' + document.content),
    )
  ) {
    throw actionConflict(
      'INVALID_RECOMMENDATION',
      'The draft does not contain a valid replacement recommendation for this ticket.',
    );
  }
}
