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

export function useResource<T>(path: string | null): Omit<Result<T>, 'path'> & {
  reload: () => Promise<void>;
  replace: (data: T) => void;
} {
  const [result, setResult] = useState<Result<T>>({
    path,
    pending: Boolean(path),
  });
  const active = useRef<AbortController | null>(null);
  const boundPath = useRef<string | null>(null);

  const reload = useCallback(async () => {
    if (!path || boundPath.current !== path) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    setResult((old) => ({
      path,
      pending: true,
      data: old.path === path ? old.data : undefined,
    }));
    try {
      const data = await api<T>(path, { signal: request.signal });
      if (!request.signal.aborted) setResult({ path, data, pending: false });
    } catch (error) {
      if (!request.signal.aborted)
        setResult((old) => ({
          ...old,
          path,
          error: error as Error,
          pending: false,
        }));
    }
  }, [path]);

  useEffect(() => {
    if (!path) return;
    boundPath.current = path;
    const timer = window.setTimeout(() => void reload(), 0);
    return () => {
      boundPath.current = null;
      window.clearTimeout(timer);
      active.current?.abort();
    };
  }, [path, reload]);

  const replace = useCallback(
    (data: T) => {
      if (!path || boundPath.current !== path) return;
      active.current?.abort();
      setResult({ path, data, pending: false });
    },
    [path],
  );

  return {
    ...(result.path === path ? result : { pending: Boolean(path) }),
    reload,
    replace,
  };
}

export function useOperation() {
  const lock = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<Error>();
  const [notice, setNotice] = useState('');
  async function run(
    label: string,
    work: () => Promise<void | string>,
    success = '',
  ) {
    if (lock.current) return;
    lock.current = true;
    setPending(label);
    setError(undefined);
    setNotice('');
    try {
      const message = await work();
      setNotice(message ?? success);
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
