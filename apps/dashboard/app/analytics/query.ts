'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useOptimistic, useTransition } from 'react';
import { address, type Change } from './range';

/** The page's query, and a way to change some of it. It shows a change at once, before the server's numbers arrive, so quick changes add up. */
export function useGo() {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [query, show] = useOptimistic(params.toString());
  const go = (change: Change) => start(() => {
    const next = address(query, change);
    show(next.slice(next.indexOf('?') + 1));
    router.push(next, { scroll: false });
  });
  return [query, go, pending] as const;
}
