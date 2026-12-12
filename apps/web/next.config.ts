import type { NextConfig } from 'next';
import { backendOrigin } from './lib/backend';

const config: NextConfig = {
  devIndicators: false,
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
