'use client';

import { Layers } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage } from './ui/avatar';
import { NativeSelect, NativeSelectOption } from './ui/native-select';

export function BrandFilter({ brands, selected }: { brands: { id: string; name: string }[]; selected: string }) {
  const router = useRouter();
  function change(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set('brand', id);
    else url.searchParams.delete('brand');
    router.push(url.pathname + url.search);
  }
  return <span className="flex min-w-0 items-center gap-2">
    <Layers size={17} className="shrink-0 text-muted-foreground" aria-hidden />
    <NativeSelect aria-label="Filter by brand" className="min-w-0 max-w-40" value={selected} onChange={e => change(e.target.value)}>
      <NativeSelectOption value="">All brands</NativeSelectOption>
      {brands.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
    </NativeSelect>
  </span>;
}

/** A select whose options are links: picking one navigates to its href. */
export function Jump({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  const router = useRouter();
  return <NativeSelect aria-label={label} className="min-w-0" value={value}
    onChange={e => router.push(options.find(o => o.value === e.target.value)!.href)}>
    {options.map(o => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
  </NativeSelect>;
}

// Re-renders the server components: every 3s while a video is generating, otherwise every 30s.
export function Refresh({ active }: { active: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    if (pending) return;
    const refresh = () => {
      // Sample data has nothing new to fetch, and public visitors shouldn't keep the database awake.
      if (!document.hidden && !document.querySelector('[data-demo]')) start(() => router.refresh());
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

