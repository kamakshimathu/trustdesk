import { z } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function validate<T>(
  schema: z.ZodType<T>,
  input: unknown,
  label: string,
): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields = result.error.issues.map(
    (issue) => issue.path.join('.') || 'input',
  );
  throw new HttpError(
    400,
    'INVALID_REQUEST',
    `Invalid ${label}: ${[...new Set(fields)].join(', ')}.`,
  );
}

export function requestError(error: unknown) {
  if (error instanceof URIError)
    return new HttpError(400, 'INVALID_REQUEST', 'Invalid path encoding.');
  if (typeof error !== 'object' || error === null || !('type' in error)) return;
  switch (error.type) {
    case 'entity.parse.failed':
      return new HttpError(400, 'INVALID_REQUEST', 'Malformed JSON request.');
    case 'entity.too.large':
      return new HttpError(
        413,
        'PAYLOAD_TOO_LARGE',
        'JSON request exceeds the endpoint limit.',
      );
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return new HttpError(
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Unsupported request encoding.',
      );
  }
}
