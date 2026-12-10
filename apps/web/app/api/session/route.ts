import { NextRequest, NextResponse } from 'next/server';
import { backendOrigin } from '../../../lib/backend';
import { sameOrigin, sessionCookie, validToken } from '../../../lib/session';

function failure(status: number, code: string, message: string) {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

function configureCookie(
  response: NextResponse,
  request: NextRequest,
  value: string,
  maxAge: number,
) {
  response.cookies.set(sessionCookie, value, {
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
    secure: request.nextUrl.protocol === 'https:',
    maxAge,
  });
  return response;
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request))
    return failure(
      403,
      'ORIGIN_DENIED',
      'The sign-in origin could not be verified.',
    );
  if (
    !(request.headers.get('content-type') ?? '').startsWith('application/json')
  ) {
    return failure(400, 'INVALID_REQUEST', 'Enter a valid demo token.');
  }
  const reader = request.body?.getReader();
  let bytes = 0;
  const decoder = new TextDecoder();
  let text = '';
  try {
    if (!reader)
      return failure(400, 'INVALID_REQUEST', 'Enter a valid demo token.');
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 1024) {
        await reader.cancel();
        return failure(
          413,
          'PAYLOAD_TOO_LARGE',
          'The sign-in request is too large.',
        );
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !('token' in parsed) ||
      typeof parsed.token !== 'string' ||
      !validToken.test(parsed.token)
    ) {
      return failure(400, 'INVALID_REQUEST', 'Enter a valid demo token.');
    }
    const token = parsed.token;
    const result = await fetch(backendOrigin + '/api/v1/session', {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (result?.status === 401)
      return failure(401, 'UNAUTHORIZED', 'The demo token was not accepted.');
    if (!result?.ok)
      return failure(
        503,
        'API_UNAVAILABLE',
        'TrustDesk is currently unavailable. Try again.',
      );
    return configureCookie(
      NextResponse.json(
        { signedIn: true },
        { headers: { 'Cache-Control': 'no-store' } },
      ),
      request,
      token,
      8 * 60 * 60,
    );
  } catch {
    return failure(400, 'INVALID_REQUEST', 'Enter a valid demo token.');
  }
}

export function DELETE(request: NextRequest) {
  if (!sameOrigin(request))
    return failure(
      403,
      'ORIGIN_DENIED',
      'The sign-out origin could not be verified.',
    );
  return configureCookie(
    NextResponse.json(
      { signedIn: false },
      { headers: { 'Cache-Control': 'no-store' } },
    ),
    request,
    '',
    0,
  );
}
