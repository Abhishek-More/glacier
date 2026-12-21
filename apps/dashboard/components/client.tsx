'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compact } from '../lib/format';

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
  const [broken, setBroken] = useState<string>();
  if (!src || broken === src) return <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{name[0]}</span>;
  // A cached error can arrive before React attaches onError.
  // eslint-disable-next-line @next/next/no-img-element -- avatars come from many platform CDNs
  return <img key={src} src={src} alt="" onError={() => setBroken(src)} ref={image => {
    if (image?.complete && !image.naturalWidth) setBroken(src);
  }} className="size-7 shrink-0 rounded-full bg-muted object-cover" />;
}

export function LocalTime({ value }: { value: Date | string }) {
  const date = new Date(value);
  return (
    <time dateTime={date.toISOString()} suppressHydrationWarning>
      {date.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}
    </time>
  );
}

const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export function ViewsChart({ data, series }: {
  data: Record<string, number | string>[];
  series: { key: string; name: string; color: string }[];
}) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="#E3E6EB" />
          <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={28} tick={{ fill: '#606772', fontSize: 12 }} />
          <YAxis tickFormatter={compact} tickLine={false} axisLine={false} width={44} tick={{ fill: '#606772', fontSize: 12 }} />
          <Tooltip labelFormatter={label => day(String(label))} formatter={value => compact(Number(value))} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 13 }} />
          {series.map(s => <Line key={s.key} dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} dot={false} type="monotone" connectNulls />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
