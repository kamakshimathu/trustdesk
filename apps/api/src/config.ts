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

const authSchema = z.object({
  DEMO_API_TOKEN: z.string().regex(/^[A-Za-z0-9_-]{32,128}$/),
  DEMO_ACTOR_ID: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .default('demo-support-agent'),
});

function parseEnvironment<T>(schema: z.ZodType<T>, env: NodeJS.ProcessEnv) {
  const result = schema.safeParse(env);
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

export function parseConfig(env: NodeJS.ProcessEnv) {
  return parseEnvironment(configSchema, env);
}

export function parseDemoAuth(env: NodeJS.ProcessEnv) {
  const auth = parseEnvironment(authSchema, env);
  return { token: auth.DEMO_API_TOKEN, actorId: auth.DEMO_ACTOR_ID };
}

const aiSettings = z.object({
  AI_PROVIDER: z.enum(['mock', 'gemini']).default('mock'),
  GEMINI_API_KEY: z.string().trim().optional(),
  GEMINI_MODEL: z
    .string()
    .regex(/^gemini-[a-z0-9.-]{1,60}$/)
    .default('gemini-3.5-flash-lite'),
  AI_TIMEOUT_MS: z.coerce.number().int().min(250).max(45000).default(12000),
  AI_MAX_RETRIES: z.coerce.number().int().min(0).max(2).default(1),
  AI_REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).max(15).default(12),
  AI_ALLOW_HOSTED_CONTEXT: z.enum(['true', 'false']).default('false'),
});

export function parseAiConfig(env: NodeJS.ProcessEnv, forceGemini = false) {
  const config = parseEnvironment(aiSettings, env);
  const provider = forceGemini ? 'gemini' : config.AI_PROVIDER;
  if (provider === 'gemini' && !config.GEMINI_API_KEY) {
    throw new Error('Invalid application configuration: GEMINI_API_KEY');
  }
  return {
    provider,
    model: config.GEMINI_MODEL,
    apiKey: provider === 'gemini' ? config.GEMINI_API_KEY : undefined,
    timeoutMs: config.AI_TIMEOUT_MS,
    maxRetries: config.AI_MAX_RETRIES,
    requestsPerMinute: config.AI_REQUESTS_PER_MINUTE,
    allowHostedContext: config.AI_ALLOW_HOSTED_CONTEXT === 'true',
  };
}
