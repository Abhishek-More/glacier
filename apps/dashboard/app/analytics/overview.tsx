'use client';

import { Download, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useTransition } from 'react';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { platform } from '../../lib/format';
import type { Account, Report } from './model';
import { Picker } from './picker';

const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function csv(report: Report) {
  // Text cells are quoted; a leading formula character is neutralised so spreadsheets never evaluate channel names.
  const cell = (v: string | number | null) => (v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100)
    : `"${v.replace(/^\s*[=+\-@\t\r\n]/, "'$&").replace(/"/g, '""')}"`);
  const head = ['Channel', 'Platform', 'Handle', 'Brand', 'Posts', 'Views', 'Of which pending YouTube views', 'Views change %', 'Engagement %', 'New followers', 'Likes', 'Comments', 'Momentum'];
  const row = (s: Report['total'], name: string, a?: Account) => [name, a && platform(a.identifier).name, a?.profile, a?.brand, s.posts, s.views,
    a ? a.pendingViews : report.accounts.reduce((sum, channel) => sum + (channel.pendingViews ?? 0), 0),
    s.change, s.engagement, s.followers, s.likes, s.comments, a?.momentum];
  const rows = [head, ...report.accounts.map(a => row(a, a.name, a)), row(report.total, 'Total')];
  const url = URL.createObjectURL(new Blob([rows.map(r => r.map(v => cell(v ?? null)).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `glacier-analytics-${report.days}d.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

type Props = {
  report: Report; platforms: string[]; selectedPlatform: string;
  options: Pick<Account, 'id' | 'name' | 'identifier' | 'profile' | 'brand'>[]; selected: string[];
};

export function Overview({ report, platforms, selectedPlatform, options, selected }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const { days, accounts, timeZone } = report;
  const dates = accounts[0]?.daily.slice(days);
  const visible = selectedPlatform ? options.filter(a => platform(a.identifier).key === selectedPlatform) : options;
  const chosen = visible.filter(a => selected.includes(a.id));
  const activeIds = chosen.map(a => a.id);
  const scoped = params.getAll('channel');
  const go = (range: number, network: string, ids: string[]) => {
    const q = new URLSearchParams(params);
    if (range === 30) q.delete('days'); else q.set('days', String(range));
    if (network) q.set('platform', network); else q.delete('platform');
    q.delete('channel');
    for (const id of ids) q.append('channel', id);
    start(() => router.push(`/analytics${q.size ? `?${q}` : ''}`, { scroll: false }));
  };

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (params.has('tz') || zone === timeZone) return;
    const q = new URLSearchParams(params);
    q.set('tz', zone);
    router.replace(`/analytics?${q}`, { scroll: false });
  }, [params, router, timeZone]);

  return <header className="@container flex min-w-0 flex-col gap-2" aria-busy={pending}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm font-medium">
        {dates?.length ? `${day(dates[0].date)} – ${day(dates[days - 1].date)} · ` : ''}
        <span className="text-muted-foreground">{timeZone.replaceAll('_', ' ')}</span>
      </p>
      <fieldset disabled={pending} aria-label="Analytics filters"
        className="grid w-full min-w-0 grid-cols-2 gap-2 @3xl:flex @3xl:w-auto [&_select]:h-11 @3xl:[&_select]:h-9 pointer-coarse:[&_select]:h-11">
        <NativeSelect aria-label="Platform" value={selectedPlatform} onChange={e => go(days, e.target.value, scoped)} className="w-full min-w-0 @3xl:w-fit">
          <NativeSelectOption value="">All platforms</NativeSelectOption>
          {selectedPlatform && !platforms.includes(selectedPlatform) && <NativeSelectOption value={selectedPlatform}>Unavailable platform</NativeSelectOption>}
          {platforms.map(k => <NativeSelectOption key={k} value={k}>{platform(k).name}</NativeSelectOption>)}
        </NativeSelect>
        <Picker accounts={visible} value={activeIds} onApply={ids => go(days, selectedPlatform, ids)} />
        <NativeSelect aria-label="Date range" value={String(days)} onChange={e => go(Number(e.target.value), selectedPlatform, scoped)} className="w-full min-w-0 @3xl:w-fit">
          {[7, 14, 30].map(d => <NativeSelectOption key={d} value={d}>Last {d} days</NativeSelectOption>)}
        </NativeSelect>
        <Button variant="outline" className="h-11 px-2 @3xl:h-9 pointer-coarse:h-11" disabled={!accounts.length} onClick={() => csv(report)} aria-label="Export channels as CSV">
          <Download className="hidden @md:block" />Channels CSV
        </Button>
      </fieldset>
    </div>
    {params.has('channel') && <div className="flex flex-wrap items-center gap-2 text-sm">
      {chosen.map(a => <Button key={a.id} variant="secondary" className="h-auto min-h-11 max-w-full whitespace-normal @3xl:min-h-9 pointer-coarse:min-h-11"
        aria-label={`Remove ${a.name} (${platform(a.identifier).name})`} disabled={pending}
        onClick={() => go(days, selectedPlatform, activeIds.filter(id => id !== a.id))}>
        <span className="wrap-anywhere">{a.name} · {platform(a.identifier).name}</span><X />
      </Button>)}
      {selected.length > chosen.length && <span className="text-muted-foreground">{selected.length - chosen.length} hidden by platform</span>}
      <Button variant="link" className="min-h-11" disabled={pending} onClick={() => go(days, selectedPlatform, [])}>Clear channel filter</Button>
    </div>}
    {!accounts.length && <p role="status">No channels match these filters. <Link className="underline" href="/analytics">Reset filters</Link></p>}
    {report.coverage && (params.get('tab') === 'brands' || params.get('tab') === 'channels') && (
      <details className="text-sm text-muted-foreground">
        <summary className="min-h-11 w-fit cursor-pointer py-3 font-medium text-foreground">Reporting dates and coverage</summary>
        <p>{report.coverage}</p>
        {report.missingChannelIds.map(id => {
          const a = accounts.find(a => a.id === id);
          return a && <Link key={id} className="mr-4 inline-block py-2 underline" href="/channels">Check {a.name} · {platform(a.identifier).name}</Link>;
        })}
      </details>
    )}
  </header>;
}
