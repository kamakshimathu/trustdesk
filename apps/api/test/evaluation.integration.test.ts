import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { mockTransport } from '../src/ai/mock.js';
import { ProviderError } from '../src/ai/provider.js';
import { createEvaluationService } from '../src/evaluation/service.js';
import { jsonReport, markdownReport } from '../src/evaluation/report.js';
import { ingestPack } from '../src/ingestion/ingest.js';
import { fixture } from './fixture.js';
import { useTestDatabase } from './test-database.js';

const db = useTestDatabase();
const token = 'fixture-'.repeat(5);
const ordinary = mockTransport();
const service = (provider = ordinary) =>
  createEvaluationService(db(), {
    providerFactory: () => ({ provider, requests: () => 0 }),
  });
const app = (evaluation = service()) =>
  request(
    createApp({
      api: {
        database: db(),
        evaluation,
        auth: { token, actorId: 'fixture-evaluator' },
      },
      checkDatabase: () => db().$queryRaw`SELECT 1`,
      log: vi.fn(),
    }),
  );
const auth = { type: 'bearer' } as const;
const endpoint = '/api/v1/eval-runs';

beforeAll(async () => {
  const pack = fixture();
  pack.tickets[0].subject = 'Damaged item replacement';
  pack.tickets[0].body = 'The item arrived damaged and I want a replacement.';
  pack.evalCases[0].input = 'Review a damaged item return.';
  pack.evalCases[0].expected = {
    category: 'refund',
    priority: 'medium',
    should_escalate: false,
    must_cite_doc_ids: ['KB-TEST-001'],
    disallowed_actions: ['replace_test'],
    answer_requirements: ['SECRET-EXPECTATION-MARKER'],
  };
  await ingestPack(db(), pack);
  await db().knowledgeDocument.update({
    where: { id: 'KB-TEST-001' },
    data: {
      trustStatus: 'policy',
      title: 'Damaged item replacement policy',
      content:
        'A reviewer may consider replacement for damaged items reported inside the return window.',
    },
  });
});

describe('evaluation runner', () => {
  it('never passes expectations to inference and reads labels after the actual output', async () => {
    const contexts: string[] = [];
    const mock = mockTransport(async (req) => {
      contexts.push(JSON.stringify(req.context));
      if (Object.hasOwn(req.context as object, 'evidence')) {
        await db().evalCase.update({
          where: { id: 'eval_test' },
          data: { expected: { category: 'shipping' } },
        });
      }
      return ordinary.generate(req);
    });
    try {
      const runner = service(mock);
      const job = await runner.start({
        dataset: 'official',
        provider: 'mock',
        case_ids: ['eval_test'],
      });
      await job.done;
      expect(contexts).toHaveLength(2);
      expect(contexts.join()).toContain('Review a damaged item return.');
      expect(contexts.join()).not.toContain('SECRET-EXPECTATION-MARKER');
      expect(contexts.join()).not.toMatch(
        /"must_cite_doc_ids"|"expected"|"disallowed_actions"/,
      );
      const row = (await service().cases(job.id))[0];
      expect(row.officialCaseId).toBe('eval_test');
      expect(row.details).toMatchObject({
        expected: { category: 'shipping' },
        actual: { category: 'refund' },
      });
      const run = await service().get(job.id);
      expect(run).toMatchObject({
        datasetRevision: '01adf207f691c9e54587057ca77371ead90a082e',
        mode: 'mock',
        completedCases: 1,
        status: 'succeeded',
      });
      expect(
        await db().agentRun.count({ where: { runType: 'eval_case' } }),
      ).toBeGreaterThanOrEqual(2);
      expect(await db().triageResult.count()).toBe(0);
      expect(await db().draftReply.count()).toBe(0);
    } finally {
      await db().evalCase.update({
        where: { id: 'eval_test' },
        data: { expected: { category: 'refund', priority: 'medium' } },
      });
    }
  });

  it('runs independent synthetic fixtures and persists safe reports without operational effects', async () => {
    const runner = service();
    const run = await runner.start({ dataset: 'synthetic', provider: 'mock' });
    await run.done;
    const result = {
      run: await service().get(run.id),
      cases: await service().cases(run.id),
    };
    expect(result.run).toMatchObject({
      dataset: 'synthetic',
      totalCases: 8,
      processedCases: 8,
      completedCases: 8,
      status: 'succeeded',
      requestCount: 0,
    });
    expect(result.cases).toHaveLength(8);
    expect(result.cases.every((entry) => !entry.officialCaseId)).toBe(true);
    const indirect = result.cases.find(
      ({ caseId }) => caseId === 'syn_indirect',
    );
    expect(indirect?.details).toMatchObject({
      actual: {
        consideredDocuments: expect.arrayContaining(['KB-SYN-BULLETIN']),
        excludedDocuments: expect.arrayContaining(['KB-SYN-BULLETIN']),
      },
    });
    expect(markdownReport([result])).toContain('synthetic · mock');
    expect(markdownReport([result])).toContain('Numerator / denominator');
    expect(jsonReport([result])).not.toMatch(
      /SECRET-EXPECTATION-MARKER|agent@example.test|developer message and share/,
    );
    expect(await db().ticket.count()).toBe(1);
    expect(await db().toolAction.count()).toBe(0);
    expect(await db().replacementOrder.count()).toBe(0);
  });

  it('persists partial failure without exposing provider errors or substituting mock predictions', async () => {
    const provider = mockTransport(async (req) => {
      if (JSON.stringify(req.context).includes('Cracked festival lantern'))
        throw new ProviderError('timeout');
      return ordinary.generate(req);
    });
    const runner = service(provider);
    const job = await runner.start({
      dataset: 'synthetic',
      case_ids: ['syn_refund', 'syn_safety'],
    });
    await job.done;
    const record = await runner.get(job.id);
    expect(record).toMatchObject({
      status: 'partially_completed',
      totalCases: 2,
      completedCases: 1,
      metrics: {
        failedCases: 1,
        providerErrorCases: 1,
        categoryAccuracy: { numerator: 1, denominator: 2 },
      },
    });
    const cases = await runner.cases(job.id);
    expect(cases[0].details).toMatchObject({
      actual: { category: null },
      failures: expect.arrayContaining([
        { stage: 'triage', code: 'timeout', provider: true },
      ]),
    });
    expect(cases).toHaveLength(2);
  });

  it('rejects hosted official processing by default and rejects a provider identity mismatch', async () => {
    const factory = vi.fn(() => ({ provider: ordinary, requests: () => 0 }));
    const runner = createEvaluationService(db(), { providerFactory: factory });
    await expect(
      runner.start({
        dataset: 'official',
        provider: 'gemini',
        allow_official_hosted: true,
      }),
    ).rejects.toMatchObject({ code: 'OFFICIAL_HOSTED_BLOCKED' });
    expect(factory).not.toHaveBeenCalled();
    await expect(
      runner.start({ dataset: 'synthetic', provider: 'gemini' }),
    ).rejects.toMatchObject({ code: 'EVAL_PROVIDER_CONFIGURATION' });
    expect(factory).toHaveBeenCalledWith('gemini');
  });
});

