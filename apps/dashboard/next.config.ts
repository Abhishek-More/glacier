import type { NextConfig } from 'next';

export default {
  // Only the Docker image needs a self-contained server.
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  transpilePackages: ['@glacier/accounts', '@glacier/database', '@glacier/distributor', '@glacier/publisher', '@glacier/storage'],
  agentRules: false,
  experimental: { agentUpgrade: false },
  cacheComponents: true,
  partialPrefetching: true,
  // What a page shows is kept in the browser this long, in seconds, so links to it open at once. 300 is the least that gets
  // preloaded with the page itself. <Fresh> updates it on arrival.
  cacheLife: { page: { stale: 300 } },
  devIndicators: false,
  poweredByHeader: false,
  async redirects() {
    // Pages that moved. Old alert emails and bookmarks still point to them.
    return [
      { source: '/system', destination: '/settings', permanent: false },
      { source: '/analytics/more', destination: '/analytics', permanent: false },
      { source: '/comments', has: [{ type: 'query', key: 'view', value: 'accounts' }], destination: '/brands', permanent: false },
      { source: '/settings', has: [{ type: 'query', key: 'view', value: 'comments' }], destination: '/brands', permanent: false },
      { source: '/channels', destination: '/brands', permanent: false },
      { source: '/channels/meta', destination: '/brands/meta', permanent: false },
      { source: '/publishing/add', destination: '/publishing/new', permanent: false },
      { source: '/automation', destination: '/brands', permanent: false },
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
