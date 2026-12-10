import { NextRequest, NextResponse } from 'next/server';
import { sameOrigin, sessionCookie, validToken } from './lib/session';

export function proxy(request: NextRequest) {
  const token = request.cookies.get(sessionCookie)?.value;
  const headers = new Headers(request.headers);
  if (!headers.has('authorization') && token && validToken.test(token)) {
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(request.method) &&
      !sameOrigin(request)
    ) {
      return NextResponse.json(
        {
          error: {
            code: 'ORIGIN_DENIED',
            message: 'The request origin could not be verified.',
          },
        },
        { status: 403 },
      );
    }
    headers.set('authorization', `Bearer ${token}`);
  }
  headers.delete('cookie');
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: '/api/v1/:path*' };
