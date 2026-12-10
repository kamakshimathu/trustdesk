import { createApp } from './app.js';
import { loadLocalEnv, parseConfig, parseDemoAuth } from './config.js';
import { createDatabase } from './database.js';

async function main() {
  loadLocalEnv();
  const config = parseConfig(process.env);
  const auth = parseDemoAuth(process.env);
  const database = createDatabase(config.DATABASE_URL);
  const log = (event: Record<string, string | number>) => {
    if (config.LOG_LEVEL === 'info') console.log(JSON.stringify(event));
  };
  const app = createApp({
    checkDatabase: () => database.$queryRaw`SELECT 1`,
    log,
    api: { database, auth },
  });
  const server = app.listen(config.API_PORT, '127.0.0.1', () => {
    log({ event: 'api_listening', port: config.API_PORT });
  });
  server.on('error', () => {
    void database.$disconnect().finally(() => {
      console.error(JSON.stringify({ event: 'api_listen_failed' }));
      process.exitCode = 1;
    });
  });

  const shutdown = () => {
    const timeout = setTimeout(() => server.closeAllConnections(), 5000);
    timeout.unref();
    server.close(() => {
      clearTimeout(timeout);
      void database.$disconnect().catch(() => {
        console.error(JSON.stringify({ event: 'database_disconnect_failed' }));
        process.exitCode = 1;
      });
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void main().catch((error: unknown) => {
  const message =
    error instanceof Error &&
    error.message.startsWith('Invalid application configuration:')
      ? error.message
      : 'API startup failed.';
  console.error(JSON.stringify({ event: 'api_startup_failed', message }));
  process.exitCode = 1;
});
