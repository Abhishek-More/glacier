'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Empty } from '../../components/bits';
import { Checkbox } from '../../components/ui/checkbox';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { cn } from '../../lib/utils';
import type { Audience } from './insights';
import type { Report } from './model';
import { address } from './range';
import { CURVE_COLORS, RetentionChart } from './retention';
import { HEAD, int, Note, NUM, pct, ROW, useSort } from './table';

const MOST = CURVE_COLORS.length;

export function TagsPanel({ report: { tags, period, options } }: { report: Report }) {
  const params = useSearchParams();
  const sort = useSort<'posts' | 'views' | 'typical' | 'engagement' | 'percent'>('typical');
  const [picked, setPicked] = useState<string[] | null>(null);
  if (!tags.length) return <Empty>
    {options.tags.length ? `No tagged posts published ${period}. ` : 'Tags show how your formats, hooks and series compare. '}
    <Link href="/publishing" className="text-primary">Tag posts in Publishing</Link>
  </Empty>;
  const drawable = tags.filter(t => t.curve);
  const shown = drawable.filter(t => picked ? picked.includes(t.id) : drawable.indexOf(t) < MOST);
  const toggle = (id: string, on: boolean) => setPicked(on ? [...shown.map(t => t.id), id] : shown.map(t => t.id).filter(t => t !== id));
  return <>
    {shown.length > 0 && <div className="border-b px-4 py-4 @2xl:px-5">
      <h3 className="mb-3 font-semibold">Viewers still watching a typical post</h3>
      <RetentionChart curves={shown.map(t => ({ id: t.id, name: t.name, color: t.color, values: t.curve! }))} />
    </div>}
    <Table>
      <TableHeader>
        <TableRow className={HEAD}>
          <TableHead>Tag</TableHead>
          {sort.th('posts', 'Posts')}
          {sort.th('views', 'Views', 'hidden @lg:table-cell')}
          {sort.th('typical', 'Typical views')}
          {sort.th('engagement', 'Engagement', 'hidden @lg:table-cell')}
          {sort.th('percent', 'Avg. % viewed', 'hidden @2xl:table-cell')}
        </TableRow>
      </TableHeader>
      <TableBody>
        {sort.sort(tags).map(t => <TableRow key={t.id} className={ROW}>
          <TableCell className="w-full max-w-0">
            <div className="flex items-center gap-2.5">
              {drawable.length > 1 && <Checkbox checked={shown.includes(t)} disabled={!t.curve || (shown.length === MOST && !shown.includes(t))} aria-label={`Show retention of ${t.name}`}
                title={t.curve ? undefined : 'No retention curve'} onCheckedChange={on => toggle(t.id, on)} className="print:hidden" />}
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: t.color }} />
              {t.id ? <Link href={address(params, { tag: t.id, view: 'posts' })} title={t.name} className="truncate font-medium hover:text-primary">{t.name}</Link>
                : <span className="truncate text-muted-foreground">{t.name}</span>}
            </div>
          </TableCell>
          <TableCell className={NUM}>{int(t.posts)}</TableCell>
          <TableCell className={cn(NUM, 'hidden @lg:table-cell')}>{int(t.views)}</TableCell>
          <TableCell className={cn(NUM, 'font-semibold')}>{int(t.typical)}</TableCell>
          <TableCell className={cn(NUM, 'hidden @lg:table-cell')}>{pct(t.engagement)}</TableCell>
          <TableCell className={cn(NUM, 'hidden @2xl:table-cell')}>{pct(t.percent)}</TableCell>
        </TableRow>)}
      </TableBody>
    </Table>
    <Note><p>All-time numbers for posts published {period}. Typical is the middle post, so one hit doesn’t carry a tag.</p></Note>
  </>;
}

const regions = new Intl.DisplayNames('en-US', { type: 'region', fallback: 'code' });
const country = (code: string) => /^[A-Z]{2}$/.test(code) ? regions.of(code) ?? code : code;
const GENDERS: Record<string, string> = { male: 'Men', female: 'Women' };

export function AudiencePanel({ audience }: { audience: Audience | null }) {
  const [id, setId] = useState('');
  if (!audience) return <Empty>The audience can’t be loaded right now.</Empty>;
  const row = audience.find(a => a.id === id) ?? audience[0];
  if (!row) return <Empty>No audience numbers for these channels yet. Instagram shares them once a channel has 100 followers, and Facebook doesn’t have them.</Empty>;
  const groups = [
    { title: 'Age', rows: row.age.map(r => ({ ...r, name: r.key })) },
    { title: 'Gender', rows: row.gender.map(r => ({ ...r, name: GENDERS[r.key] ?? 'Not specified' })) },
    { title: 'Top countries', rows: row.country.map(r => ({ ...r, name: country(r.key) })) },
  ];
  return <>
    <div className="px-4 pt-4 @2xl:px-5">
      {audience.length > 1 ? <NativeSelect aria-label="Audience of" value={row.id} onChange={e => setId(e.target.value)} className="max-w-full print:hidden">
        {audience.map(a => <NativeSelectOption key={a.id} value={a.id}>{a.name}</NativeSelectOption>)}
      </NativeSelect> : null}
      <p className={cn('font-medium', audience.length > 1 && 'hidden print:block')}>{row.name}</p>
    </div>
    <div className="grid gap-x-10 gap-y-6 p-4 @2xl:grid-cols-3 @2xl:p-5">
      {groups.map(({ title, rows }) => <section key={title} className="min-w-0">
        <h3 className="mb-2 font-semibold">{title}</h3>
        {rows.length ? <ul className="grid gap-2.5">
          {rows.map(r => <li key={r.key} className="text-[13px]">
            <p className="flex justify-between gap-3"><span className="truncate" title={r.name}>{r.name}</span><span className="font-medium tabular-nums">{pct(r.percent)}</span></p>
            <span aria-hidden className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, r.percent)}%`, background: 'var(--chart-1)' }} /></span>
          </li>)}
        </ul> : <p className="text-[13px] text-muted-foreground">Not reported.</p>}
      </section>)}
    </div>
    <Note><p>YouTube describes viewers and Instagram describes followers. An average counts each channel the same. Facebook doesn’t have these numbers.</p></Note>
  </>;
}
