import { spawn, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  loadLocalEnv,
  parseConfig,
  parseDemoAuth,
} from '../apps/api/dist/config.js';
import { createDatabase } from '../apps/api/dist/database.js';
import { createEvaluationService } from '../apps/api/dist/evaluation/service.js';
import { ingestPack } from '../apps/api/dist/ingestion/ingest.js';
import { loadPack } from '../apps/api/dist/ingestion/pack.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const web = join(root, 'apps', 'web');
const require = createRequire(import.meta.url);
const apiPort = 3042;
const webPort = 3043;
const children = [];
const environment = { ...process.env };
for (const name of [
  'DATABASE_URL',
  'DEMO_API_TOKEN',
  'GEMINI_API_KEY',
  'POSTGRES_PASSWORD',
])
  delete environment[name];
let database;
let stage = 'production build and local ports';
const stop = Promise.withResolvers();
process.once('SIGINT', stop.resolve);
process.once('SIGTERM', stop.resolve);

async function freePort(port) {
  const server = createServer();
  await new Promise((resolve, reject) =>
    server.once('error', reject).listen(port, '127.0.0.1', resolve),
  );
  await new Promise((resolve) => server.close(resolve));
}

function launch(file, args, cwd, env) {
  const child = spawn(process.execPath, [file, ...args], {
    cwd,
    env,
    stdio: 'ignore',
    windowsHide: true,
  });
  children.push(child);
  return child;
}
async function waitFor(url) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (children.some((child) => child.exitCode !== null)) break;
    const response = await fetch(url, {
      signal: AbortSignal.timeout(1000),
    }).catch(() => null);
    if (response?.ok) return;
    await setTimeout(250);
  }
  throw new Error('Local services did not become ready.');
}

try {
  const routes = await readFile(
    join(web, '.next', 'routes-manifest.json'),
    'utf8',
  );
  if (!routes.includes('http://127.0.0.1:3042/api/v1/'))
    throw new Error('Build with the demo API port.');
  await Promise.all([freePort(apiPort), freePort(webPort)]);
  stage = 'configuration';
  loadLocalEnv();
  const url = new URL(parseConfig(process.env).DATABASE_URL);
  const { token, actorId } = parseDemoAuth(process.env);
  if (decodeURIComponent(url.pathname) === '/trustdesk_test')
    throw new Error('Configure the normal application database.');
  const schema = 'demo_' + randomUUID().replaceAll('-', '');
  url.pathname = '/trustdesk_test';
  url.searchParams.delete('options');
  url.searchParams.set('schema', schema);
  database = createDatabase(url.href);

  stage = 'isolated migrations and permitted seed';
  const cli = join(
    dirname(require.resolve('prisma/package.json')),
    'build',
    'index.js',
  );
  execFileSync(process.execPath, [cli, 'migrate', 'deploy'], {
    cwd: join(root, 'apps', 'api'),
    stdio: 'ignore',
    timeout: 45000,
    env: { ...environment, DATABASE_URL: url.href },
  });
  console.log('Demo schema: ' + schema);
  const counts = await ingestPack(
    database,
    await loadPack(join(root, '.reference', 'airtribe', 'data')),
  );
  stage = 'local official evaluation';
  const evaluations = createEvaluationService(database);
  const result = await evaluations.start({
    dataset: 'official',
    provider: 'mock',
  });
  await result.done;
  const run = await evaluations.get(result.id);
  if (
    run.status !== 'succeeded' ||
    run.requestCount !== 0 ||
    (await database.toolAction.count())
  )
    throw new Error('Demo initialization failed.');
  console.log(
    'Seeded ' +
      counts.tickets +
      ' tickets and completed the local mock evaluation.',
  );

  stage = 'local production services';
  launch(join(root, 'apps', 'api', 'dist', 'server.js'), [], root, {
    ...environment,
    API_PORT: String(apiPort),
    DATABASE_URL: url.href,
    AI_PROVIDER: 'mock',
    DEMO_API_TOKEN: token,
    DEMO_ACTOR_ID: actorId,
    LOG_LEVEL: 'silent',
  });
  await waitFor('http://127.0.0.1:' + apiPort + '/ready');
  launch(
    require.resolve('next/dist/bin/next'),
    ['start', '--hostname', '127.0.0.1', '--port', String(webPort)],
    web,
    {
      ...environment,
      TRUSTDESK_API_PORT: String(apiPort),
      NEXT_TELEMETRY_DISABLED: '1',
    },
  );
  await waitFor('http://127.0.0.1:' + webPort + '/login');
  const origin = 'http://127.0.0.1:' + webPort;
  if (process.argv.includes('--smoke')) {
    stage = 'authenticated demo smoke check';
    const session = await fetch(origin + '/api/session', {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const cookie = session.headers.get('set-cookie')?.split(';', 1)[0];
    if (!session.ok || !cookie) throw new Error('Demo sign-in failed.');
    const response = await fetch(origin + '/api/v1/workspace/overview', {
      headers: { Cookie: cookie },
    });
    const overview = response.ok ? await response.json() : null;
    if (
      !overview ||
      overview.tickets !== counts.tickets ||
      overview.actions.pending ||
      overview.actions.approved ||
      overview.actions.executed ||
      !overview.evaluations.some((evaluation) => evaluation.id === result.id)
    ) {
      throw new Error('Demo overview verification failed.');
    }
    console.log(
      'Demo production smoke passed. Authentication, clean overview and persisted mock evaluation verified.',
    );
  } else {
    console.log(
      'Demo ready at ' +
        origin +
        '/login. Use your configured demo token. Ctrl+C stops these services.',
    );
    const unexpectedExit = await Promise.race([
      stop.promise.then(() => false),
      ...children.map((child) => once(child, 'exit').then(() => true)),
    ]);
    if (unexpectedExit) throw new Error('A demo service exited.');
  }
} catch {
  console.error('Demo stopped at ' + stage + '. Check the reproduction guide.');
  process.exitCode = 1;
} finally {
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) continue;
    const exited = once(child, 'exit');
    child.kill();
    await Promise.race([exited, setTimeout(2000)]);
  }
  await database?.$disconnect();
}
