'use client';

import { RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '../../lib/utils';

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button variant="ghost" size="icon" title="Refresh" aria-label="Refresh" disabled={pending} aria-busy={pending} onClick={() => start(() => router.refresh())}>
    <RefreshCw className={cn(pending && 'animate-spin')} aria-hidden />
  </Button>;
}
