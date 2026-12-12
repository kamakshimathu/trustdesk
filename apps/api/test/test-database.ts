import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import { loadLocalEnv, parseConfig } from '../src/config.js';
import { createDatabase } from '../src/database.js';

const require = createRequire(import.meta.url);

export function useTestDatabase() {
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  let database: ReturnType<typeof createDatabase>;

  beforeAll(() => {
    loadLocalEnv();
    const testUrl = new URL(parseConfig(process.env).DATABASE_URL);
    if (decodeURIComponent(testUrl.pathname) === '/trustdesk_test') {
      throw new Error(
        'Configure DATABASE_URL for development before running the isolated database tests.',
      );
    }
    testUrl.pathname = '/trustdesk_test';
    testUrl.searchParams.set('schema', schema);
    const cli = join(
      dirname(require.resolve('prisma/package.json')),
      'build',
      'index.js',
    );
    database = createDatabase(testUrl.href);
    execFileSync(process.execPath, [cli, 'migrate', 'deploy'], {
      env: { ...process.env, DATABASE_URL: testUrl.href },
      stdio: 'ignore',
      timeout: 45000,
    });
  }, 50000);

  afterAll(async () => {
    if (!database) return;
    try {
      // The database path above is fixed and the schema name comes from a fresh UUID.
      await database.$executeRawUnsafe(
        `DROP SCHEMA IF EXISTS "${schema}" CASCADE`,
      );
    } finally {
      await database.$disconnect();
    }
  });

  return () => database;
}
