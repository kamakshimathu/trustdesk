'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function api<T>(
  path: string,
  options: { method?: string; body?: object; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      cache: 'no-store',
      credentials: 'same-origin',
      method: options.method ?? 'GET',
      signal: options.signal,
      ...(options.body === undefined
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(options.body),
          }),
    });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'TrustDesk could not be reached. Please try again.',
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/session')
      window.dispatchEvent(new Event('trustdesk-session-expired'));
    const backendError = data?.error;
    const message =
      typeof backendError?.message === 'string'
        ? backendError.message
        : response.status === 404
          ? 'This record could not be found.'
          : 'The request could not be completed. Please try again.';
    throw new ApiError(
      response.status,
      typeof backendError?.code === 'string'
        ? backendError.code
        : 'REQUEST_FAILED',
      message,
    );
  }
  if (data === null)
    throw new ApiError(
      response.status,
      'INVALID_RESPONSE',
      'TrustDesk returned an unreadable response.',
    );
  return data as T;
}

type Result<T> = {
  path: string | null;
  data?: T;
  error?: Error;
  pending: boolean;
};

export function useResource<T>(
  path: string | null,
): Omit<Result<T>, 'path'> & { reload: () => void } {
  const [result, setResult] = useState<Result<T>>({
    path,
    pending: Boolean(path),
  });
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => {
    setResult((old) => ({ ...old, pending: true }));
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!path) return;
    const abort = new AbortController();
    const timer = window.setTimeout(() => {
      setResult((old) => ({
        path,
        pending: true,
        data: old.path === path ? old.data : undefined,
      }));
      void api<T>(path, { signal: abort.signal }).then(
        (data) => {
          if (!abort.signal.aborted) setResult({ path, data, pending: false });
        },
        (error: Error) => {
          if (!abort.signal.aborted)
            setResult((old) => ({ ...old, path, error, pending: false }));
        },
      );
    }, 0);
    return () => {
      window.clearTimeout(timer);
      abort.abort();
    };
  }, [path, revision]);

  return {
    ...(result.path === path ? result : { pending: Boolean(path) }),
    reload,
  };
}

export function useOperation() {
  const lock = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<Error>();
  const [notice, setNotice] = useState('');
  async function run(label: string, work: () => Promise<void>, success = '') {
    if (lock.current) return;
    lock.current = true;
    setPending(label);
    setError(undefined);
    setNotice('');
    try {
      await work();
      setNotice(success);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason
          : new Error('The request could not be completed.'),
      );
    } finally {
      lock.current = false;
      setPending(null);
    }
  }
  return { pending, error, notice, run };
}
