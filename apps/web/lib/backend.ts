const port = Number(process.env.TRUSTDESK_API_PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('TRUSTDESK_API_PORT must be a valid local port.');
}
export const backendOrigin = `http://127.0.0.1:${port}`;
