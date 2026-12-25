import 'server-only';
import { cacheLife } from 'next/cache';
import { demoChannelMetrics, demoPostMetrics } from './demo';
import { isDemo } from './session';

// What still needs Postiz: storing uploads, connecting accounts, and Instagram analytics.
export type Metric = {
  label: string;
  data: { total: string; date: string }[];
  total?: string;
  aggregation?: 'sum' | 'average' | 'latest';
  average?: boolean;
  ratio?: boolean;
  notDaily?: boolean;
  percentageChange?: number;
};

/** A request Postiz answered with a failure status. Only known pre-submit validation rejections (4xx) are safe to treat
 * as not applied; a 5xx may have partially applied. Network errors and timeouts reject with a plain Error instead:
 * their outcome is unknown too. */
export class PostizError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = 'PostizError';
  }
}

/** Calls the Postiz public API. `path` is relative to /api/public/v1 without a leading slash; pass JSON bodies as
 * JSON.stringify(...) strings or uploads as FormData. Resolves undefined for empty bodies and text for non-JSON. */
export async function postiz<T>(path: string, init: RequestInit = {}): Promise<T> {
  const { POSTIZ_URL, POSTIZ_API_KEY } = process.env;
  if (!POSTIZ_URL || !POSTIZ_API_KEY) throw new Error('Set POSTIZ_URL and POSTIZ_API_KEY');
  const base = new URL(POSTIZ_URL);
  // Plain HTTP only on this machine: loopback, or a single-label name such as a Docker Compose service.
  const local = base.protocol === 'http:' && (/^[a-z0-9-]+$/.test(base.hostname) || ['127.0.0.1', '[::1]'].includes(base.hostname));
  if (!local && base.protocol !== 'https:') throw new Error('POSTIZ_URL must be an HTTPS origin');
  const name = `Postiz ${init.method ?? 'GET'} ${path.split('?')[0]}`;
  const headers = new Headers(init.headers);
  headers.set('Authorization', POSTIZ_API_KEY);
  headers.set('Accept', 'application/json');
  // FormData sets its own multipart boundary and streams must pass theirs explicitly, so only strings default to JSON.
  if (typeof init.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const stream = init.body instanceof ReadableStream;
  if (stream && !headers.has('Content-Type')) throw new Error(`${name}: streamed bodies need an explicit Content-Type`);
  let response: Response;
  try {
    // Never cached here: cached reads go through the 'use cache: remote' wrappers below, which own the cache policy.
    response = await fetch(`${base.origin}/api/public/v1/${path}`, {
      ...init, headers, redirect: 'error', cache: 'no-store',
      ...(stream && { duplex: 'half' }),
      signal: init.signal ?? AbortSignal.timeout(stream || init.body instanceof FormData ? 120_000 : 15_000),
    } as RequestInit);
  } catch (cause) {
    throw new Error(`${name} did not respond`, { cause });
  }
  const text = await response.text();
  let body: unknown = text;
  try {
    if (text) body = JSON.parse(text);
  } catch {}
  if (!response.ok) {
    // Nest errors carry { message: string | string[] }; only client errors are worth showing.
    const detail = response.status < 500 && typeof body === 'object' && body ? (body as { message?: unknown }).message : null;
    const message = [detail].flat().filter(m => typeof m === 'string').join('; ').slice(0, 300);
    throw new PostizError(response.status, `${name} failed (${response.status})${message ? `: ${message}` : ''}`);
  }
  return (text ? body : undefined) as T;
}

/** What the browser opens. POSTIZ_URL may be an address only the server can reach. */
export const POSTIZ_PUBLIC = process.env.POSTIZ_PUBLIC_URL || process.env.POSTIZ_URL;

async function cachedChannelAnalytics(id: string, days: number) {
  'use cache: remote';
  cacheLife({ stale: 300, revalidate: 3600, expire: 7 * 86_400 });
  return postiz<Metric[]>(`analytics/${encodeURIComponent(id)}?date=${days}`);
}

export async function channelAnalytics(id: string, days = 30) {
  return await isDemo() ? demoChannelMetrics(id) : cachedChannelAnalytics(id, days);
}

async function cachedPostAnalytics(id: string) {
  'use cache: remote';
  cacheLife({ stale: 300, revalidate: 6 * 3600, expire: 7 * 86_400 });
  return postiz<Metric[]>(`analytics/post/${encodeURIComponent(id)}?date=30`);
}

export async function postAnalytics(id: string) {
  return await isDemo() ? demoPostMetrics(id) : cachedPostAnalytics(id);
}

export const VIEWS = [/^views$/i, /video views|plays/i, /views/i, /impressions/i];
export const FOLLOWERS = [/followers|subscribers/i];
export const LIKES = [/likes|reactions/i];
export const COMMENTS = [/comments/i];

export function find(metrics: Metric[] | null | undefined, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const metric = metrics?.find(m => pattern.test(m.label));
    if (metric) return metric;
  }
}

/** A metric's value over the whole period. */
export function value(metric: Metric | undefined) {
  if (!metric) return null;
  if (metric.total != null) return Number(metric.total);
  const values = metric.data.map(d => Number(d.total));
  if (!values.length) return null;
  if (metric.aggregation === 'latest') return values.at(-1)!;
  const sum = values.reduce((a, b) => a + b, 0);
  return metric.aggregation === 'average' || metric.average ? sum / values.length : sum;
}

export const total = (values: (number | null)[]) =>
  values.some(v => v != null) ? values.reduce<number>((a, b) => a + (b ?? 0), 0) : null;
