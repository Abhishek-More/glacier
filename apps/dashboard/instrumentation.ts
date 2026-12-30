import type { Instrumentation } from 'next';

const load = async () => {
  const [{ recordError }, { systemDb }, { after }] = await Promise.all([import('@glacier/distributor/errors'), import('./lib/db'), import('next/server')]);
  return { recordError, systemDb, after };
};

/** Most code catches an error, logs it and tells the person something kinder. This keeps what it logged, so it isn't lost with the logs. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.DATABASE_URL || process.env.NODE_ENV !== 'production') return;
  const { recordError, systemDb, after } = await load();
  const print = console.error;
  console.error = (...all: unknown[]) => {
    print(...all);
    const error = all.find(one => one instanceof Error);
    // Next marks what nothing caught, which comes to onRequestError with the page it was on.
    if (!error || String(all[0]).includes('⨯')) return;
    // The first text says what was being done.
    const run = () => recordError(systemDb, typeof all[0] === 'string' ? all[0].slice(0, 100) : 'server', error);
    // Vercel stops a finished request unless it is told to wait. Outside of one there is nothing to wait for.
    try { after(run); } catch { void run(); }
  };
}

/** What nothing caught. */
export const onRequestError: Instrumentation.onRequestError = async (error, _, { routePath }) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || !process.env.DATABASE_URL || process.env.NODE_ENV !== 'production') return;
  const { recordError, systemDb } = await load();
  await recordError(systemDb, routePath, error);
};
