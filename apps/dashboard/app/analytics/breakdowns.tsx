'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext } from 'react';
import { Empty } from '../../components/bits';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Account, PageReport } from './model';
import { address } from './range';
import { HEAD, Identity, int, LG, More, Note, NUM, Pager, pct, Printing, ROW, useMore, usePage, useSort } from './table';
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
  if (printing) return <div className="@container grid min-w-0 gap-6">
    {tabs.map(t => <section key={t.key} className="min-w-0"><h2 className="mb-2 text-[19px] font-semibold tracking-tight">{t.label}</h2><div className="border-t">{t.panel}</div></section>)}
  </div>;
  const tab = params.get('view') === 'videos' ? 'videos' : 'channels';

  return (
    // In the address without a trip to the server, so a bookmark opens the right one.
    <Tabs value={tab} onValueChange={key => history.replaceState(null, '', address(params, { view: String(key) }))} aria-label="Performance breakdown" render={<section />}
      className="@container min-w-0 gap-0 overflow-hidden border-b">
      <div className="border-b">
        {/* Full-height tabs so the active underline sits on the divider, as in the Paper design. */}
        <TabsList variant="line" aria-label="Breakdown" className="h-12 max-w-full min-w-0 justify-start gap-6 p-0">
          {tabs.map(({ key, label, count }) => (
            <TabsTrigger key={key} value={key}
              className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 pt-0.5 pb-0 font-[490] tracking-[-0.01em] text-muted-foreground after:hidden hover:text-foreground data-active:hover:text-primary focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 focus-visible:outline-none data-active:border-primary data-active:focus-visible:border-primary data-active:font-[610] data-active:text-primary">
              {label}
              <span className={cn('rounded-[5px] px-[5px] text-xs leading-[19px] font-semibold tabular-nums', key === tab ? 'bg-tint text-primary' : 'bg-muted text-muted-foreground')}>
                {count.toLocaleString('en-US')}
              </span>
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
  const name = (a: Account) => <Link href={address(params, { channel: a.id })} title={a.name} className="hover:text-primary">{a.name}</Link>;
  const legend = 'Green: more views in the last 7 days than the 7 before. Red: fewer. Gray: about the same.';

  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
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
                <TableCell className="w-full max-w-0"><Identity name={name(a)} identifier={a.identifier} /></TableCell>
                <TableCell className={cn(NUM, 'font-semibold')}>{int(a.views)}</TableCell>
                <TableCell className={NUM}>{int(a.total)}</TableCell>
                <TableCell className={NUM}>{pct(a.engagement)}</TableCell>
                <TableCell className={cn(NUM, LG)}>{int(a.posts)}</TableCell>
                <TableCell><Spark account={a} width={120} height={32} className="ml-auto" /></TableCell>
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
        <div className="flex items-center justify-between gap-3 py-2 text-[13px] text-muted-foreground">
          <span>Views and engagement</span>
          <NativeSelect aria-label="Sort channels" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="shrink-0 text-foreground">
            {Object.entries(SORTS).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <ul className="divide-y border-t">
          {more.shown.map(a => (
            <li key={a.id} className="flex items-center gap-3 py-3">
              <Identity name={name(a)} identifier={a.identifier} sub={sort.key === 'posts' ? `${int(a.posts)} posts` : `${compact(a.total)} followers`} className="flex-1" />
              <Spark account={a} width={72} height={28} />
              <div className="w-16 shrink-0 text-right tabular-nums">
                <div className="font-semibold">{compact(a.views)}</div>
                <div className="text-[13px] text-muted-foreground">{pct(a.engagement)}</div>
              </div>
            </li>
          ))}
        </ul>
        <More more={more} noun="channels" />
        <p className="border-t py-3 text-[13px] text-muted-foreground">Lines show daily views over 14 days. {legend}</p>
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
  return <svg width={width} height={height} role="img" className={cn('shrink-0', momentum ? MOMENTUM[momentum] : 'text-primary', className)}
    aria-label={`Daily views, last 14 days: from ${compact(nums[0])} to ${compact(nums.at(-1))}, highest ${compact(max)}`}>
    <path d={path} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
