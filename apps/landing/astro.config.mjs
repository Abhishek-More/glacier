import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://glaciersocials.com',
  // privacy.html rather than privacy/index.html, so addresses have no trailing slash
  build: { format: 'file', inlineStylesheets: 'never' },
  // public/_headers only allows scripts and styles that come from files, so nothing may be inlined
  vite: { build: { assetsInlineLimit: 0 } },
  devToolbar: { enabled: false },
});
