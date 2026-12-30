import { vi } from 'vitest';

process.env.TOKEN_KEY = 'a'.repeat(64);
// Who a test is comes from as() in people.ts. These only replace what needs a running Next.js server.
vi.mock('next/cache', () => ({ cacheLife() {}, cacheTag() {}, refresh() {}, revalidatePath() {}, revalidateTag() {}, unstable_noStore() {} }));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ host: 'glacier.test', origin: (globalThis as { origin?: string }).origin ?? 'https://glacier.test' }),
  cookies: async () => ({ get() {}, getAll: () => [], set() {}, delete() {} }),
}));
vi.spyOn(console, 'error').mockImplementation(() => {});
