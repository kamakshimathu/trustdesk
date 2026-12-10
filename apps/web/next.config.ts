import type { NextConfig } from 'next';

const apiPort = Number(process.env.TRUSTDESK_API_PORT ?? 3001);
if (!Number.isInteger(apiPort) || apiPort < 1 || apiPort > 65535) {
  throw new Error('TRUSTDESK_API_PORT must be a valid local port.');
}

const config: NextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `http://127.0.0.1:${apiPort}/api/v1/:path*`,
      },
    ];
  },
};

export default config;