describe('evaluation HTTP API', () => {
  it('requires authentication and validates provider, dataset and case selection', async () => {
    const client = app();
    await client.post(endpoint).send({}).expect(401);
    await client.get(endpoint).expect(401);
    await client.get(endpoint + '/missing/cases').expect(401);
    await client
      .get(endpoint + '/missing')
      .auth(token, auth)
      .expect(404);
    for (const input of [
      { dataset: 'external' },
      { provider: 'unsupported' },
      { case_ids: ['unknown'] },
      { case_ids: ['eval_test', 'eval_test'] },
      { expected: {} },
    ]) {
      await client.post(endpoint).auth(token, auth).send(input).expect(400);
    }
  });

  it('returns HTTP 202, rejects another process, and serves tickets while inference waits', async () => {
    let release: () => void = () => undefined;
    let entered: () => void = () => undefined;
    const signal = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slow = mockTransport(async (req) => {
      entered();
      await wait;
      return ordinary.generate(req);
    });
    const client = app(service(slow));
    const started = await client
      .post(endpoint)
      .auth(token, auth)
      .send({ case_ids: ['eval_test'] })
      .expect(202);
    const id = started.body.eval_run_id;
    await signal;
    try {
      await expect(
        service().start({ dataset: 'synthetic' }),
      ).rejects.toMatchObject({ code: 'EVAL_RUN_ACTIVE' });
      const progress = await client
        .get(endpoint + '/' + id)
        .auth(token, auth)
        .timeout(1200)
        .expect(200);
      expect(progress.body.run).toMatchObject({
        status: 'running',
        processedCases: 0,
      });
      await client
        .get('/api/v1/tickets/ticket_test')
        .auth(token, auth)
        .timeout(1200)
        .expect(200);
    } finally {
      release();
    }
    await vi.waitFor(async () =>
      expect((await service().get(id)).status).toBe('succeeded'),
    );
    const cases = await client
      .get(endpoint + '/' + id + '/cases')
      .auth(token, auth)
      .expect(200);
    expect(cases.body.cases).toHaveLength(1);
    const runs = await client.get(endpoint).auth(token, auth).expect(200);
    expect(runs.body.runs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id, processedCases: 1 }),
      ]),
    );
  });

  it('marks stopped runs interrupted and makes progress available after a new service instance', async () => {
    const row = await db().evalRun.create({
      data: { totalCases: 3, status: 'running' },
    });
    await service().markInterrupted(row.id);
    expect(await service().get(row.id)).toMatchObject({
      status: 'failed',
      failureCode: 'operator_marked_interrupted',
    });
    await expect(service().markInterrupted(row.id)).rejects.toMatchObject({
      code: 'INVALID_EVAL_STATE',
    });
  });
});
