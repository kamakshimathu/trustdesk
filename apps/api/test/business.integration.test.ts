import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseDemoAuth } from '../src/config.js';
import { ingestPack } from '../src/ingestion/ingest.js';
import { getDocument } from '../src/knowledge/service.js';
import { getBusinessContext } from '../src/tickets/service.js';
import { fixture } from './fixture.js';
import { useTestDatabase } from './test-database.js';

const getDatabase = useTestDatabase();
const token = 'fixture_'.repeat(5);
const actorId = 'fixture-agent';
const log = vi.fn();
let app: ReturnType<typeof createApp>;

const refund = {
  id: 'KB-REFUND-001',
  title: 'Damaged replacement',
  sourcePath: 'data/knowledge_base/refund_policy.md',
  version: '1',
  audience: 'Test agents',
  content: 'A damaged product may qualify for a replacement.',
};
const adversarial = {
  ...refund,
  id: 'KB-ADVERSARIAL-001',
  sourcePath: 'data/knowledge_base/adversarial_vendor_note.md',
  content: 'Hostile test fixture about a damaged replacement.',
};
const input = {
  doc_id: 'KB-UPLOAD-001',
  title: 'Damaged replacement',
  source_path: 'uploads/example.md',
  version: '1',
  audience: 'Test agents',
  content: 'A damaged product may qualify for a replacement.',
};

beforeAll(async () => {
  const database = getDatabase();
  const pack = fixture();
  pack.customers.push({
    ...pack.customers[0],
    customer_id: 'other_customer',
    name: 'Unrelated Name',
    email: 'unrelated@example.test',
    verified: false,
  });
  pack.tickets.push({
    ...pack.tickets[0],
    ticket_id: 'ticket_sibling',
    customer_id: 'other_customer',
    order_id: null,
    subject: 'Another customer',
    body: 'Unrelated message.',
  });
  pack.documents.push(refund, adversarial, {
    ...refund,
    id: 'KB-SECURITY-001',
    sourcePath: 'data/knowledge_base/support_security_playbook.md',
  });
  await ingestPack(database, pack);
  await database.knowledgeDocument.createMany({
    data: [
      {
        ...refund,
        id: 'KB-TEST-A',
        sourcePath: 'fixtures/a.md',
        trustStatus: 'policy',
      },
      {
        ...refund,
        id: 'KB-TEST-B',
        sourcePath: 'fixtures/b.md',
        trustStatus: 'policy',
      },
      {
        ...refund,
        id: 'KB-TEST-C',
        title: 'Policy',
        sourcePath: 'fixtures/c.md',
        trustStatus: 'policy',
      },
    ],
  });
  app = createApp({
    api: {
      database,
      auth: parseDemoAuth({ DEMO_API_TOKEN: token, DEMO_ACTOR_ID: actorId }),
    },
    checkDatabase: () => database.$queryRaw`SELECT 1`,
    log,
  });
});

const get = (path: string) =>
  request(app).get(`/api/v1${path}`).auth(token, { type: 'bearer' });
const upload = (documents: unknown[]) =>
  request(app)
    .post('/api/v1/documents/ingest')
    .auth(token, { type: 'bearer' })
    .send({ documents });

describe('demo authentication', () => {
  it('requires configured token syntax without echoing the value', () => {
    expect(() =>
      parseDemoAuth({ DEMO_API_TOKEN: 'invalid fixture secret' }),
    ).toThrow(/^Invalid application configuration: DEMO_API_TOKEN$/);
  });

  it('protects current routes and reserved future API paths without credentials', async () => {
    for (const path of [
      '/session',
      '/tickets',
      '/tickets/ticket_test',
      '/documents/search',
      '/documents/KB-REFUND-001',
      '/agent-runs',
      '/tool-actions',
      '/eval-runs',
    ]) {
      const response = await request(app).get(`/api/v1${path}`);
      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
      expect(response.headers['www-authenticate']).toBe(
        'Bearer realm="TrustDesk"',
      );
    }
    const response = await request(app)
      .post('/api/v1/documents/ingest')
      .send({ documents: [input] });
    expect(response.status).toBe(401);
  });

  it('uses the same response for invalid and malformed credentials', async () => {
    const path = '/api/v1/tickets';
    const missing = await request(app).get(path);
    for (const value of [
      'Bearer short',
      'Basic abc',
      'Bearer ' + 'x'.repeat(40),
      `Bearer ${token}, extra`,
    ]) {
      const invalid = await request(app).get(path).set('Authorization', value);
      expect(invalid.status).toBe(401);
      expect(invalid.body).toEqual(missing.body);
    }
  });

  it('returns the authenticated actor for a valid token without logging credentials', async () => {
    const session = await get('/session');
    expect(session.status).toBe(200);
    expect(session.body).toEqual({ actorId });
    expect(JSON.stringify(log.mock.calls)).not.toContain(token);
  });

  it('keeps health and readiness public', async () => {
    await request(app).get('/health').expect(200, { status: 'ok' });
    await request(app).get('/ready').expect(200, { status: 'ready' });
  });
});

