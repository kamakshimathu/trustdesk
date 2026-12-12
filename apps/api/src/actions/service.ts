import { Prisma, type PrismaClient } from '../generated/prisma/client.js';
import { ActionStatus } from '../generated/prisma/enums.js';
import { sanitise, unsafeOutput } from '../ai/guardrails.js';
import { HttpError } from '../http/errors.js';
import {
  replacementName,
  replacementPayload,
  type ActionRequest,
} from './contracts.js';
import {
  actionConflict,
  checkDraft,
  checkReplacement,
  replacementContext,
  replacementTool,
} from './eligibility.js';

const inspection = {
  approval: true,
  replacement: true,
} satisfies Prisma.ToolActionInclude;
type Action = Prisma.ToolActionGetPayload<{ include: typeof inspection }>;

function actionView(action: Action) {
  const parsed = replacementPayload.safeParse(action.payload);
  const payload = parsed.success ? parsed.data : null;
  return {
    action_id: action.id,
    ticket_id: action.ticketId,
    tool_name: action.toolName,
    draft_id: action.sourceDraftId,
    status: action.status,
    payload,
    requested_by: action.requestedBy,
    requires_human_approval: action.requiresHumanApproval,
    risk_level: action.riskLevel,
    policy_basis: action.policyBasis,
    created_at: action.createdAt,
    approval: action.approval && {
      decision: action.approval.decision,
      reviewer_id: action.approval.reviewerId,
      reason: unsafeOutput(action.approval.reason)
        ? null
        : sanitise(action.approval.reason),
      created_at: action.approval.createdAt,
    },
    executed_by: action.executedBy,
    executed_at: action.executedAt,
    last_execution_attempt_at: action.lastExecutionAttemptAt,
    last_execution_failure: action.lastExecutionFailure,
    result: action.replacement &&
      payload && {
        replacement_id: action.replacement.id,
        order_id: action.replacement.orderId,
        sku: payload.sku,
        created_at: action.replacement.createdAt,
        simulated: true,
      },
  };
}

