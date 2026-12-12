import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { ingestPack } from '../src/ingestion/ingest.js';
import { fixture } from './fixture.js';
import { useTestDatabase } from './test-database.js';

const getDatabase = useTestDatabase();

describe('PostgreSQL foundation', () => {
  it('reports readiness after connecting through Prisma', async () => {
    const database = getDatabase();
    const app = createApp({
      checkDatabase: () => database.$queryRaw`SELECT 1`,
      log: vi.fn(),
    });
    const response = await request(app).get('/ready');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ready' });
  });

  it('loads all seed entities and preserves IDs and timestamps on a rerun', async () => {
    const database = getDatabase();
    const pack = fixture();
    const first = await ingestPack(database, pack);
    expect(first).toEqual({
      customers: 1,
      orders: 1,
      orderItems: 1,
      tickets: 1,
      ticketSeedExpectations: 1,
      knowledgeDocuments: 1,
      toolDefinitions: 1,
      evalCases: 1,
    });
    expect(
      await Promise.all([
        ingestPack(database, pack),
        ingestPack(database, pack),
      ]),
    ).toEqual([first, first]);
    const ticket = await database.ticket.findUniqueOrThrow({
      where: { id: 'ticket_test' },
      include: { order: { include: { items: true } } },
    });
    expect(ticket).toMatchObject({
      id: 'ticket_test',
      customerId: 'customer_test',
      orderId: 'order_test',
      createdAt: new Date('2026-06-24T04:00:00Z'),
      sourceCreatedAt: pack.tickets[0].created_at,
      order: { items: [{ sku: 'SKU-TEST', quantity: 2 }] },
    });
    expect(ticket).not.toHaveProperty('expectedCategory');
    expect(
      await database.ticketSeedExpectation.findUnique({
        where: { ticketId: ticket.id },
      }),
    ).toMatchObject({ category: 'refund' });
    expect(
      await database.knowledgeDocument.count({ where: { id: 'KB-TEST-001' } }),
    ).toBe(1);
    expect(await database.evalCase.count({ where: { id: 'eval_test' } })).toBe(
      1,
    );
  });

  it('enforces foreign keys in PostgreSQL', async () => {
    await expect(
      getDatabase().ticket.create({
        data: {
          id: 'invalid_test',
          customerId: 'missing_customer',
          channel: 'email',
          subject: 'Invalid',
          body: 'Example',
          createdAt: new Date('2026-06-24T04:00:00Z'),
          status: 'open',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });
});