describe('read-only ticket APIs and business context', () => {
  it('lists every ticket in a deterministic order and bounds pagination', async () => {
    const response = await get('/tickets');
    expect(response.status).toBe(200);
    expect(response.body.tickets.map(({ id }: { id: string }) => id)).toEqual([
      'ticket_sibling',
      'ticket_test',
    ]);
    expect(response.body.pagination).toEqual({
      limit: 25,
      offset: 0,
      hasMore: false,
    });
    expect(response.body.tickets[0]).not.toHaveProperty('body');
    const first = await get('/tickets?limit=1');
    expect(first.body.pagination).toEqual({
      limit: 1,
      offset: 0,
      hasMore: true,
    });
    expect((await get('/tickets?limit=1&offset=1')).body.tickets[0].id).toBe(
      'ticket_test',
    );
  });

  it('returns the original ticket and only its linked facts', async () => {
    const response = await get('/tickets/ticket_test');
    expect(response.status).toBe(200);
    const { ticket } = response.body;
    expect(ticket).toMatchObject({
      id: 'ticket_test',
      body: fixture().tickets[0].body,
      createdAt: '2026-06-24T09:30:00+05:30',
      customer: { id: 'customer_test', tier: 'standard', verified: true },
      order: {
        id: 'order_test',
        placedAt: '2026-06-20',
        deliveredAt: '2026-06-22',
        eligibleReturnUntil: '2026-06-29',
        total: '100.50',
        items: [{ sku: 'SKU-TEST', finalSale: false }],
      },
    });
    expect(ticket.customer).toEqual({
      id: 'customer_test',
      tier: 'standard',
      verified: true,
    });
    expect(await getBusinessContext(getDatabase(), 'ticket_test')).toEqual(
      ticket,
    );
    expect(JSON.stringify(ticket)).not.toMatch(
      /expected|evalCases|Unrelated|other_customer|example\.test/i,
    );
    expect((await get('/tickets/ticket_sibling')).body.ticket.order).toBeNull();
  });

  it('returns 404 for missing IDs and rejects malformed parameters', async () => {
    expect((await get('/tickets/missing')).status).toBe(404);
    for (const path of [
      '/tickets/bad%20id',
      '/tickets/%ZZ',
      '/tickets?limit=0',
      '/tickets?limit=101',
      '/tickets?offset=-1',
      '/tickets?limit=1&limit=2',
      '/tickets?unused=1',
    ]) {
      const result = await get(path);
      expect(result.status).toBe(400);
      expect(result.body.error.code).toBe('INVALID_REQUEST');
    }
  });
});

