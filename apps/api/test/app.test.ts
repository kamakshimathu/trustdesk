import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseConfig } from '../src/config.js';

describe('configuration', () => {
  it('validates a PostgreSQL URL and gives local defaults', () => {
    expect(
      parseConfig({ DATABASE_URL: 'postgresql://127.0.0.1/test' }),
    ).toMatchObject({
      API_PORT: 3001,
      LOG_LEVEL: 'info',
    });
  });

  it('rejects invalid inputs without exposing values', () => {
    expect(() =>
      parseConfig({
        DATABASE_URL: 'https://private-value.test/db',
        API_PORT: '65536',
      }),
    ).toThrow(/^Invalid application configuration: DATABASE_URL, API_PORT$/);
  });

  it('reports invalid URL syntax as a configuration field error', () => {
    expect(() =>
      parseConfig({ DATABASE_URL: 'invalid-private-value' }),
    ).toThrow(/^Invalid application configuration: DATABASE_URL$/);
  });
});

describe('HTTP foundation', () => {
  it('returns liveness and logs only safe request metadata', async () => {
    const checkDatabase = vi.fn();
    const log = vi.fn();
    const app = createApp({ checkDatabase, log });
    const response = await request(app)
      .get('/health?secret=value')
      .set('Authorization', 'private-token');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect(checkDatabase).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({
      event: 'request_completed',
      requestId: response.headers['x-request-id'],
      status: 200,
      durationMs: expect.any(Number),
    });
  });

  it('redacts database error details from readiness failures', async () => {
    const app = createApp({
      checkDatabase: async () => {
        throw new Error('private database configuration');
      },
      log: vi.fn(),
    });
    const response = await request(app).get('/ready');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'Database is unavailable.',
      },
    });
  });

  it('returns the standard error shape for an unknown route', async () => {
    const app = createApp({ checkDatabase: vi.fn(), log: vi.fn() });
    const response = await request(app).get('/unknown');
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });
});
