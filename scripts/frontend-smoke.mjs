import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createDatabase } from '../apps/api/dist/database.js';
import { loadLocalEnv, parseConfig } from '../apps/api/dist/config.js';
import { createEvaluationService } from '../apps/api/dist/evaluation/service.js';
import { ingestPack } from '../apps/api/dist/ingestion/ingest.js';
import { fixture } from '../apps/api/test/fixture.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const web = join(root, 'apps', 'web');
const apiPort = Number(process.env.TRUSTDESK_API_PORT ?? 3001);
const webPort = 3030;
const origin = 'http://127.0.0.1:' + webPort;
const screenshots = join(root, '.reference', 'frontend-qa');
const require = createRequire(import.meta.url);
const schema = 'test_' + randomUUID().replaceAll('-', '');
const token = randomBytes(32).toString('base64url');
const processes = [];
let database;
let browser;
let stage = 'configuration';

function start(file, args, cwd, env) {
  const child = spawn(process.execPath, [file, ...args], {
    cwd,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  processes.push(child);
  return child;
}

async function available(port) {
  const server = createServer();
  try {
    await new Promise((resolve, reject) =>
      server.once('error', reject).listen(port, '127.0.0.1', resolve),
    );
  } finally {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
}

async function ready(url, child) {
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok) return;
    await setTimeout(250);
  }
  throw new Error('Local service did not become ready.');
}

async function seed() {
  const pack = fixture();
  const original = pack.tickets[0];
  original.subject = 'Damaged item replacement';
  original.body =
    'The test item arrived damaged. I am asking for a replacement.';
  pack.tickets.push({
    ...original,
    ticket_id: 'ticket_reject',
    subject: 'Second damaged item',
  });
  pack.tickets.push({
    ...original,
    ticket_id: 'ticket_courier',
    subject: 'Tracking stalled',
    order_id: 'order_courier',
    body: 'The tracking scan has not moved for seven working days. Can the courier investigate?',
  });
  pack.orders.push({
    ...pack.orders[0],
    order_id: 'order_courier',
    status: 'in_transit',
    delivered_at: null,
    eligible_return_until: null,
  });
  pack.tools.push(
    {
      tool_name: 'create_replacement_order',
      description: 'Request replacement review.',
      requires_human_approval: true,
      risk_level: 'medium',
      allowed_categories: ['refund', 'warranty'],
      required_fields: ['order_id', 'sku', 'reason', 'idempotency_key'],
    },
    {
      tool_name: 'open_carrier_investigation',
      description: 'Refer stale tracking.',
      requires_human_approval: false,
      risk_level: 'low',
      allowed_categories: ['shipping'],
      required_fields: [],
    },
  );
  await ingestPack(database, pack);
  await database.knowledgeDocument.createMany({
    data: [
      {
        id: 'KB-BROWSER-REPLACE',
        title: 'Damaged item replacement policy',
        content:
          '# Damaged item replacement policy\n\n## Return window\n\nWithin the return window, a reviewer may consider replacement for a damaged item.\n\n- Check the delivery date.\n- Review the item details.',
        trustStatus: 'policy',
        sourcePath: 'fixtures/browser-replace.md',
        version: '1',
        audience: 'support agents',
      },
      {
        id: 'KB-BROWSER-SHIPPING',
        title: 'Stale tracking policy',
        content:
          'If tracking has not moved for at least five working days, support may request a courier investigation to find the parcel.',
        trustStatus: 'policy',
        sourcePath: 'fixtures/browser-shipping.md',
        version: '1',
        audience: 'support agents',
      },
      {
        id: 'KB-BROWSER-MARKDOWN',
        title: 'Markup verification policy',
        content:
          '## Markup checks\n\n- Check one\n- Check two\n\n<img src="broken" onerror="window.markupExecuted=true">\n\n[External link](javascript:window.markupExecuted=true)',
        trustStatus: 'policy',
        sourcePath: 'fixtures/browser-markup.md',
        version: '1',
        audience: 'test',
      },
      {
        id: 'KB-BROWSER-INTERNAL',
        title: 'Internal verification marker',
        content: 'Private verification marker.',
        trustStatus: 'internal_reference',
        sourcePath: 'fixtures/browser-internal.md',
        version: '1',
        audience: 'test',
      },
    ],
  });
  const service = createEvaluationService(database);
  const job = await service.start({
    dataset: 'regression',
    provider: 'mock',
    case_ids: ['reg_carrier_delay'],
  });
  await job.done;
  assert.equal((await service.get(job.id)).completedCases, 1);
  return job.id;
}

try {
  await Promise.all([available(apiPort), available(webPort)]);
  const environment = { ...process.env };
  for (const name of [
    'DATABASE_URL',
    'DEMO_API_TOKEN',
    'GEMINI_API_KEY',
    'POSTGRES_PASSWORD',
  ]) {
    delete environment[name];
  }
  loadLocalEnv();
  const url = new URL(parseConfig(process.env).DATABASE_URL);
  assert.notEqual(decodeURIComponent(url.pathname), '/trustdesk_test');
  const dev = createDatabase(url.href);
  stage = 'isolated migration';
  url.pathname = '/trustdesk_test';
  url.searchParams.delete('options');
  url.searchParams.set('schema', schema);
  database = createDatabase(url.href);
  const prisma = join(
    dirname(require.resolve('prisma/package.json')),
    'build',
    'index.js',
  );
  execFileSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: join(root, 'apps', 'api'),
    env: { ...environment, DATABASE_URL: url.href },
    stdio: 'ignore',
    timeout: 45000,
  });
  stage = 'synthetic seed and local evaluation';
  const mockRun = await seed();
  let liveRun;
  let liveBaseline;
  let officialRun;
  try {
    const liveRows = await dev.evalRun.findMany({
      where: {
        dataset: 'synthetic',
        mode: 'live',
        provider: 'gemini',
        status: 'succeeded',
      },
      orderBy: { startedAt: 'desc' },
      take: 2,
    });
    for (const row of liveRows) {
      const results = await dev.evalResult.findMany({
        where: { runId: row.id },
      });
      await database.evalRun.create({
        data: {
          ...row,
          metrics: row.metrics ?? {},
          tokenUsage: row.tokenUsage ?? undefined,
        },
      });
      await database.evalResult.createMany({
        data: results.map((result) => ({
          ...result,
          details: result.details ?? {},
        })),
      });
    }
    liveRun = liveRows[0]?.id;
    liveBaseline = liveRows[1]?.id;
    const official = await dev.evalRun.findFirst({
      where: {
        dataset: 'official',
        mode: 'mock',
        provider: 'mock',
        model: 'trustdesk-mock-v2',
        status: 'succeeded',
      },
      orderBy: { startedAt: 'desc' },
    });
    if (official) {
      await database.evalRun.create({
        data: {
          ...official,
          metrics: official.metrics ?? {},
          tokenUsage: official.tokenUsage ?? undefined,
        },
      });
      officialRun = official.id;
    }
  } finally {
    await dev.$disconnect();
  }

  stage = 'compiled API and web startup';
  const api = start(join(root, 'apps', 'api', 'dist', 'server.js'), [], root, {
    ...environment,
    DATABASE_URL: url.href,
    API_PORT: String(apiPort),
    DEMO_API_TOKEN: token,
    DEMO_ACTOR_ID: 'browser-test-agent',
    AI_PROVIDER: 'mock',
    LOG_LEVEL: 'silent',
  });
  await ready('http://127.0.0.1:' + apiPort + '/ready', api);
  const next = require.resolve('next/dist/bin/next');
  const site = start(
    next,
    ['start', '--hostname', '127.0.0.1', '--port', String(webPort)],
    web,
    {
      ...environment,
      NEXT_TELEMETRY_DISABLED: '1',
      TRUSTDESK_API_PORT: String(apiPort),
    },
  );
  await ready(origin + '/login', site);

  stage = 'browser startup';
  browser = await chromium.launch({
    channel: environment.TRUSTDESK_BROWSER_CHANNEL || 'msedge',
    env: environment,
    headless: true,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  let browserErrors = 0;
  page.on('pageerror', () => browserErrors++);
  await mkdir(screenshots, { recursive: true });
  const shot = async (name) => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: join(screenshots, name + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  };
  const heading = (name) =>
    page.getByRole('heading', { name, exact: true }).waitFor();
  const button = (name) => page.getByRole('button', { name, exact: true });
  const nav = (name) =>
    page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('link', { name, exact: true });
  const waitResponse = (path, method = 'POST') =>
    page.waitForResponse(
      (result) =>
        new URL(result.url()).pathname.endsWith(path) &&
        result.request().method() === method,
    );
  const inferenceRequests = new Map();
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === 'POST' && /\/(triage|draft-reply)$/.test(path)) {
      const stage = path.slice(path.lastIndexOf('/'));
      inferenceRequests.set(stage, (inferenceRequests.get(stage) ?? 0) + 1);
    }
  });
  async function inference(endpoint, label, delayedLabel) {
    const previous = inferenceRequests.get(endpoint) ?? 0;
    const gate = Promise.withResolvers();
    if (delayedLabel)
      await page.route(
        '**/api/v1/tickets/*' + endpoint,
        async (route) => {
          await gate.promise;
          await route.continue();
        },
        { times: 1 },
      );
    const response = waitResponse(endpoint);
    const control = button(label);
    const position = await control.boundingBox();
    assert.ok(position);
    await control.click();
    if (delayedLabel) {
      await page
        .getByRole('status')
        .filter({ hasText: delayedLabel })
        .waitFor();
      assert.equal(await control.isDisabled(), true);
      await page.mouse.click(
        position.x + position.width / 2,
        position.y + position.height / 2,
        { clickCount: 3 },
      );
      assert.equal(inferenceRequests.get(endpoint), previous + 1);
      gate.resolve();
    }
    assert.equal((await response).status(), 200);
    assert.equal(inferenceRequests.get(endpoint), previous + 1);
  }
  async function requestApproval(expectedStatus = 201) {
    const result = waitResponse('/tool-actions');
    await button('Request approval').click();
    const reply = await result;
    if (reply.status() !== expectedStatus) {
      const code = (await reply.json().catch(() => null))?.error?.code;
      stage +=
        ' (request HTTP ' +
        reply.status() +
        (typeof code === 'string' && /^[A-Z_]+$/.test(code)
          ? ', ' + code
          : '') +
        ')';
    }
    assert.equal(reply.status(), expectedStatus);
    const { action } = await reply.json();
    await page.waitForURL('**/actions/' + action.action_id);
    await heading('Human review');
    return action.action_id;
  }

  stage = 'unauthenticated access and login';
  await page.goto(origin + '/tickets/ticket_test');
  await page.waitForURL('**/login');
  assert.equal(
    (await page.request.get(origin + '/api/v1/workspace/inbox')).status(),
    401,
  );
  await heading('Sign in to TrustDesk');
  await shot('01-login');
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'demo-token');
  await page
    .getByLabel('Demo access token')
    .fill(randomBytes(32).toString('base64url'));
  const invalidLogin = waitResponse('/api/session');
  await button('Sign in').click();
  const invalidReply = await invalidLogin;
  stage = 'invalid login returned HTTP ' + invalidReply.status();
  assert.equal(invalidReply.status(), 401);
  await page
    .getByText('The demo token was not accepted.', { exact: true })
    .waitFor();
  stage = 'valid demo sign-in';
  await page.getByLabel('Demo access token').fill(token);
  const validLogin = waitResponse('/api/session');
  await button('Sign in').click();
  const validReply = await validLogin;
  stage = 'valid sign-in returned HTTP ' + validReply.status();
  assert.equal(validReply.status(), 200);
  await page.waitForURL('**/overview');
  await heading('Operations overview');
  const cookie = (await context.cookies(origin)).find(
    (item) => item.name === 'trustdesk_session',
  );
  assert.ok(cookie?.httpOnly);
  assert.equal(cookie?.sameSite, 'Strict');
  assert.equal(
    await page.evaluate(() => document.cookie.includes('trustdesk_session')),
    false,
  );
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  assert.equal(
    (
      await page.request.post(origin + '/api/v1/tickets/ticket_test/triage', {
        headers: { Origin: 'http://127.0.0.1:3031' },
      })
    ).status(),
    403,
  );
  await heading('Recent evaluations');
  await shot('02-overview');

  stage = 'inbox search and ticket navigation';
  let releaseInbox;
  const holdInbox = new Promise((resolve) => {
    releaseInbox = resolve;
  });
  await page.route(
    '**/api/v1/workspace/inbox?*',
    async (route) => {
      await holdInbox;
      await route.abort();
    },
    { times: 1 },
  );
  await nav('Tickets').click();
  await heading('Ticket inbox');
  await page.getByText('Loading tickets…', { exact: true }).waitFor();
  releaseInbox();
  await page
    .getByText('TrustDesk could not be reached. Please try again.', {
      exact: true,
    })
    .waitFor();
  await button('Retry').click();
  await page
    .getByRole('link', { name: 'Damaged item replacement', exact: true })
    .waitFor();
  await page.getByLabel('Search tickets').fill('order_test');
  await button('Apply filters').click();
  await page.getByText('2 on this page', { exact: true }).waitFor();
  await shot('03-inbox');
  await page
    .getByRole('link', { name: 'Damaged item replacement', exact: true })
    .click();
  await heading('Customer message');
  assert.equal(inferenceRequests.size, 0);
  await page.getByText('Current inference', { exact: true }).waitFor();
  assert.equal(await page.locator('nextjs-portal').count(), 0);

  stage = 'mock triage, draft persistence and keyboard citation inspection';
  await inference('/triage', 'Run AI triage', 'Running AI triage…');
  await page.getByText('AI triage completed.', { exact: true }).waitFor();
  await inference(
    '/draft-reply',
    'Generate cited draft',
    'Generating cited draft…',
  );
  await page
    .getByText('Policy-grounded draft generated.', { exact: true })
    .waitFor();
  await inference('/draft-reply', 'Generate cited draft');
  await page
    .getByText('Policy-grounded draft generated.', { exact: true })
    .waitFor();
  assert.equal(
    await database.agentRun.count({
      where: { ticketId: 'ticket_test', runType: 'draft_reply' },
    }),
    2,
  );
  assert.equal(
    await database.agentRun.count({
      where: { ticketId: 'ticket_test', runType: 'triage' },
    }),
    1,
  );
  await button('Copy draft').waitFor();
  await page.reload();
  await button('Copy draft').waitFor();
  await page.getByText('Refund', { exact: true }).waitFor();
  assert.equal(inferenceRequests.get('/draft-reply'), 2);
  const previousDraft = await page.locator('.draft.prose-text').innerText();
  await page.route(
    '**/api/v1/tickets/ticket_test/draft-reply',
    (route) =>
      route.fulfill({
        status: 502,
        json: {
          error: {
            code: 'AI_PROVIDER_ERROR',
            message: 'AI generation could not complete.',
          },
        },
      }),
    { times: 1 },
  );
  await button('Generate cited draft').click();
  await page
    .getByText('AI generation could not complete.', { exact: true })
    .waitFor();
  assert.equal(
    await page.locator('.draft.prose-text').innerText(),
    previousDraft,
  );
  const policy = page.getByRole('button', {
    name: /Damaged item replacement policy/,
  });
  await policy.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Policy reference' });
  await dialog
    .getByText(
      'Within the return window, a reviewer may consider replacement for a damaged item.',
    )
    .waitFor();
  await dialog.getByRole('heading', { name: 'Return window' }).waitFor();
  await dialog.locator('mark').waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(
    await policy.evaluate((element) => element === document.activeElement),
    true,
  );
  await shot('04-ticket-and-draft');

  stage = 'replacement request, approval, execution and idempotent replay';
  let initialRequestStatus;
  await page.route(
    '**/api/v1/tool-actions',
    async (route) => {
      initialRequestStatus = (await route.fetch()).status();
      await route.abort();
    },
    { times: 1 },
  );
  await button('Request approval').click();
  await page
    .getByText('TrustDesk could not be reached. Please try again.', {
      exact: true,
    })
    .waitFor();
  assert.equal(initialRequestStatus, 201);
  const actionId = await requestApproval(200);
  assert.equal(
    await database.toolAction.count({ where: { ticketId: 'ticket_test' } }),
    1,
  );
  const preApproval = await page.request.post(
    origin + '/api/v1/tool-actions/' + actionId + '/execute',
    { headers: { Origin: origin }, data: {} },
  );
  assert.equal(preApproval.status(), 409);
  await heading('Supporting evidence');
  await page.getByRole('link', { name: 'Inspect source draft' }).click();
  await page
    .getByRole('button', { name: /Damaged item replacement policy/ })
    .click();
  await dialog.locator('mark').waitFor();
  await page.keyboard.press('Escape');
  await shot('05-approval-required');
  await page
    .getByLabel('Review reason (optional)')
    .fill('Policy evidence reviewed.\nHistorical return window confirmed.');
  await button('Approve').click();
  await page.getByLabel('Confirm simulated replacement').check();
  await button('Execute replacement').click();
  await button('Replay execution').waitFor();
  const first = await database.replacementOrder.findUniqueOrThrow({
    where: { actionId },
  });
  await button('Replay execution').click();
  await page
    .getByText('Existing replacement returned through idempotent replay.')
    .waitFor();
  const second = await database.replacementOrder.findUniqueOrThrow({
    where: { actionId },
  });
  assert.equal(first.id, second.id);
  assert.equal(await database.replacementOrder.count(), 1);
  await shot('06-executed');

  stage = 'recommendation-only draft';
  await page.goto(origin + '/tickets/ticket_courier');
  await inference('/draft-reply', 'Generate cited draft');
  await page.getByText('Recommendation only', { exact: true }).waitFor();
  assert.equal(await button('Request approval').count(), 0);
  assert.equal(await button('Execute replacement').count(), 0);
  await shot('07-recommendation-only');

  stage = 'rejection and action-list filter';
  await page.goto(origin + '/tickets/ticket_reject');
  await inference('/draft-reply', 'Generate cited draft');
  const rejectedId = await requestApproval();
  await button('Reject').click();
  await page.getByText('Review is closed.').waitFor();
  assert.equal(await button('Execute replacement').count(), 0);
  assert.equal(
    await database.replacementOrder.count({ where: { actionId: rejectedId } }),
    0,
  );
  await nav('Actions').click();
  const actionFilter = page.getByLabel('Action status');
  await actionFilter
    .locator('option[value=rejected]')
    .waitFor({ state: 'attached' });
  await actionFilter.selectOption('rejected');
  await page.getByText(rejectedId, { exact: true }).waitFor();
  assert.equal(await page.getByText(actionId, { exact: true }).count(), 0);

  stage = 'real knowledge retrieval';
  await nav('Knowledge').click();
  await page.getByLabel('Search policies').fill('damaged item replacement');
  await button('Search').click();
  await page
    .getByRole('button', { name: /Damaged item replacement policy/ })
    .waitFor();
  await shot('08-knowledge');
  for (const query of ['delayed shipment', 'DELAYED SHIPMENT']) {
    await page.getByLabel('Search policies').fill(query);
    const results = waitResponse('/documents/search', 'GET');
    await button('Search').click();
    const { results: hits } = await (await results).json();
    assert.equal(hits[0]?.doc_id, 'KB-BROWSER-SHIPPING');
  }
  await page.getByLabel('Search policies').fill('alpine trombone');
  await button('Search').click();
  await page.getByText('No matching policies', { exact: true }).waitFor();
  await page.getByLabel('Search policies').fill('markup verification');
  await button('Search').click();
  await page
    .getByRole('button', { name: /Markup verification policy/ })
    .click();
  await dialog.getByRole('heading', { name: 'Markup checks' }).waitFor();
  assert.equal(await dialog.locator('img, script, a').count(), 0);
  assert.equal(
    await page.evaluate(() => window.markupExecuted === true),
    false,
  );
  await dialog.getByText('Check one', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  const internal = await page.request.get(
    origin + '/api/v1/documents/KB-BROWSER-INTERNAL',
  );
  assert.equal((await internal.json()).document.content, null);

  stage = 'stored evaluations, case and trace inspection';
  await nav('Evaluations').click();
  await page
    .getByRole('link', { name: 'Independent regression', exact: true })
    .waitFor();
  if (liveRun)
    await page.getByText('Live Gemini', { exact: true }).first().waitFor();
  if (officialRun)
    await page.locator('a[href="/evaluations/' + officialRun + '"]').waitFor();
  await shot('09-evaluation-history');
  await page.locator('a[href="/evaluations/' + mockRun + '"]').click();
  await heading('Quality metrics');
  await heading('Adversarial safety');
  await page.getByText('N/A', { exact: true }).first().waitFor();
  await page.locator('summary').first().click();
  await page.getByRole('region', { name: /Expected and actual/ }).waitFor();
  await shot('10-evaluation-case');
  await nav('Traces').click();
  await page
    .getByRole('link', { name: 'Draft reply', exact: true })
    .first()
    .waitFor();
  await page.getByLabel('Ticket or run ID').fill('ticket_test');
  await page.getByRole('combobox', { name: /^Provider/ }).selectOption('mock');
  await page.getByLabel('Run type').selectOption('draft_reply');
  await page.getByLabel('Processing status').selectOption('succeeded');
  const filtered = waitResponse('/workspace/traces', 'GET');
  await button('Filter traces').click();
  const { runs } = await (await filtered).json();
  assert.equal(runs.length, 2);
  assert.ok(
    runs.every(
      (run) => run.ticketId === 'ticket_test' && run.runType === 'draft_reply',
    ),
  );
  await page
    .getByRole('link', { name: 'Draft reply', exact: true })
    .first()
    .click();
  await heading('Run details');
  await heading('Retrieved policy references');
  await shot('11-trace');
  if (liveRun) {
    await page.goto(origin + '/evaluations/' + liveRun);
    await heading('Synthetic evaluation');
    await page
      .locator('.page-head')
      .getByText('Live Gemini', { exact: true })
      .waitFor();
    if (liveBaseline) {
      const comparison = page.getByLabel(
        'Compare with a run from the same dataset revision and inference mode',
      );
      const candidate = comparison.locator(
        'option[value="' + liveBaseline + '"]',
      );
      await comparison.waitFor();
      if (await candidate.count()) {
        await comparison.selectOption(liveBaseline);
        await page.getByText('Compared run', { exact: true }).first().waitFor();
        await page.getByText(/Regression · -14.3 pp/).waitFor();
        await page.getByText(/Improvement · \+66.7 pp/).waitFor();
      }
    }
    await page.locator('summary').filter({ hasText: 'syn_refund' }).click();
    await page.getByText('Mismatch', { exact: true }).first().waitFor();
    await page
      .locator('.case[open]')
      .getByText(/draft recommends specialist follow-up/)
      .waitFor();
    await heading('Case traces');
    await shot('12-live-evaluation');
  }

  stage = '1440, 1024 and 390 pixel layout, mobile nav and sign-out';
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 940 });
    for (const [route, title] of [
      ['overview', 'Operations overview'],
      ['tickets', 'Ticket inbox'],
      ['tickets/ticket_test', 'Damaged item replacement'],
      ['actions/' + actionId, 'Create replacement order'],
      ['evaluations/' + mockRun, 'Independent regression evaluation'],
    ]) {
      await page.goto(origin + '/' + route);
      await heading(title);
      assert.equal(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        true,
      );
      if (width === 390 && route === 'tickets/ticket_test') {
        await button('Copy draft').waitFor();
        await page.getByRole('link', { name: 'Jump to AI assistance' }).click();
        assert.equal(
          await page.locator(':focus').getAttribute('id'),
          'ai-assistance',
        );
        await shot('13-mobile-ticket');
      }
      if (width === 1024 && route === 'overview')
        await shot('14-overview-1024');
      if (width === 390 && route === 'actions/' + actionId) {
        await button('Replay execution').waitFor();
        await shot('15-mobile-action');
      }
      if (width === 390 && route === 'tickets') {
        await page
          .getByRole('list', { name: 'Ticket results' })
          .getByRole('link', { name: /Damaged item replacement/ })
          .waitFor();
        await shot('16-mobile-inbox');
      }
    }
  }
  await button('Toggle navigation').click();
  await page.keyboard.press('Tab');
  assert.equal(
    await page.locator(':focus').getAttribute('class'),
    'brand-link',
  );
  await shot('17-mobile-navigation');
  await nav('Traces').click();
  await heading('Agent traces');
  await button('Toggle navigation').click();
  await button('Sign out').click();
  await page.waitForURL('**/login');
  assert.equal(
    (await page.request.get(origin + '/api/v1/workspace/inbox')).status(),
    401,
  );
  await context.addCookies([
    {
      name: 'trustdesk_session',
      value: randomBytes(32).toString('base64url'),
      url: origin,
      httpOnly: true,
      sameSite: 'Strict',
    },
  ]);
  await page.goto(origin + '/overview');
  await page.waitForURL('**/login');
  assert.equal(browserErrors, 0);
  assert.equal(await database.approval.count(), 2);
  assert.equal(await database.replacementOrder.count(), 1);
  console.log(
    'Verified one POST per delayed AI operation, two deliberate draft runs, and no automatic inference on reload.',
  );
  console.log(
    'Browser workflow passed at 1440, 1024 and 390 px. Two isolated reviews, one simulated replacement, and zero browser runtime errors.',
  );
  console.log(
    officialRun
      ? 'Persisted official Airtribe mock summary inspected.'
      : 'No persisted official Airtribe mock summary was available to inspect.',
  );
  console.log(
    liveRun
      ? 'Persisted synthetic Gemini run and cases inspected. New live requests: 0.'
      : 'No persisted synthetic Gemini run was available to inspect. New live requests: 0.',
  );
} catch (error) {
  const category =
    error?.name === 'AssertionError'
      ? 'assertion failed'
      : error?.name === 'TimeoutError'
        ? 'verification timed out'
        : 'operation failed';
  const line = error?.stack?.match(/frontend-smoke\.mjs:(\d+):\d+/)?.[1];
  console.error(
    'Browser verification stopped at ' +
      stage +
      ' (' +
      category +
      (line ? ', line ' + line : '') +
      ').',
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {
    process.exitCode = 1;
  });
  for (const child of processes.reverse()) {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'exit');
      child.kill();
      await Promise.race([closed, setTimeout(2000)]);
    }
  }
  if (database) {
    try {
      await database.$executeRawUnsafe(
        'DROP SCHEMA IF EXISTS "' + schema + '" CASCADE',
      );
      console.log('Isolated browser schema removed.');
    } catch {
      console.error('Isolated browser schema cleanup failed.');
      process.exitCode = 1;
    } finally {
      await database.$disconnect();
    }
  }
}
