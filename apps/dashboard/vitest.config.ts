import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: { alias: { '@': here('.'), 'server-only': here('tests/server/empty.ts') } },
  test: { include: ['tests/server/*.test.ts'], setupFiles: ['../../scripts/test-database.mjs', 'tests/server/setup.ts'] },
});
