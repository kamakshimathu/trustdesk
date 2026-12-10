import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';

export function createDatabase(connectionString: string) {
  const schema =
    new URL(connectionString).searchParams.get('schema') ?? undefined;
  const adapter = new PrismaPg(
    { connectionString, connectionTimeoutMillis: 2000, query_timeout: 2000 },
    { schema },
  );
  return new PrismaClient({ adapter });
}
