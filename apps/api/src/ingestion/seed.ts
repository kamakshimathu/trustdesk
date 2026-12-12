import { fileURLToPath } from 'node:url';
import { loadLocalEnv, parseConfig } from '../config.js';
import { createDatabase } from '../database.js';
import { ingestPack } from './ingest.js';
import { loadPack, PackValidationError } from './pack.js';

async function seed() {
  loadLocalEnv();
  const config = parseConfig(process.env);
  const directory = fileURLToPath(
    new URL('../../../../.reference/airtribe/data/', import.meta.url),
  );
  const pack = await loadPack(directory);
  const database = createDatabase(config.DATABASE_URL);
  try {
    const counts = await ingestPack(database, pack);
    console.log(JSON.stringify({ event: 'seed_completed', counts }, null, 2));
  } finally {
    await database.$disconnect();
  }
}

void seed().catch((error: unknown) => {
  const message =
    error instanceof PackValidationError ||
    (error instanceof Error &&
      error.message.startsWith('Invalid application configuration:'))
      ? error.message
      : 'Dataset ingestion failed. Check PostgreSQL readiness and migration status.';
  console.error(JSON.stringify({ event: 'seed_failed', message }));
  process.exitCode = 1;
});
