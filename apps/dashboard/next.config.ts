import type { NextConfig } from 'next';

export default {
  // Only the Docker image needs a self-contained server.
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  transpilePackages: ['@glacier/accounts', '@glacier/distributor', '@glacier/publisher', '@glacier/storage'],
  agentRules: false,
  experimental: { agentUpgrade: false },
  cacheComponents: true,
  partialPrefetching: true,
  devIndicators: false,
  poweredByHeader: false,
  async redirects() {
    // Pages that moved. Old alert emails and bookmarks still point to them.
    return [
      { source: '/system', destination: '/settings', permanent: false },
      { source: '/analytics/more', destination: '/analytics', permanent: false },
      { source: '/comments', has: [{ type: 'query', key: 'view', value: 'accounts' }], destination: '/settings?view=comments', permanent: false },
      { source: '/automation', destination: '/channels', permanent: false },
      { source: '/pipelines/:path*', destination: '/videos/:path*', permanent: false },
    ];
  },
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex' },
    ] }];
  },
} satisfies NextConfig;