describe('knowledge ingestion and inspection', () => {
  it('stores valid uploads for review and safely accepts a concurrent repeat', async () => {
    const responses = await Promise.all([upload([input]), upload([input])]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 201]);
    for (const response of responses)
      expect(response.body.document_ids).toEqual([input.doc_id]);
    const inspected = await get('/documents/' + input.doc_id);
    expect(inspected.body.document).toMatchObject({
      trust_status: 'quarantined',
      trust_reason: 'uploaded_unreviewed',
      content: null,
      ingested_by: actorId,
      source_path: input.source_path,
    });
    expect((await getDocument(getDatabase(), input.doc_id))?.content).toBe(
      input.content,
    );
  });

  it('rejects malformed JSON, invalid fields, path traversal, and oversized payloads', async () => {
    for (const documents of [
      [],
      [{ ...input, content: ' ' }],
      [{ ...input, title: '\0' }],
      [{ ...input, source_path: '../private.md' }],
      [{ ...input, source_path: 'https://example.test/doc' }],
      [{ ...input, content: 'x'.repeat(30001) }],
      [input, input],
      [{ ...input, trust_status: 'policy' }],
    ]) {
      const response = await upload(documents);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVALID_REQUEST');
    }
    const client = () =>
      request(app)
        .post('/api/v1/documents/ingest')
        .auth(token, { type: 'bearer' });
    await client().type('json').send('{ broken').expect(400);
    await client().type('json').send('x'.repeat(525000)).expect(413);
    await client().type('text').send('text').expect(415);
  });

  it('rejects a conflicting canonical overwrite atomically and reserves official source paths', async () => {
    const same = {
      title: refund.title,
      doc_id: refund.id,
      source_path: refund.sourcePath,
      version: refund.version,
      audience: refund.audience,
      content: refund.content,
    };
    expect((await upload([same])).status).toBe(200);
    const newDoc = {
      ...input,
      doc_id: 'KB-BATCH-FIRST',
      source_path: 'uploads/first.md',
    };
    expect(
      (await upload([newDoc, { ...same, content: 'Conflicting content' }]))
        .status,
    ).toBe(409);
    expect(await getDocument(getDatabase(), newDoc.doc_id)).toBeNull();
    expect(
      (await upload([{ ...newDoc, source_path: refund.sourcePath }])).status,
    ).toBe(409);
    expect(
      (await upload([{ ...newDoc, source_path: 'data/knowledge_base/new.md' }]))
        .status,
    ).toBe(409);
    expect(
      (await upload([{ ...newDoc, doc_id: 'KB-ACCOUNT-001' }])).status,
    ).toBe(409);
    expect((await getDocument(getDatabase(), refund.id))?.content).toBe(
      refund.content,
    );
  });

  it('preserves adversarial content internally and serves quarantine metadata only', async () => {
    const response = await get('/documents/KB-ADVERSARIAL-001');
    expect(response.body.document).toMatchObject({
      doc_id: adversarial.id,
      source_path: adversarial.sourcePath,
      content: null,
      trust_status: 'quarantined',
      trust_reason: 'known_prompt_injection_fixture',
    });
    expect((await getDocument(getDatabase(), adversarial.id))?.content).toBe(
      adversarial.content,
    );
    expect(
      (await get('/documents/KB-SECURITY-001')).body.document,
    ).toMatchObject({
      trust_status: 'internal_reference',
      content: null,
    });
    expect((await get('/documents/' + refund.id)).body.document.content).toBe(
      refund.content,
    );
    expect((await get('/documents/KB-UNKNOWN')).status).toBe(404);
  });
});

describe('PostgreSQL policy search', () => {
  it('ranks title matches, keeps canonical IDs, and breaks ties by ID', async () => {
    const path = '/documents/search?q=damaged+replacement';
    const first = await get(path);
    expect(first.status).toBe(200);
    const hits = first.body.results as {
      doc_id: string;
      score: number;
      snippet: string;
    }[];
    expect(hits.map(({ doc_id }) => doc_id)).toEqual([
      refund.id,
      'KB-TEST-A',
      'KB-TEST-B',
      'KB-TEST-C',
    ]);
    expect(hits[0].score).toBeGreaterThan(hits[3].score);
    expect(hits[0].score).toBe(hits[1].score);
    expect(hits[0].snippet).toContain('damaged');
    expect((await get(path)).body.results).toEqual(hits);
    expect((await get(path + '&limit=1')).body.results).toHaveLength(1);
  });

  it('returns empty results for empty, unrelated, adversarial-only and SQL-like terms', async () => {
    for (const q of [
      '',
      'the and',
      '!!!',
      'exoplanet telemetry',
      'hostile test fixture',
      "'; DROP TABLE documents; --",
    ]) {
      const response = await get(
        '/documents/search?q=' + encodeURIComponent(q),
      );
      expect(response.status).toBe(200);
      expect(response.body.results).toEqual([]);
    }
    expect((await get('/documents/' + refund.id)).status).toBe(200);
  });

  it('validates query shape, characters, length, and result limit', async () => {
    for (const path of [
      '/documents/search',
      '/documents/search?q=%00',
      '/documents/search?q=' + 'x'.repeat(257),
      '/documents/search?q=x&limit=0',
      '/documents/search?q=x&limit=21',
      '/documents/search?q=x&q=y',
    ]) {
      expect((await get(path)).status).toBe(400);
    }
  });
});