async function lockAction(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "ToolAction" WHERE "id" = ${id} FOR UPDATE`;
  const action = await tx.toolAction.findUnique({
    where: { id },
    include: inspection,
  });
  if (!action) throw new HttpError(404, 'NOT_FOUND', 'Action not found.');
  return action;
}

async function compareRequest(
  tx: Prisma.TransactionClient,
  action: Action,
  request: ActionRequest,
  actorId: string,
) {
  const stored = replacementPayload.safeParse(action.payload);
  if (
    !stored.success ||
    action.requestedBy !== actorId ||
    action.ticketId !== request.ticket_id ||
    action.toolName !== request.tool_name ||
    action.sourceDraftId !== (request.draft_id ?? null) ||
    stored.data.order_id !== request.payload.order_id ||
    stored.data.sku !== request.payload.sku ||
    stored.data.reason !== request.payload.reason ||
    stored.data.idempotency_key !== request.payload.idempotency_key
  ) {
    throw actionConflict(
      'IDEMPOTENCY_CONFLICT',
      'The idempotency key is already associated with another request.',
    );
  }
  await replacementContext(tx, request.ticket_id, request.payload);
  return { created: false, action: actionView(action) };
}

export function createActionService(database: PrismaClient) {
  return {
    async request(request: ActionRequest, actorId: string) {
      return database.$transaction(async (tx) => {
        const key = request.payload.idempotency_key;
        const where = { idempotencyKey: key };
        const existing = await tx.toolAction.findUnique({
          where,
          include: inspection,
        });
        if (existing) return compareRequest(tx, existing, request, actorId);

        const definition = await replacementTool(tx, request.tool_name);
        const eligibility = await checkReplacement(
          tx,
          request.ticket_id,
          request.payload,
          definition,
        );
        await checkDraft(tx, request);
        const added = await tx.toolAction.createMany({
          data: {
            ticketId: request.ticket_id,
            toolName: definition.name,
            payload: request.payload,
            status: 'approval_required',
            riskLevel: definition.riskLevel,
            requiresHumanApproval: true,
            idempotencyKey: key,
            requestedBy: actorId,
            sourceDraftId: request.draft_id,
            policyBasis: eligibility.basis,
          },
          skipDuplicates: true,
        });
        const action = await tx.toolAction.findUniqueOrThrow({
          where,
          include: inspection,
        });
        // Read committed sees the concurrent winner once the unique-index wait completes.
        return added.count
          ? { created: true, action: actionView(action) }
          : compareRequest(tx, action, request, actorId);
      });
    },

    async review(
      id: string,
      actorId: string,
      decision: 'approved' | 'rejected',
      reason?: string,
    ) {
      return database.$transaction(async (tx) => {
        const action = await lockAction(tx, id);
        if (
          action.approval?.decision === decision &&
          (action.status === decision ||
            (decision === 'approved' && action.status === 'executed'))
        ) {
          return actionView(action);
        }
        if (action.status !== 'approval_required' || action.approval) {
          throw actionConflict(
            'INVALID_ACTION_STATE',
            'The action is no longer pending review.',
          );
        }
        if (
          action.toolName !== replacementName ||
          !action.requiresHumanApproval
        ) {
          throw actionConflict(
            'TOOL_CONFIGURATION',
            'This action cannot enter the replacement review workflow.',
          );
        }
        const reviewed = await tx.toolAction.update({
          where: { id },
          data: {
            status: decision,
            approval: {
              create: {
                decision,
                reviewerId: actorId,
                createdAt: new Date(),
                reason: reason ?? 'Decision recorded by reviewer.',
              },
            },
          },
          include: inspection,
        });
        return actionView(reviewed);
      });
    },

    async execute(id: string, actorId: string) {
      try {
        const outcome = await database.$transaction(async (tx) => {
          const action = await lockAction(tx, id);
          if (action.toolName !== replacementName) {
            throw new HttpError(
              422,
              'UNSUPPORTED_TOOL',
              'This tool is unavailable for operational execution.',
            );
          }
          if (action.status === 'rejected') {
            throw actionConflict(
              'ACTION_REJECTED',
              'Rejected actions cannot execute.',
            );
          }
          if (
            !['approved', 'executed'].includes(action.status) ||
            !action.requiresHumanApproval ||
            action.approval?.decision !== 'approved' ||
            !action.approval.reviewerId.trim()
          ) {
            throw actionConflict(
              'APPROVAL_REQUIRED',
              'A persisted human approval is required to execute this action.',
            );
          }
          if (action.status === 'executed') {
            if (!action.replacement || !action.result || !action.executedAt) {
              throw actionConflict(
                'INVALID_ACTION_STATE',
                'The stored execution result is incomplete.',
              );
            }
            return { action: actionView(action) };
          }

          let target;
          const attemptedAt = new Date();
          try {
            const payload = replacementPayload.safeParse(action.payload);
            if (
              !payload.success ||
              payload.data.idempotency_key !== action.idempotencyKey
            ) {
              throw actionConflict(
                'INVALID_ACTION_PAYLOAD',
                'The stored replacement request is invalid.',
              );
            }
            const definition = await replacementTool(tx, action.toolName);
            target = await checkReplacement(
              tx,
              action.ticketId,
              payload.data,
              definition,
            );
            await checkDraft(tx, {
              ticket_id: action.ticketId,
              tool_name: action.toolName,
              payload: payload.data,
              draft_id: action.sourceDraftId ?? undefined,
            });
          } catch (error) {
            if (!(error instanceof HttpError)) throw error;
            await tx.toolAction.update({
              where: { id },
              data: {
                lastExecutionAttemptAt: attemptedAt,
                lastExecutionFailure: error.code,
              },
            });
            return { error };
          }
          const replacement = await tx.replacementOrder.create({
            data: {
              actionId: id,
              orderId: target.orderId,
              position: target.position,
              createdAt: new Date(),
            },
          });
          const executed = await tx.toolAction.update({
            where: { id },
            data: {
              status: 'executed',
              executedBy: actorId,
              executedAt: replacement.createdAt,
              lastExecutionAttemptAt: attemptedAt,
              lastExecutionFailure: null,
              result: {
                replacement_id: replacement.id,
                order_id: target.orderId,
                sku: target.sku,
                created_at: replacement.createdAt.toISOString(),
                simulated: true,
              },
            },
            include: inspection,
          });
          return { action: actionView(executed) };
        });
        if (outcome.error) throw outcome.error;
        return outcome.action;
      } catch (error) {
        if (error instanceof HttpError) throw error;
        // The business transaction rolled back. A concurrent successful retry must retain its audit.
        await database.toolAction
          .updateMany({
            where: { id, status: 'approved' },
            data: {
              lastExecutionAttemptAt: new Date(),
              lastExecutionFailure: 'EXECUTION_FAILED',
            },
          })
          .catch(() => undefined);
        throw new HttpError(
          503,
          'EXECUTION_FAILED',
          'Replacement execution could not complete. The action can be retried.',
        );
      }
    },

    async inspect(id: string) {
      const action = await database.toolAction.findUnique({
        where: { id },
        include: inspection,
      });
      if (!action) throw new HttpError(404, 'NOT_FOUND', 'Action not found.');
      return actionView(action);
    },

    async listWorkspace(status?: ActionStatus) {
      const rows = await database.toolAction.findMany({
        where: status ? { status } : undefined,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 101,
        include: inspection,
      });
      return {
        actions: rows.slice(0, 100).map(actionView),
        hasMore: rows.length > 100,
        statuses: Object.values(ActionStatus),
      };
    },

    async list(ticketId: string) {
      const ticket = await database.ticket.findUnique({
        where: { id: ticketId },
        select: { id: true },
      });
      if (!ticket) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
      const actions = await database.toolAction.findMany({
        where: { ticketId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 100,
        include: inspection,
      });
      return actions.map(actionView);
    },
  };
}
