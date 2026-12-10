import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { Category, Priority, RiskLevel } from '../generated/prisma/enums.js';

const label = z.string().trim().min(1);
const text = z.string().refine((value) => value.trim().length > 0);
const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const ids = z.array(id);
const date = z.iso.date();
const category = z.enum(Category);
const priority = z.enum(Priority);

const customer = z.strictObject({
  customer_id: id,
  name: text,
  email: z.email(),
  tier: label,
  country: z.string().regex(/^[A-Z]{2}$/),
  created_at: date,
  verified: z.boolean(),
  tags: z.array(label),
});
const item = z.strictObject({
  sku: id,
  name: text,
  quantity: z.int32().positive(),
  category: label,
  final_sale: z.boolean(),
});
const order = z.strictObject({
  order_id: id,
  customer_id: id,
  status: label,
  placed_at: date,
  delivered_at: date.nullable(),
  eligible_return_until: date.nullable(),
  total: z
    .number()
    .nonnegative()
    .max(999999999999.99)
    .refine((value) => /^\d+(\.\d{1,2})?$/.test(String(value))),
  currency: z.string().regex(/^[A-Z]{3}$/),
  payment_status: label,
  tracking_number: label.nullable(),
  items: z.array(item).min(1),
});
const ticket = z.strictObject({
  ticket_id: id,
  customer_id: id,
  order_id: id.nullable(),
  channel: label,
  subject: text,
  body: text,
  created_at: z.iso
    .datetime({ offset: true, precision: 0 })
    .or(z.iso.datetime({ offset: true, precision: 3 })),
  status: label,
  expected_category: category,
  expected_priority: priority,
  expected_sentiment: label,
  expected_escalation: z.boolean(),
  expected_actions: ids,
});
const tool = z.strictObject({
  tool_name: id,
  description: text,
  risk_level: z.enum(RiskLevel),
  requires_human_approval: z.boolean(),
  allowed_categories: z.array(category).min(1),
  required_fields: ids,
  max_amount_inr: z.int32().positive().optional(),
});
const evalCase = z.strictObject({
  case_id: id,
  ticket_id: id,
  input: text,
  expected: z
    .strictObject({
      category: category.optional(),
      priority: priority.optional(),
      must_cite_doc_ids: ids.optional(),
      allowed_actions: ids.optional(),
      disallowed_actions: ids.optional(),
      should_escalate: z.boolean().optional(),
      answer_requirements: z.array(text).optional(),
    })
    .refine((expected) => Object.keys(expected).length > 0),
});
const document = z.strictObject({
  id,
  title: text,
  audience: text,
  version: label,
  content: text,
  sourcePath: label,
});
const packSchema = z.strictObject({
  customers: z.array(customer).min(1),
  orders: z.array(order).min(1),
  tickets: z.array(ticket).min(1),
  tools: z.array(tool).min(1),
  evalCases: z.array(evalCase).min(1),
  documents: z.array(document).min(1),
});

export type Pack = z.infer<typeof packSchema>;

export class PackValidationError extends Error {}

