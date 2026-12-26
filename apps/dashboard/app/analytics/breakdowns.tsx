'use client';

import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext, useState, type CSSProperties, type ReactNode } from 'react';
import { Empty } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact } from '../../lib/format';
import { cn } from '../../lib/utils';
import { AudiencePanel, TagsPanel } from './panels';
import type { Audience } from './insights';
import { kept, type Account, type Brand, type Report, type Series } from './model';
import { Posts } from './posts-table';
import { address, span } from './range';
import { HEAD, Identity, int, LG, Note, NUM, Pager, pct, Printing, ROW, signed, tone, usePage, useSort, XL } from './table';

const MOMENTUM = { Accelerating: 'text-success', Stagnant: 'text-muted-foreground', Declining: 'text-destructive' };
const SORTS = {
  views: 'Views', posts: 'Posts', change: 'Change',
  engagement: 'Engagement', followers: 'New followers', total: 'Followers',
};
type Key = keyof typeof SORTS;
type Sort = ReturnType<typeof useSort<Key>>;

const share = (n: number | null, total: number | null) =>
  n == null || !total ? '–' : `${n > 0 && n < total / 100 ? '<1' : Math.round((100 * n) / total)}% share`;

export function Breakdowns({ report, audience, postCount, compose }: { report: Report; audience: Audience | null; postCount: number; compose: boolean }) {
  const params = useSearchParams();
  const printing = useContext(Printing).on;
  const { accounts, brands, filter } = report;
  // A choice of one isn't worth a tab.
  const tabs = [
    ...accounts.length === 1 ? [] : [{ key: 'channels', label: 'Channels', count: accounts.length, panel: <Channels report={report} /> }],
    ...brands.length > 1 ? [{ key: 'brands', label: 'Brands', panel: <Brands report={report} /> }] : [],
    { key: 'posts', label: 'Posts', count: postCount, panel: <Posts report={report} postCount={postCount} compose={compose} /> },
    { key: 'tags', label: 'Tags', panel: <TagsPanel report={report} /> },
    { key: 'audience', label: 'Audience', panel: <AudiencePanel audience={audience} /> },
  ];
  const wanted = params.get('view');
  const usual = filter.tag || accounts.length === 1 ? 'posts' : brands.length > 1 ? 'brands' : 'channels';
  const tab = tabs.find(t => t.key === wanted)?.key ?? usual;
  if (printing) return <div className="@container grid min-w-0 gap-6">
    {tabs.map(t => <section key={t.key} className="min-w-0"><h2 className="mb-2 text-[19px] font-semibold tracking-tight">{t.label}</h2><div className="border-t">{t.panel}</div></section>)}
  </div>;

  return (
    // In the address without a trip to the server, so a bookmark or a takeaway opens the right one.
    <Tabs value={tab} onValueChange={key => history.replaceState(null, '', address(params, { view: String(key) }))} aria-label="Performance breakdown" render={<section />}
      className="@container min-w-0 gap-0 overflow-hidden border-b">
      <div className="border-b pr-4 @2xl:pr-5">
        {/* Full-height tabs so the active underline sits on the divider, as in the Paper design. */}
        <TabsList variant="line" aria-label="Breakdown" className="h-[51px] max-w-full min-w-0 justify-start gap-4 overflow-x-auto p-0 [scrollbar-width:none] @2xl:h-[54px] @2xl:gap-6">
          {tabs.map(({ key, label, count }) => (
            <TabsTrigger key={key} value={key}
              className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 pt-0.5 pb-0 font-[490] tracking-[-0.01em] text-muted-foreground after:hidden hover:text-foreground data-active:hover:text-primary focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 focus-visible:outline-none data-active:border-primary data-active:focus-visible:border-primary data-active:font-[610] data-active:text-primary">
              {label}
              {count != null && (
                <span className={cn('rounded-[5px] px-[5px] text-xs leading-[19px] font-semibold tabular-nums',
                  key === tab ? 'bg-tint text-primary' : 'bg-muted text-muted-foreground')}>
                  {count.toLocaleString('en-US')}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tabs.map(({ key, panel }) => <TabsContent key={key} value={key}>{panel}</TabsContent>)}
    </Tabs>
  );
}

function Channels({ report }: { report: Report }) {
  const params = useSearchParams();
  const sort: Sort = useSort<Key>('views');
  const [all, setAll] = useState(false);
  const rows = sort.sort(report.accounts);
  const { total } = report;
  const pages = usePage(rows, `${sort.key}|${sort.dir}`);
  const against = report.range.compare && span(report.range.compare);
  const empty = <Empty>No channel analytics {report.period}.</Empty>;
  const identity = (a: Account, sub?: ReactNode) => (
    <Identity name={<Link href={address(params, { channel: a.id })} title={a.name} className="hover:text-primary">{a.name}</Link>} identifier={a.identifier} sub={sub} className="flex-1" />
  );
  const view = (next: boolean) => { setAll(next); sort.set(['views', 1]); };

  return (
    <>
      <div className="hidden @2xl:block">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow className={HEAD}>
                <TableHead className="w-8">#</TableHead>
                <TableHead>Channel</TableHead>
                {sort.th('posts', 'Posts', XL)}
                {sort.th('views', 'Views')}
                <TableHead className="text-right">Momentum</TableHead>
                {sort.th('change', 'Change')}
                {sort.th('engagement', 'Engagement', LG)}
                {sort.th('followers', 'New followers', XL)}
                {sort.th('total', 'Followers', LG)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {pages.shown.map((a, i) => (
                <TableRow key={a.id} className={ROW}>
                  <TableCell className="text-[13px] text-muted-foreground tabular-nums">{pages.page * pages.size + i + 1}</TableCell>
                  <TableCell className="w-full max-w-0">{identity(a)}</TableCell>
                  <TableCell className={cn(NUM, XL)}>{int(a.posts)}</TableCell>
                  <TableCell className={NUM}>
                    <div className="font-[610]">{int(a.views)}</div>
                    <div className="text-xs text-muted-foreground">{share(a.views, total.views)}</div>
                  </TableCell>
                  <TableCell><ChannelSpark account={a} className="ml-auto" /></TableCell>
                  <TableCell className={cn(NUM, 'font-medium', tone(a.change))}>{signed(a.change, pct(a.change))}</TableCell>
                  <TableCell className={cn(NUM, LG)}>{pct(a.engagement)}</TableCell>
                  <TableCell className={cn(NUM, XL)}>
                    {signed(a.followers, int(a.followers))}
                    {kept(a) != null && <div className="text-xs text-muted-foreground">{signed(kept(a), int(kept(a)))} net</div>}
                  </TableCell>
                  <TableCell className={cn(NUM, LG)}>{int(a.total)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : empty}
        <Note>
          <p>Momentum: daily views over 14 days{against && ` · Change: views against ${against}`}</p>
          <Pager pages={pages} noun="channels" />
        </Note>
      </div>

      <div className="@2xl:hidden">
        {!all && rows.length > 0 && <div className="flex items-center justify-between gap-3 border-b px-4 py-2 text-[13px] text-muted-foreground">
          <span>{against && `Change against ${against}`}</span>
          <NativeSelect aria-label="Sort channels" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="shrink-0 text-foreground">
            {Object.entries(SORTS).map(([k, label]) => <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>}
        {all ? (
          <>
            <Button variant="link" size="sm" onClick={() => view(false)} className="mx-2 mt-3">
              <ArrowLeft aria-hidden />Top channels
            </Button>
            {rows.length ? (
              <>
                <div className="mt-3 flex items-center gap-1 border-b px-2 pb-2 text-xs font-[490] text-muted-foreground @xs:gap-3 @xs:px-4">
                  <span className="flex-1">Channel</span>
                  <span className="w-20 text-right">{sort.button('views', 'Views')}</span>
                </div>
                <ul className="divide-y px-2 @xs:px-4">
                  {rows.map(a => (
                    <li key={a.id} className="flex items-center gap-1 py-3 @xs:gap-3">
                      {identity(a, <ChannelSpark account={a} />)}
                      <span className="w-20 text-right font-semibold tabular-nums">{int(a.views)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : empty}
            <p className="border-t px-4 py-3 text-xs text-muted-foreground">
              Graphs show daily views over 14 days.
            </p>
          </>
        ) : rows.length ? (
          <>
            <ul className="divide-y px-4">
              {rows.slice(0, 4).map((a, i) => (
                <li key={a.id} className="flex items-center gap-3 py-3">
                  <span className="w-3 text-[13px] text-muted-foreground tabular-nums">{i + 1}</span>
                  {identity(a)}
                  <ChannelSpark account={a} />
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold">{sort.key === 'engagement' || sort.key === 'change' ? pct(a[sort.key]) : compact(a[sort.key])}</div>
                    {sort.key === 'views'
                      ? a.change != null && <div className={cn('text-xs font-medium', tone(a.change))}>{signed(a.change, pct(a.change))}</div>
                      : <div className="text-xs text-muted-foreground">{SORTS[sort.key]}</div>}
                  </div>
                </li>
              ))}
            </ul>
            <Button variant="ghost" onClick={() => view(true)} className="h-11 w-full rounded-none border-t border-t-border text-primary">
              View all {rows.length} channels<ArrowRight aria-hidden />
            </Button>
          </>
        ) : empty}
      </div>
    </>
  );
}

function Brands({ report: { brands, chart, range } }: { report: Report }) {
  const params = useSearchParams();
  const sort = useSort<Key>('views');
  return <><Table>
    <TableHeader>
      <TableRow className={HEAD}>
        <TableHead>Brand</TableHead>
        {sort.th('posts', 'Posts', LG)}
        {sort.th('views', 'Views')}
        {sort.th('change', 'Change', 'hidden @lg:table-cell')}
        {sort.th('engagement', 'Engagement', LG)}
        {sort.th('followers', 'New followers', XL)}
        {sort.th('total', 'Followers', XL)}
        <TableHead className={cn(NUM, XL)}>Views / post</TableHead>
        <TableHead className="hidden text-right @2xl:table-cell">{chart.weekly ? 'Weekly views' : 'Daily views'}</TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {sort.sort(brands).map((b: Brand) => (
        <TableRow key={b.id} className={cn(ROW, '[&_td]:py-4')}>
          <TableCell className="w-full max-w-0">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl font-semibold text-white @2xl:size-10"
                style={{ background: b.color }}>{b.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
              <div className="min-w-0">
                <p title={b.name} className="truncate font-semibold @2xl:text-base"><Link href={address(params, { brand: b.id, channel: null })} className="hover:text-primary">{b.name}</Link></p>
                <p className="text-[13px] text-muted-foreground">{b.channelIds.length} {b.channelIds.length === 1 ? 'channel' : 'channels'}</p>
              </div>
            </div>
          </TableCell>
          <TableCell className={cn(NUM, LG)}>{int(b.posts)}</TableCell>
          <TableCell className={cn(NUM, 'font-semibold @2xl:text-lg')} title={int(b.views)}>
            {compact(b.views)}
            {b.change != null && <div className={cn('text-xs font-medium @lg:hidden', tone(b.change))}>{signed(b.change, pct(b.change))}</div>}
          </TableCell>
          <TableCell className={cn(NUM, 'hidden font-medium @lg:table-cell', tone(b.change))}>{signed(b.change, pct(b.change))}</TableCell>
          <TableCell className={cn(NUM, LG)}>{pct(b.engagement)}</TableCell>
          <TableCell className={cn(NUM, XL)}>{signed(b.followers, int(b.followers))}</TableCell>
          <TableCell className={cn(NUM, XL)}>{int(b.total)}</TableCell>
          <TableCell className={cn(NUM, XL)}>{int(b.posts && b.views != null ? b.views / b.posts : null)}</TableCell>
          <TableCell className="hidden @2xl:table-cell"><Spark values={chart.stacks.find(s => s.id === b.id)?.bars.views ?? []} label={chart.weekly ? 'Weekly views' : 'Daily views'} width={132} height={38} style={{ color: b.color }} className="ml-auto" /></TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>
  {range.compare && <Note><p>Change: views against {span(range.compare)}</p></Note>}</>;
}

const ChannelSpark = ({ account, className }: { account: Account; className?: string }) =>
  <Spark values={account.spark} label="Daily views, last 14 days" width={52} height={22} className={cn(account.momentum ? MOMENTUM[account.momentum] : 'text-primary', className)} />;

function Spark({ values, label, width, height, className, style }: { values: Series; label: string; width: number; height: number; className?: string; style?: CSSProperties }) {
  const nums = values.filter(v => v != null);
  if (!nums.length) return <span className="block text-right text-muted-foreground">–</span>;
  const min = Math.min(...nums), max = Math.max(...nums);
  let path = '';
  values.forEach((v, i) => {
    if (v == null) return;
    const x = 1 + (width - 2) * i / Math.max(1, values.length - 1);
    const y = min === max ? height / 2 : height - 3 - (height - 6) * (v - min) / (max - min);
    path += `${values[i - 1] == null ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    if (values[i - 1] == null && values[i + 1] == null) path += 'h0.1';
  });
  return <svg width={width} height={height} role="img" style={style} className={cn('shrink-0', className)}
    aria-label={`${label}: from ${compact(nums[0])} to ${compact(nums.at(-1))}, highest ${compact(max)}`}>
    <path d={path} fill="none" stroke="currentColor" strokeWidth={width > 100 ? 2 : 1.7} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
