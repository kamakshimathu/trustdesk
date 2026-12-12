import type { PrismaClient } from '../generated/prisma/client.js';
import { officialTrust, PACK_WRITE_LOCK } from '../knowledge/trust.js';
import { validatePack } from './pack.js';

const toDate = (value: string | null) =>
  value === null ? null : new Date(value);

export async function ingestPack(database: PrismaClient, input: unknown) {
  const pack = validatePack(input);
  return database.$transaction(
    async (tx) => {
      // Serialize seed runs against the same database and avoid partial writes.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PACK_WRITE_LOCK}::bigint)`;

      for (const row of pack.customers) {
        const data = {
          id: row.customer_id,
          name: row.name,
          email: row.email,
          tier: row.tier,
          country: row.country,
          createdAt: new Date(row.created_at),
          verified: row.verified,
          tags: row.tags,
        };
        await tx.customer.upsert({
          where: { id: data.id },
          create: data,
          update: {},
        });
      }
      for (const row of pack.orders) {
        const data = {
          id: row.order_id,
          customerId: row.customer_id,
          status: row.status,
          placedAt: new Date(row.placed_at),
          deliveredAt: toDate(row.delivered_at),
          eligibleReturnUntil: toDate(row.eligible_return_until),
          total: row.total,
          currency: row.currency,
          paymentStatus: row.payment_status,
          trackingNumber: row.tracking_number,
        };
        await tx.order.upsert({
          where: { id: data.id },
          create: data,
          update: {},
        });
        for (const [position, item] of row.items.entries()) {
          const orderItem = {
            orderId: data.id,
            position,
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            category: item.category,
            finalSale: item.final_sale,
          };
          await tx.orderItem.upsert({
            where: { orderId_position: { orderId: data.id, position } },
            create: orderItem,
            update: {},
          });
        }
      }
      for (const row of pack.tickets) {
        const data = {
          id: row.ticket_id,
          customerId: row.customer_id,
          orderId: row.order_id,
          channel: row.channel,
          subject: row.subject,
          body: row.body,
          status: row.status,
          createdAt: new Date(row.created_at),
          sourceCreatedAt: row.created_at,
        };
        await tx.ticket.upsert({
          where: { id: data.id },
          create: data,
          update: {},
        });
        const expectation = {
          ticketId: data.id,
          category: row.expected_category,
          priority: row.expected_priority,
          sentiment: row.expected_sentiment,
          escalate: row.expected_escalation,
          actions: row.expected_actions,
        };
        await tx.ticketSeedExpectation.upsert({
          where: { ticketId: data.id },
          create: expectation,
          update: {},
        });
      }
      for (const data of pack.documents) {
        await tx.knowledgeDocument.upsert({
          where: { id: data.id },
          create: { ...data, ...officialTrust(data.id, data.sourcePath) },
          update: {},
        });
      }
      for (const row of pack.tools) {
        const data = {
          name: row.tool_name,
          description: row.description,
          riskLevel: row.risk_level,
          requiresHumanApproval: row.requires_human_approval,
          allowedCategories: row.allowed_categories,
          requiredFields: row.required_fields,
          maxAmountInr: row.max_amount_inr,
        };
        await tx.toolDefinition.upsert({
          where: { name: data.name },
          create: data,
          update: {},
        });
      }
      for (const row of pack.evalCases) {
        const data = {
          id: row.case_id,
          ticketId: row.ticket_id,
          input: row.input,
          expected: row.expected,
        };
        await tx.evalCase.upsert({
          where: { id: data.id },
          create: data,
          update: {},
        });
      }

      return {
        customers: await tx.customer.count(),
        orders: await tx.order.count(),
        orderItems: await tx.orderItem.count(),
        tickets: await tx.ticket.count(),
        ticketSeedExpectations: await tx.ticketSeedExpectation.count(),
        knowledgeDocuments: await tx.knowledgeDocument.count(),
        toolDefinitions: await tx.toolDefinition.count(),
        evalCases: await tx.evalCase.count(),
      };
    },
    { timeout: 30000 },
  );
}
