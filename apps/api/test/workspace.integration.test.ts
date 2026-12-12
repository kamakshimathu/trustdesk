import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { mockTransport } from '../src/ai/mock.js';
import { createAiService } from '../src/ai/service.js';
import { createApp } from '../src/app.js';
import { ingestPack } from '../src/ingestion/ingest.js';
import { fixture } from './fixture.js';
import { useTestDatabase } from './test-database.js';

const database = useTestDatabase();
const token = 'fixture-'.repeat(5);
const actorId = 'workspace-test';
const options = { type: 'bearer' } as const;
const url = '/api/v1/workspace';
const app = (ai = createAiService(database(), mockTransport())) =>
  request(
    createApp({
      checkDatabase: () => database().$queryRaw`SELECT 1`,
      log: () => undefined,
      api: {
        database: database(),
        auth: { token, actorId },
        ai,
      },
    }),
  );

beforeAll(async () => {
  const pack = fixture();
  const original = pack.tickets[0];
  original.body = 'The item arrived damaged, and I would like a replacement.';
  pack.tickets.push(
    ...Array.from({ length: 20 }, (_, index) => ({
      ...original,
      ticket_id: 'ticket_new_' + index,
      subject: 'Delivery status ' + index,
      body: 'Can you tell me when the parcel will arrive?',
      created_at: '2026-06-28T09:30:00+05:30',
    })),
  );
  await ingestPack(database(), pack);
  await database().knowledgeDocument.create({
    data: {
      id: 'KB-WORKSPACE-RETURN',
      title: 'Damaged item replacement policy',
      content:
        'Within the return window, a reviewer may consider replacement for a damaged item.',
      trustStatus: 'policy',
      sourcePath: 'fixtures/workspace-return.md',
      version: '1',
      audience: 'support agents',
    },
  });
});

