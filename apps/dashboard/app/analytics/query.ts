'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useTransition } from 'react';
import { address } from './range';

/** Changes some of the page's parameters and keeps the rest, so dates and filters don't reset each other. */
export function useGo() {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const go = (change: Parameters<typeof address>[1]) => start(() => router.push(address(params, change), { scroll: false }));
  return [go, pending] as const;
}
