import { setTimeout as delay } from 'node:timers/promises';
import { parseAiConfig } from '../config.js';
import { geminiTransport } from '../ai/gemini.js';
import { mockTransport } from '../ai/mock.js';
import {
  createControlledProvider,
  ProviderError,
  type Provider,
} from '../ai/provider.js';
import { HttpError } from '../http/errors.js';

export interface EvaluationProvider {
  provider: Provider;
  requests: () => number;
}

export function evaluationProvider(kind: Provider['name']): EvaluationProvider {
  if (kind === 'mock') return { provider: mockTransport(), requests: () => 0 };

  let config;
  try {
    config = parseAiConfig(process.env, true);
  } catch {
    throw new HttpError(
      503,
      'EVAL_PROVIDER_CONFIGURATION',
      'The Gemini evaluation credential or configuration is unavailable.',
    );
  }
  if (!config.apiKey || config.model !== 'gemini-3.5-flash-lite') {
    throw new HttpError(
      503,
      'EVAL_PROVIDER_CONFIGURATION',
      'The verified Gemini evaluation model is required.',
    );
  }

  const transport = geminiTransport(config.apiKey, config.model);
  const rate = Math.min(config.requestsPerMinute, 12);
  const interval = Math.ceil(60000 / rate) + 50;
  let nextRequest = 0;
  let requests = 0;
  const provider = createControlledProvider(
    {
      ...transport,
      async generate(request, signal) {
        const wait = nextRequest - performance.now();
        if (wait > 0) await delay(wait, undefined, { signal });
        signal?.throwIfAborted();
        if (requests >= 30) throw new ProviderError('rate_limited');
        nextRequest = performance.now() + interval;
        requests++;
        return transport.generate(request, signal);
      },
    },
    {
      ...config,
      requestsPerMinute: rate,
      timeoutMs: Math.min(45000, config.timeoutMs + interval),
    },
  );
  return { provider, requests: () => requests };
}