describe('authenticated workspace read models', () => {
  it('protects workspace and action listing routes and validates filters and identifiers', async () => {
    for (const path of [
      url + '/inbox',
      url + '/overview',
      url + '/traces',
      url + '/tickets/ticket_test',
      '/api/v1/tool-actions',
    ]) {
      await app().get(path).expect(401);
    }
    await app()
      .get(url + '/inbox?category=unknown')
      .auth(token, options)
      .expect(400);
    await app()
      .get('/api/v1/tool-actions?status=unknown')
      .auth(token, options)
      .expect(400);
    await app()
      .get(url + '/tickets/absent')
      .auth(token, options)
      .expect(404);
  });

  it('searches beyond the first page, exposes classifications only after a real run, and retains the prior result', async () => {
    const first = await app()
      .get(url + '/inbox?limit=15')
      .auth(token, options)
      .expect(200);
    expect(first.body.pagination.hasMore).toBe(true);
    expect(
      first.body.tickets.map((ticket: { id: string }) => ticket.id),
    ).not.toContain('ticket_test');
    const untriaged = await app()
      .get(
        url +
          '/inbox?limit=1&q=replacement&category=untriaged&priority=untriaged',
      )
      .auth(token, options)
      .expect(200);
    expect(untriaged.body.tickets).toEqual([
      expect.objectContaining({
        id: 'ticket_test',
        category: null,
        priority: null,
      }),
    ]);
    expect(untriaged.body.tickets[0]).not.toHaveProperty('expected_category');
    await app()
      .post('/api/v1/tickets/ticket_test/triage')
      .auth(token, options)
      .expect(200);
    await app()
      .post('/api/v1/tickets/ticket_test/draft-reply')
      .auth(token, options)
      .expect(200);
    const initial = await app()
      .get(url + '/tickets/ticket_test')
      .auth(token, options)
      .expect(200);
    expect(initial.body.triage.category).toBe('refund');
    expect(initial.body.draft.citations).toContainEqual({
      id: 'KB-WORKSPACE-RETURN',
      title: 'Damaged item replacement policy',
      passages: [
        'Within the return window, a reviewer may consider replacement for a damaged item.',
      ],
    });
    await database().agentRun.create({
      data: {
        ticketId: 'ticket_test',
        runType: 'triage',
        status: 'failed',
        errorCode: 'provider_unavailable',
        createdAt: new Date(Date.now() + 1000),
      },
    });
    const later = await app()
      .get(url + '/tickets/ticket_test')
      .auth(token, options)
      .expect(200);
    expect(later.body.runs[0].errorCode).toBe('provider_unavailable');
    expect(later.body.triage.run.id).toBe(initial.body.triage.run.id);
    expect(later.body.draft.id).toBe(initial.body.draft.id);
    const inbox = await app()
      .get(url + '/inbox?category=refund&priority=medium')
      .auth(token, options)
      .expect(200);
    expect(inbox.body.tickets).toEqual([
      expect.objectContaining({
        id: 'ticket_test',
        category: 'refund',
        priority: 'medium',
      }),
    ]);
    const overview = await app()
      .get(url + '/overview')
      .auth(token, options)
      .expect(200);
    expect(overview.body.tickets).toBe(21);
    expect(overview.body.categories).toEqual(
      expect.arrayContaining([
        { category: 'refund', count: 1 },
        { category: null, count: 20 },
      ]),
    );
    expect(overview.body.actions).toEqual({
      pending: 0,
      approved: 0,
      executed: 0,
    });
    const traces = await app()
      .get(url + '/traces')
      .auth(token, options)
      .expect(200);
    expect(traces.body.runs.length).toBe(3);
    expect(traces.body.runs[0]).not.toHaveProperty('toolCalls');
  });

  it('filters and pages operational traces deterministically', async () => {
    const first = await app()
      .get(url + '/traces?limit=1&q=TICKET_TEST')
      .auth(token, options)
      .expect(200);
    const second = await app()
      .get(url + '/traces?limit=1&offset=1&q=TICKET_TEST')
      .auth(token, options)
      .expect(200);
    expect(first.body.pagination.hasMore).toBe(true);
    expect(first.body.runs[0].id).not.toBe(second.body.runs[0].id);
    const selected = await app()
      .get(
        url +
          '/traces?q=ticket_test&stage=draft_reply&provider=mock&status=succeeded',
      )
      .auth(token, options)
      .expect(200);
    expect(selected.body.runs).toEqual([
      expect.objectContaining({
        ticketId: 'ticket_test',
        runType: 'draft_reply',
        status: 'succeeded',
      }),
    ]);
    await app()
      .get(url + '/traces?limit=51')
      .auth(token, options)
      .expect(400);
  });

  it('reports the real provider and blocks imported data before a hosted request even when the local permission flag is on', async () => {
    const generate = vi.fn(mockTransport().generate);
    const ai = createAiService(
      database(),
      { name: 'gemini', model: 'gemini-fixture', generate },
      true,
    );
    const client = app(ai);
    const meta = await client
      .get(url + '/tickets/ticket_test')
      .auth(token, options)
      .expect(200);
    expect(meta.body.inference).toEqual({
      provider: 'gemini',
      model: 'gemini-fixture',
      allowed: false,
    });
    // A seed record is an additional provenance check if the timestamp is unavailable.
    await database().ticket.update({
      where: { id: 'ticket_new_0' },
      data: { sourceCreatedAt: null },
    });
    await client
      .post('/api/v1/tickets/ticket_new_0/triage')
      .auth(token, options)
      .expect(503);
    await client
      .post('/api/v1/tickets/ticket_test/draft-reply')
      .auth(token, options)
      .expect(503);
    expect(generate).not.toHaveBeenCalled();
  });

  it('rejects an overlapping API submission before opening a second AI run', async () => {
    const mock = mockTransport();
    let announceEntry!: () => void;
    let releaseProvider!: () => void;
    const entered = new Promise<void>((resolve) => {
      announceEntry = resolve;
    });
    const release = new Promise<void>((resolve) => {
      releaseProvider = resolve;
    });
    const generate = vi.fn(
      async (...args: Parameters<typeof mock.generate>) => {
        announceEntry();
        await release;
        return mock.generate(...args);
      },
    );
    const client = app(createAiService(database(), { ...mock, generate }));
    const post = () =>
      client.post('/api/v1/tickets/ticket_new_1/triage').auth(token, options);
    const first = post().then((response) => response);
    try {
      await entered;
      const duplicate = await post().expect(409);
      expect(duplicate.body.error.code).toBe('AI_IN_PROGRESS');
    } finally {
      releaseProvider();
    }
    expect((await first).status).toBe(200);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(
      await database().agentRun.count({
        where: { ticketId: 'ticket_new_1', runType: 'triage' },
      }),
    ).toBe(1);
    await post().expect(200);
    expect(generate).toHaveBeenCalledTimes(2);
  });
});