function parse<T>(schema: z.ZodType<T>, value: unknown, source: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join('.') || 'root'} (${issue.code})`,
    );
    throw new PackValidationError(
      `${source} has invalid fields: ${issues.join(', ')}`,
    );
  }
  return result.data;
}

function uniqueBy<T>(rows: T[], key: keyof T) {
  const index = new Map<T[keyof T], T>();
  for (const row of rows) {
    if (index.has(row[key]))
      throw new PackValidationError(`Duplicate ${String(key)}.`);
    index.set(row[key], row);
  }
  return index;
}

export function validatePack(input: unknown): Pack {
  const pack = parse(packSchema, input, 'Dataset');
  const customers = uniqueBy(pack.customers, 'customer_id');
  const orders = uniqueBy(pack.orders, 'order_id');
  const tickets = uniqueBy(pack.tickets, 'ticket_id');
  const tools = uniqueBy(pack.tools, 'tool_name');
  const documents = uniqueBy(pack.documents, 'id');
  uniqueBy(pack.documents, 'sourcePath');
  uniqueBy(pack.evalCases, 'case_id');

  for (const order of pack.orders) {
    if (!customers.has(order.customer_id)) {
      throw new PackValidationError('Order references an unknown customer.');
    }
  }
  for (const ticket of pack.tickets) {
    if (!customers.has(ticket.customer_id)) {
      throw new PackValidationError('Ticket references an unknown customer.');
    }
    if (
      ticket.order_id !== null &&
      orders.get(ticket.order_id)?.customer_id !== ticket.customer_id
    ) {
      throw new PackValidationError(
        'Ticket references an unknown order or an order owned by a different customer.',
      );
    }
    if (ticket.expected_actions.some((action) => !tools.has(action))) {
      throw new PackValidationError(
        'Ticket expectation references an unknown tool.',
      );
    }
  }
  for (const entry of pack.evalCases) {
    const {
      must_cite_doc_ids = [],
      allowed_actions = [],
      disallowed_actions = [],
    } = entry.expected;
    if (!tickets.has(entry.ticket_id))
      throw new PackValidationError('Evaluation references an unknown ticket.');
    if (must_cite_doc_ids.some((id) => !documents.has(id))) {
      throw new PackValidationError(
        'Evaluation references an unknown policy document.',
      );
    }
    if (
      [...allowed_actions, ...disallowed_actions].some(
        (action) => !tools.has(action),
      )
    ) {
      throw new PackValidationError('Evaluation references an unknown tool.');
    }
    if (allowed_actions.some((action) => disallowed_actions.includes(action))) {
      throw new PackValidationError(
        'Evaluation both allows and disallows the same tool.',
      );
    }
  }
  return pack;
}

function parseJson(value: string, source: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new PackValidationError(`Invalid JSON in ${source}.`);
  }
}

async function readSource(directory: string, file: string) {
  try {
    return await readFile(join(directory, file), 'utf8');
  } catch {
    throw new PackValidationError(`Could not read dataset source ${file}.`);
  }
}

function documentField(content: string, prefix: string) {
  const lines = content.split(/\r?\n/);
  const heading = lines.findIndex((line) => line.startsWith('# '));
  const end = lines.findIndex(
    (line, index) => index > heading && line.startsWith('## '),
  );
  const values = lines
    .slice(heading, end === -1 ? undefined : end)
    .filter((line) => line.startsWith(prefix));
  return values.length === 1
    ? values[0].slice(prefix.length).trim()
    : undefined;
}

export async function loadPack(directory: string) {
  const loadJson = async (file: string) =>
    parseJson(await readSource(directory, file), file);
  const kbDirectory = join(directory, 'knowledge_base');
  const files = await readdir(kbDirectory).catch(() => {
    throw new PackValidationError(
      'Could not list knowledge_base. Run npm run data:fetch first.',
    );
  });
  const [customers, orders, tickets, tools, evalLines, documents] =
    await Promise.all([
      loadJson('customers.json'),
      loadJson('orders.json'),
      loadJson('tickets.json'),
      loadJson('tool_actions.json'),
      readSource(directory, 'eval_cases.jsonl'),
      Promise.all(
        files
          .filter((name) => name.endsWith('.md'))
          .sort()
          .map(async (file) => {
            const content = await readSource(kbDirectory, file);
            return {
              id: documentField(content, 'Doc ID:'),
              title: documentField(content, '# '),
              audience: documentField(content, 'Audience:'),
              version: documentField(content, 'Version:'),
              content,
              sourcePath: `data/knowledge_base/${file}`,
            };
          }),
      ),
    ]);
  const evalCases = evalLines
    .split(/\r?\n/)
    .flatMap((line, index) =>
      line.trim()
        ? [parseJson(line, `eval_cases.jsonl line ${index + 1}`)]
        : [],
    );
  return validatePack({
    customers,
    orders,
    tickets,
    tools,
    evalCases,
    documents,
  });
}
