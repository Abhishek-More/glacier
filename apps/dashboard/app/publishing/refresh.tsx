'use client';

import { RefreshCw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '../../lib/utils';

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button variant="ghost" className="text-xs text-muted-foreground" aria-label="Refresh" disabled={pending} aria-busy={pending} onClick={() => start(() => router.refresh())}>
    <RefreshCw size={15} className={cn(pending && 'animate-spin')} aria-hidden />
    <span className="hidden md:inline">{pending ? 'Refreshing' : 'Refresh'}</span>
  </Button>;
}
