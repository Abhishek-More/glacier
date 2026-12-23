import type { NextConfig } from 'next';

export default {
  // Only the Docker image needs a self-contained server.
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  agentRules: false,
  experimental: { agentUpgrade: false },
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  poweredByHeader: false,
  async redirects() {
    return [{ source: '/system', destination: '/settings', permanent: false }]; // Linked from alert emails already sent.
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex' },
    ] }];
  },
} satisfies NextConfig;
