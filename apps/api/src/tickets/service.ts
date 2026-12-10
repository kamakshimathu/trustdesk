import type { Prisma, PrismaClient } from '../generated/prisma/client.js';

const summary = {
  id: true,
  channel: true,
  subject: true,
  status: true,
  createdAt: true,
  sourceCreatedAt: true,
  customerId: true,
  orderId: true,
} satisfies Prisma.TicketSelect;

const businessContext = {
  ...summary,
  body: true,
  customer: { select: { id: true, tier: true, verified: true } },
  order: {
    select: {
      id: true,
      status: true,
      placedAt: true,
      deliveredAt: true,
      eligibleReturnUntil: true,
      total: true,
      currency: true,
      paymentStatus: true,
      items: {
        orderBy: { position: 'asc' },
        select: {
          sku: true,
          name: true,
          category: true,
          quantity: true,
          finalSale: true,
        },
      },
    },
  },
} satisfies Prisma.TicketSelect;

function serializeTicket<
  T extends { createdAt: Date; sourceCreatedAt: string | null },
>({ createdAt, sourceCreatedAt, ...fields }: T) {
  return { ...fields, createdAt: sourceCreatedAt ?? createdAt.toISOString() };
}

const calendarDate = (value: Date | null) =>
  value?.toISOString().slice(0, 10) ?? null;

export async function listTickets(
  database: PrismaClient,
  { limit, offset }: { limit: number; offset: number },
) {
  const rows = await database.ticket.findMany({
    select: summary,
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    skip: offset,
    take: limit + 1,
  });
  return {
    tickets: rows.slice(0, limit).map(serializeTicket),
    pagination: { limit, offset, hasMore: rows.length > limit },
  };
}

export async function getBusinessContext(
  database: Pick<PrismaClient, 'ticket'>,
  id: string,
) {
  const ticket = await database.ticket.findUnique({
    where: { id },
    select: businessContext,
  });
  if (!ticket) return null;
  const { order, ...fields } = serializeTicket(ticket);
  return {
    ...fields,
    order: order && {
      ...order,
      placedAt: calendarDate(order.placedAt),
      deliveredAt: calendarDate(order.deliveredAt),
      eligibleReturnUntil: calendarDate(order.eligibleReturnUntil),
      total: order.total.toFixed(2),
    },
  };
}
