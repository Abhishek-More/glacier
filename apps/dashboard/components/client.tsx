'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from './ui/avatar';

// Re-renders the server components: every 3s while a video is generating, otherwise every 30s.
export function Refresh({ active }: { active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    if (pending) return;
    const refresh = () => {
      if (!document.hidden) start(() => router.refresh());
    };
    const interval = setInterval(refresh, active ? 3000 : 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, active, pending]);
  return null;
}

export function Avatar({ src, name }: { src?: string; name: string }) {
  return (
    <AvatarRoot className="size-7" aria-hidden>
      {src && <AvatarImage src={src} alt="" />}
      <AvatarFallback className="text-xs font-semibold text-foreground">{name[0]}</AvatarFallback>
    </AvatarRoot>
  );
}

export function LocalTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()} suppressHydrationWarning>
      {date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
    </time>
  );
}

