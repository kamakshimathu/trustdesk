import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export function createDatabase(connectionString: string) {
  const url = new URL(connectionString);
  const schema = url.searchParams.get('schema') ?? undefined;
  if (schema !== undefined && !/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(schema)) {
    throw new Error(
      'Database schema must be a valid unquoted PostgreSQL identifier.',
    );
  }
  const configuredOptions = url.searchParams.get('options');
  url.searchParams.delete('options');
  const searchPath = `-c search_path="${schema ?? 'public'}"`;
  const adapter = new PrismaPg(
    {
      connectionString: url.href,
      connectionTimeoutMillis: 2000,
      query_timeout: 2000,
      options: configuredOptions
        ? `${configuredOptions} ${searchPath}`
        : searchPath,
    },
    { schema },
  );
  return new PrismaClient({ adapter });
}
