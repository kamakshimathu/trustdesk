import { ApiError } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { parseAiConfig } from '../src/config.js';
import { normaliseGeminiError } from '../src/ai/gemini.js';
import { mockTransport } from '../src/ai/mock.js';
import {
  createControlledProvider,
  generateStructured,
  ProviderError,
} from '../src/ai/provider.js';

const schema = z.strictObject({ answer: z.string() });
const request = { system: 'test instruction', context: 'synthetic' };
const options = { timeoutMs: 1200, maxRetries: 1, requestsPerMinute: 12 };

describe('AI provider contract', () => {
  it('validates provider mode without exposing credentials', () => {
    expect(parseAiConfig({})).toMatchObject({
      provider: 'mock',
      apiKey: undefined,
      requestsPerMinute: 12,
    });
    expect(() => parseAiConfig({ AI_PROVIDER: 'gemini' })).toThrow(
      /^Invalid application configuration: GEMINI_API_KEY$/,
    );
    expect(() => parseAiConfig({ AI_PROVIDER: 'bad' })).toThrow(/AI_PROVIDER/);
    expect(() => parseAiConfig({ AI_REQUESTS_PER_MINUTE: '16' })).toThrow(
      /AI_REQUESTS_PER_MINUTE/,
    );
  });

  it('passes a JSON schema to the provider and validates the response', async () => {
    const respond = vi.fn(() => ({
      text: '{"answer":"verified"}',
      tokens: { total: 3 },
    }));
    const result = await generateStructured(
      mockTransport(respond),
      request.system,
      request.context,
      schema,
    );
    expect(result).toEqual({
      value: { answer: 'verified' },
      tokens: { total: 3 },
    });
    expect(respond.mock.calls[0]).toEqual(expect.any(Array));
    expect(respond).toHaveBeenCalledWith(
      expect.objectContaining({
        schema: expect.objectContaining({ type: 'object' }),
      }),
      undefined,
    );
  });

  it.each([
    'bad json',
    '{"answer":3}',
    '{"answer":"works","unexpected":"field"}',
  ])('rejects invalid structured result %s', async (text) => {
    await expect(
      generateStructured(
        mockTransport(() => ({ text })),
        request.system,
        request.context,
        schema,
      ),
    ).rejects.toMatchObject({ code: 'invalid_output' });
  });

  it('normalises safe authentication, model, quota, provider and network errors', () => {
    for (const [status, code] of [
      [401, 'authentication'],
      [404, 'unsupported_model'],
      [429, 'rate_limited'],
      [503, 'provider_error'],
    ] as const) {
      const error = normaliseGeminiError(
        new ApiError({ status, message: 'Private response details' }),
      );
      expect(error).toMatchObject({ status, code, message: code });
    }
    expect(normaliseGeminiError(new TypeError('private')).code).toBe('network');
  });

  it('times out and aborts the underlying operation', async () => {
    let signal: AbortSignal | undefined;
    const provider = createControlledProvider(
      mockTransport((_request, current) => {
        signal = current;
        return new Promise(() => {});
      }),
      { ...options, timeoutMs: 20 },
    );
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: 'timeout',
    });
    expect(signal?.aborted).toBe(true);
  });

  it('cancels when the caller aborts', async () => {
    const controller = new AbortController();
    const provider = createControlledProvider(
      mockTransport(() => new Promise(() => {})),
      options,
    );
    const pending = provider.generate(request, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' });
  });

  it('charges retries to the rate limit and stops on provider 429', async () => {
    const respond = vi
      .fn()
      .mockRejectedValueOnce(new ProviderError('provider_error', 503))
      .mockResolvedValueOnce({ text: 'ok' });
    const provider = createControlledProvider(mockTransport(respond), {
      ...options,
      requestsPerMinute: 2,
    });
    await expect(provider.generate(request)).resolves.toEqual({ text: 'ok' });
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: 'rate_limited',
    });
    expect(respond).toHaveBeenCalledTimes(2);
    const quota = vi
      .fn()
      .mockRejectedValue(new ProviderError('rate_limited', 429));
    await expect(
      createControlledProvider(mockTransport(quota), options).generate(request),
    ).rejects.toMatchObject({ code: 'rate_limited', status: 429 });
    expect(quota).toHaveBeenCalledTimes(1);
  });

  it('does not fall back to mock on Gemini authentication failure', async () => {
    const respond = vi
      .fn()
      .mockRejectedValue(new ProviderError('authentication', 403));
    const provider = createControlledProvider(
      { ...mockTransport(respond), name: 'gemini', model: 'test-gemini' },
      options,
    );
    await expect(provider.generate(request)).rejects.toMatchObject({
      code: 'authentication',
    });
    expect(respond).toHaveBeenCalledTimes(1);
    expect(provider.name).toBe('gemini');
  });
});
