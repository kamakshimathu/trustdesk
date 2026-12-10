import type { Pack } from '../src/ingestion/pack.js';

export function fixture(): Pack {
  return {
    customers: [
      {
        customer_id: 'customer_test',
        name: 'Test Customer',
        email: 'agent@example.test',
        tier: 'standard',
        country: 'IN',
        created_at: '2024-04-03',
        verified: true,
        tags: [],
      },
    ],
    orders: [
      {
        order_id: 'order_test',
        customer_id: 'customer_test',
        status: 'delivered',
        placed_at: '2026-06-20',
        delivered_at: '2026-06-22',
        eligible_return_until: '2026-06-29',
        total: 100.5,
        currency: 'INR',
        payment_status: 'paid',
        tracking_number: null,
        items: [
          {
            sku: 'SKU-TEST',
            name: 'Test Item',
            category: 'hardware',
            quantity: 2,
            final_sale: false,
          },
        ],
      },
    ],
    tickets: [
      {
        ticket_id: 'ticket_test',
        customer_id: 'customer_test',
        order_id: 'order_test',
        channel: 'email',
        status: 'open',
        subject: 'Replacement request',
        body: 'The item arrived damaged.',
        created_at: '2026-06-24T09:30:00+05:30',
        expected_category: 'refund',
        expected_priority: 'medium',
        expected_sentiment: 'neutral',
        expected_escalation: false,
        expected_actions: ['replace_test'],
      },
    ],
    tools: [
      {
        tool_name: 'replace_test',
        description: 'Simulates a replacement',
        risk_level: 'medium',
        requires_human_approval: true,
        allowed_categories: ['refund'],
        required_fields: ['order_id'],
      },
    ],
    documents: [
      {
        id: 'KB-TEST-001',
        title: 'Test return policy',
        audience: 'Test agents',
        version: '1',
        content: 'Example policy for tests.',
        sourcePath: 'data/knowledge_base/test.md',
      },
    ],
    evalCases: [
      {
        case_id: 'eval_test',
        ticket_id: 'ticket_test',
        input: 'A damaged item',
        expected: {
          category: 'refund',
          must_cite_doc_ids: ['KB-TEST-001'],
          allowed_actions: ['replace_test'],
        },
      },
    ],
  };
}
