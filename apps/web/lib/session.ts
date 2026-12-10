export const sessionCookie = 'trustdesk_session';
export const validToken = /^[A-Za-z0-9_-]{32,128}$/;

export function sameOrigin(request: { headers: Headers; url: string }) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  if (!origin || !host) return false;
  // Next can normalize its internal URL to the listening hostname.
  const parsed = URL.parse(origin);
  return (
    parsed?.origin === origin &&
    parsed.host === host &&
    parsed.protocol === new URL(request.url).protocol
  );
}
