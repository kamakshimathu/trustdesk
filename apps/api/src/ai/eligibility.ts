type Eligibility = 'eligible' | 'ineligible' | 'review';

export interface PolicyOrder {
  placedAt: string | null;
  deliveredAt: string | null;
  eligibleReturnUntil: string | null;
  total: string;
  currency: string;
  items: { category: string; finalSale: boolean; quantity: number }[];
}

function addDays(date: string, days: number) {
  const value = new Date(date);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function addMonths(date: string, months: number) {
  const value = new Date(date);
  const day = value.getUTCDate();
  value.setUTCDate(1);
  value.setUTCMonth(value.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + 1, 0),
  ).getUTCDate();
  value.setUTCDate(Math.min(day, lastDay));
  return value.toISOString().slice(0, 10);
}

const electronics = new Set([
  'audio',
  'camera',
  'tablet',
  'wearable',
  'electronics',
  'hardware',
]);
const excluded = new Set(['software', 'gift_card', 'digital']);

export function policyFacts(
  createdAt: string,
  tier: string,
  order: PolicyOrder | null,
) {
  const ticketDate = createdAt.slice(0, 10);
  const delivered = order?.deliveredAt ?? null;
  const validDate = (date: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date);
  const unknown = { status: 'review' as const, expiresOn: null };
  if (
    !order ||
    !delivered ||
    !validDate(ticketDate) ||
    !validDate(delivered) ||
    !order.placedAt ||
    !validDate(order.placedAt) ||
    delivered > ticketDate ||
    order.placedAt > delivered ||
    order.items.length !== 1
  ) {
    return { ticketDate, returns: unknown, warranty: unknown };
  }
  const [item] = order.items;
  const category = item.category.toLowerCase();
  const returnDate = order.eligibleReturnUntil;
  const excludedItem = item.finalSale || excluded.has(category);
  let returns: { status: Eligibility; expiresOn: string | null } = unknown;
  if (excludedItem) returns = { status: 'ineligible', expiresOn: returnDate };
  else if (
    returnDate &&
    validDate(returnDate) &&
    returnDate >= delivered &&
    returnDate <= addDays(delivered, 7)
  ) {
    returns = {
      status:
        ticketDate <= returnDate
          ? 'eligible'
          : tier.toLowerCase() === 'gold'
            ? 'review'
            : 'ineligible',
      expiresOn: returnDate,
    };
  }

  let warranty: { status: Eligibility; expiresOn: string | null } = unknown;
  if (excluded.has(category))
    warranty = { status: 'ineligible', expiresOn: null };
  else if (electronics.has(category)) {
    const expiresOn = addMonths(
      delivered,
      tier.toLowerCase() === 'gold' && !item.finalSale ? 18 : 12,
    );
    warranty = {
      status: ticketDate <= expiresOn ? 'eligible' : 'ineligible',
      expiresOn,
    };
  } else if (
    category === 'accessory' &&
    tier.toLowerCase() === 'gold' &&
    order.currency === 'INR' &&
    item.quantity === 1 &&
    Number(order.total) < 3000
  ) {
    // The extension is excluded, but the catalogue does not establish standard coverage for accessories.
    warranty = { status: 'review', expiresOn: null };
  }
  return { ticketDate, returns, warranty };
}
