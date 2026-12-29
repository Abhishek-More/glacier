'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext } from 'react';
import { Empty } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Account, PageReport } from './model';
import { address } from './range';
import { int, LG, MAIN, More, Note, NUM, Pager, pct, Printing, ROW, useMore, usePage, useSort } from './table';
import { Videos } from './videos';

const MOMENTUM = { Accelerating: 'text-success', Stagnant: 'text-muted-foreground', Declining: 'text-destructive' };
const SORTS = { views: 'Views', total: 'Followers', engagement: 'Engagement', posts: 'Posts' };
type Key = keyof typeof SORTS;

export function Breakdowns({ report, videoCount, compose }: { report: PageReport; videoCount: number; compose: boolean }) {
  const params = useSearchParams();
  const printing = useContext(Printing);
  const tabs = [
    { key: 'channels', label: 'Channels', count: report.accounts.length, panel: <Channels report={report} /> },
    { key: 'videos', label: 'Videos', count: videoCount, panel: <Videos key={address(params, { view: null })} report={report} videoCount={videoCount} compose={compose} /> },
  ];
  if (printing) return <div className="@container grid min-w-0 gap-6 pt-2">
    {tabs.map(t => <section key={t.key} className="min-w-0"><h2 className="mb-2 text-base font-semibold">{t.label}</h2><div className="border-t">{t.panel}</div></section>)}
  </div>;
  const tab = params.get('view') === 'videos' ? 'videos' : 'channels';

  return (
    // In the address without a trip to the server, so a bookmark opens the right one.
    <Tabs value={tab} onValueChange={key => history.replaceState(null, '', address(params, { view: String(key) }))} aria-label="Performance breakdown" render={<section />}
      className="@container min-w-0 gap-0">
      <div className="flex h-11 items-center border-y px-(--edge)">
        {/* The words line up with the rows below, not the pills around them. */}
        <TabsList aria-label="Breakdown" className="-ml-2.5">
          {tabs.map(({ key, label, count }) => (
            <TabsTrigger key={key} value={key}>
              {label}
              <span className="text-xs font-normal text-muted-foreground tabular-nums">{count.toLocaleString('en-US')}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {tabs.map(({ key, panel }) => <TabsContent key={key} value={key}>{panel}</TabsContent>)}
    </Tabs>
  );
}

function Channels({ report }: { report: PageReport }) {
  const params = useSearchParams();
  const sort = useSort<Key>('views');
  const rows = sort.sort(report.accounts);
  const pages = usePage(rows, `${sort.key}|${sort.dir}`);
  const more = useMore(rows);
  if (!rows.length) return <Empty>No channel analytics {report.period}.</Empty>;
  const name = (a: Account) => <Link data-nav-row href={address(params, { channel: a.id })} title={a.name} className={cn(MAIN, 'hover:underline')}>{a.name}</Link>;
  const legend = 'Green: more views in the last 7 days than the 7 before. Red: fewer. Gray: about the same.';

  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={ROW}>
              <TableHead>Channel</TableHead>
              {sort.th('views', 'Views')}
              {sort.th('total', 'Followers')}
              {sort.th('engagement', 'Engagement')}
              {sort.th('posts', 'Posts', LG)}
              <TableHead className="text-right">Last 14 days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.shown.map(a => (
              <TableRow key={a.id} className={ROW}>
                <TableCell className="w-full max-w-0">
                  <div className="flex items-center gap-2.5">
                    <PlatformIcon identifier={a.identifier} size={16} />{name(a)}
                    <span className="shrink-0 text-muted-foreground">{platform(a.identifier).name}</span>
                  </div>
                </TableCell>
                <TableCell className={cn(NUM, 'font-medium')}>{int(a.views)}</TableCell>
                <TableCell className={NUM}>{int(a.total)}</TableCell>
                <TableCell className={NUM}>{pct(a.engagement)}</TableCell>
                <TableCell className={cn(NUM, LG)}>{int(a.posts)}</TableCell>
                <TableCell><Spark account={a} width={96} height={24} className="ml-auto" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Note>
          <p>{legend}</p>
          <Pager pages={pages} noun="channels" />
        </Note>
      </div>

      <div className="@2xl:hidden">
        <div className="flex items-center justify-between gap-3 px-(--edge) py-2 text-muted-foreground print:hidden">
          <span>Views and engagement</span>
          <NativeSelect aria-label="Sort channels" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="shrink-0 text-foreground">
            {Object.entries(SORTS).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <ul className="divide-y border-t">
          {more.shown.map(a => (
            <li key={a.id} className="flex items-center gap-3 px-(--edge) py-3">
              <PlatformIcon identifier={a.identifier} size={16} />
              <div className="min-w-0 flex-1">
                <div className="flex">{name(a)}</div>
                <p className="truncate text-xs text-muted-foreground">{sort.key === 'posts' ? `${int(a.posts)} posts` : `${compact(a.total)} followers`}</p>
              </div>
              <Spark account={a} width={72} height={28} />
              <div className="w-16 shrink-0 text-right tabular-nums">
                <div className="font-medium">{compact(a.views)}</div>
                <div className="text-xs text-muted-foreground">{pct(a.engagement)}</div>
              </div>
            </li>
          ))}
        </ul>
        <More more={more} noun="channels" />
        <Note><p>Lines show daily views over 14 days. {legend}</p></Note>
      </div>
    </>
  );
}

function Spark({ account: { spark: values, momentum }, width, height, className }: { account: Account; width: number; height: number; className?: string }) {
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
  return <svg width={width} height={height} role="img" className={cn('shrink-0', momentum ? MOMENTUM[momentum] : 'text-muted-foreground', className)}
    aria-label={`Daily views, last 14 days: from ${compact(nums[0])} to ${compact(nums.at(-1))}, highest ${compact(max)}`}>
    <path d={path} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
