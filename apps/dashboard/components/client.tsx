'use client';

import { Check, Copy } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from './ui/avatar';
import { Button } from './ui/button';
import { NativeSelect, NativeSelectOption } from './ui/native-select';
import { useWorkspaceZone } from './zone';

/** A select whose options are links: picking one navigates to its href. */
export function Jump({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  const router = useRouter();
  return <NativeSelect aria-label={label} className="min-w-0" value={value}
    onChange={e => router.push(options.find(o => o.value === e.target.value)!.href)}>
    {options.map(o => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
  </NativeSelect>;
}

/** Re-renders the server components every 30s, or less often, and when coming back to the page after that long. */
export function Refresh({ every = 30_000 }: { every?: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    if (pending) return;
    const loaded = Date.now();
    const refresh = () => {
      // Sample data has nothing new to fetch, and public visitors shouldn't keep the database awake.
      if (!document.hidden && Date.now() - loaded >= every - 1_000 && !document.querySelector('[data-demo]')) start(() => router.refresh());
    };
    const interval = setInterval(refresh, every);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router, pending, every]);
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

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return <Button variant="ghost" size="icon-sm" aria-label={copied ? 'Copied' : 'Copy'} title="Copy"
    onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? <Check /> : <Copy />}</Button>;
}

/** A moment on the workspace's clock. */
export function LocalTime({ value }: { value: Date | string }) {
  const timeZone = useWorkspaceZone();
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()}>
      {date.toLocaleString('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
    </time>
  );
}

