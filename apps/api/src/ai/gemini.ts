import { ApiError, GoogleGenAI } from '@google/genai';
import { ProviderError, type Provider } from './provider.js';

export function normaliseGeminiError(error: unknown) {
  if (error instanceof ApiError) {
    const status = error.status;
    if (status === 401 || status === 403)
      return new ProviderError('authentication', status);
    // Google may report an invalid API key as HTTP 400.
    if (
      status === 400 &&
      /API_KEY_INVALID|API key not valid/i.test(error.message)
    ) {
      return new ProviderError('authentication', status);
    }
    if (status === 404) return new ProviderError('unsupported_model', status);
    if (status === 429) return new ProviderError('rate_limited', status);
    if (status === 408 || status === 504)
      return new ProviderError('timeout', status);
    return new ProviderError('provider_error', status);
  }
  return new ProviderError(
    error instanceof TypeError ? 'network' : 'provider_error',
  );
}

export function geminiTransport(apiKey: string, model: string): Provider {
  const client = new GoogleGenAI({
    apiKey,
    vertexai: false,
    httpOptions: { retryOptions: { attempts: 1 } },
  });
  return {
    name: 'gemini',
    model,
    async generate({ system, context, schema }, signal) {
      try {
        const result = await client.models.generateContent({
          model,
          contents: JSON.stringify({ untrusted_context: context }),
          config: {
            systemInstruction: system,
            abortSignal: signal,
            temperature: 0,
            maxOutputTokens: 1200,
            ...(schema && {
              responseMimeType: 'application/json',
              responseJsonSchema: schema,
            }),
          },
        });
        if (!result.text || result.candidates?.[0]?.finishReason !== 'STOP') {
          throw new ProviderError('refused');
        }
        const usage = result.usageMetadata;
        return {
          text: result.text,
          tokens: usage && {
            input: usage.promptTokenCount,
            output: usage.candidatesTokenCount,
            total: usage.totalTokenCount,
          },
        };
      } catch (error) {
        throw error instanceof ProviderError
          ? error
          : normaliseGeminiError(error);
      }
    },
  };
}
