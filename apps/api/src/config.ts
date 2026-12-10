import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { z } from 'zod';

export function loadLocalEnv() {
  const file = new URL('../../../.env', import.meta.url);
  if (existsSync(file)) loadEnvFile(file);
}

const configSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(?:ql)?$/ }).refine((value) => {
    const url = URL.parse(value);
    return Boolean(url?.hostname && url.pathname.length > 1);
  }),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  LOG_LEVEL: z.enum(['info', 'silent']).default('info'),
});

export function parseConfig(env: NodeJS.ProcessEnv) {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    const fields = new Set(
      result.error.issues.map((issue) => issue.path.join('.')),
    );
    throw new Error(
      `Invalid application configuration: ${[...fields].join(', ')}`,
    );
  }
  return result.data;
}
