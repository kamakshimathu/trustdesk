import { setTimeout as sleep } from 'node:timers/promises';
import { z } from 'zod';

export type ErrorCode =
  | 'authentication'
  | 'unsupported_model'
  | 'rate_limited'
  | 'timeout'
  | 'network'
  | 'provider_error'
  | 'refused'
  | 'invalid_output'
  | 'busy'
  | 'cancelled';

export class ProviderError extends Error {
  readonly code: ErrorCode;
  readonly status?: number;

  constructor(code: ErrorCode, status?: number) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

export interface GenerationRequest {
  system: string;
  context: unknown;
  schema?: Record<string, unknown>;
}

export interface GenerationResult {
  text: string;
  tokens?: { input?: number; output?: number; total?: number };
}

export interface Provider {
  name: 'gemini' | 'mock';
  model: string;
  generate(
    request: GenerationRequest,
    signal?: AbortSignal,
  ): Promise<GenerationResult>;
}

export function createControlledProvider(
  transport: Provider,
  options: {
    timeoutMs: number;
    maxRetries: number;
    requestsPerMinute: number;
    onAttempt?: () => void;
  },
): Provider {
  const requests: number[] = [];
  let active = 0;
  return {
    name: transport.name,
    model: transport.model,
    async generate(request, signal) {
      if (active >= 3) throw new ProviderError('busy');
      active++;
      const deadline = AbortSignal.timeout(options.timeoutMs);
      const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
      try {
        for (let attempt = 0; ; attempt++) {
          combined.throwIfAborted();
          const now = performance.now();
          while (requests.length && requests[0] <= now - 60000)
            requests.shift();
          if (requests.length >= options.requestsPerMinute)
            throw new ProviderError('rate_limited');
          requests.push(now);
          options.onAttempt?.();
          const result = await new Promise<GenerationResult>(
            (resolve, reject) => {
              const abort = () => reject(combined.reason);
              combined.addEventListener('abort', abort, { once: true });
              void Promise.resolve()
                .then(() => transport.generate(request, combined))
                .then(resolve, reject)
                .finally(() => combined.removeEventListener('abort', abort));
            },
          ).catch(async (error: unknown) => {
            if (combined.aborted) throw error;
            if (!(error instanceof ProviderError))
              throw new ProviderError('provider_error');
            const transient =
              error.code === 'network' ||
              (error.code === 'provider_error' &&
                (!error.status || error.status >= 500));
            if (attempt >= options.maxRetries || !transient) throw error;
            await sleep(200 * (attempt + 1), undefined, { signal: combined });
            return null;
          });
          if (result) return result;
        }
      } catch (error) {
        if (signal?.aborted) throw new ProviderError('cancelled');
        if (deadline.aborted) throw new ProviderError('timeout');
        throw error;
      } finally {
        active--;
      }
    },
  };
}

export async function generateStructured<T>(
  provider: Provider,
  system: string,
  context: unknown,
  schema: z.ZodType<T>,
  signal?: AbortSignal,
) {
  const { $schema, ...responseSchema } = z.toJSONSchema(schema);
  void $schema;
  const result = await provider.generate(
    { system, context, schema: responseSchema },
    signal,
  );
  if (result.text.length > 12000) throw new ProviderError('invalid_output');
  let raw: unknown;
  try {
    raw = JSON.parse(result.text);
  } catch {
    throw new ProviderError('invalid_output');
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new ProviderError('invalid_output');
  return { value: parsed.data, tokens: result.tokens };
}
