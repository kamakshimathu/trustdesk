import type { NextConfig } from 'next';
import { backendOrigin } from './lib/backend';

const config: NextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${backendOrigin}/api/v1/:path*`,
      },
    ];
  },
};

export default config;
