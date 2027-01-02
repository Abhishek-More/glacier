'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext, useEffect, useRef } from 'react';
import { BrandMark, Empty } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { ownNumber, type Brand, type PageReport } from './model';
import { address } from './range';
import { int, LG, MAIN, More, Note, NUM, Pager, pct, Printing, ROW, useMore, usePage, useSort } from './table';
import { Videos } from './videos';

const MOMENTUM = { Accelerating: 'text-success', Stagnant: 'text-muted-foreground', Declining: 'text-destructive' };
const SORTS = { views: 'Views', total: 'Followers', engagement: 'Engagement', posts: 'Posts' };
type Key = keyof typeof SORTS;

export function Breakdowns({ report, videoCount, compose }: { report: PageReport; videoCount: number; compose: boolean }) {
  const params = useSearchParams();
  const printing = useContext(Printing);
  const queries = useQueryClient();
  const seen = useRef(report);
  // A new report makes the videos and posts loaded beside the old one out of date.
  useEffect(() => {
    if (seen.current === report) return;
    seen.current = report;
    void queries.invalidateQueries({ queryKey: ['analytics'] });
  }, [report, queries]);
  const tabs = [
    { key: 'brands', label: 'Brands', count: report.brands.length, panel: <Brands report={report} /> },
    { key: 'videos', label: 'Videos', count: videoCount, panel: <Videos key={address(params, { view: null })} report={report} videoCount={videoCount} compose={compose} /> },
  ];
  if (printing) return <div className="@container grid min-w-0 gap-6 pt-2">
    {tabs.map(t => <section key={t.key} className="min-w-0"><h2 className="mb-2 text-base font-semibold">{t.label}</h2><div className="border-t">{t.panel}</div></section>)}
  </div>;
  const tab = params.get('view') === 'videos' ? 'videos' : 'brands';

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

function Brands({ report }: { report: PageReport }) {
  const params = useSearchParams();
  const sort = useSort<Key>('views');
  const rows = sort.sort(report.brands);
  const pages = usePage(rows, `${sort.key}|${sort.dir}`);
  const more = useMore(rows);
  if (!rows.length) return <Empty>No analytics {report.period}.</Empty>;
  const name = (b: Brand) => <Link data-nav-row href={address(params, { brand: b.id })} title={b.name} className={cn(MAIN, 'hover:underline')}>{b.name}</Link>;

  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={ROW}>
              <TableHead>Brand</TableHead>
              {sort.th('views', 'Views')}
              {sort.th('total', 'Followers')}
              {sort.th('engagement', 'Engagement')}
              {sort.th('posts', 'Posts', LG)}
              <TableHead className="text-right">Last 14 days</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.shown.map(b => (
              <TableRow key={b.id} className={ROW}>
                <TableCell className="w-full max-w-0">
                  <div className="flex items-center gap-2.5">
                    <BrandMark brand={b} />{name(b)}
                    <Platforms keys={b.platforms} />
                  </div>
                </TableCell>
                <TableCell className={cn(NUM, 'font-medium')}>{int(b.views)}</TableCell>
                <TableCell className={NUM}>{int(b.total)}</TableCell>
                <TableCell className={NUM}>{pct(b.engagement)}</TableCell>
                <TableCell className={cn(NUM, LG)}>{int(b.posts)}</TableCell>
                <TableCell><Spark brand={b} width={96} height={24} className="ml-auto" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Note>
          <p>{ownNumber(report)}</p>
          <div className="ml-auto"><Pager pages={pages} noun="brands" /></div>
        </Note>
      </div>

      <div className="@2xl:hidden">
        <div className="flex items-center justify-between gap-3 px-(--edge) py-2 text-muted-foreground print:hidden">
          <span>Views and engagement</span>
          <NativeSelect aria-label="Sort brands" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="shrink-0 text-foreground">
            {Object.entries(SORTS).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <ul className="divide-y border-t">
          {more.shown.map(b => (
            <li key={b.id} className="flex items-center gap-3 px-(--edge) py-3">
              <BrandMark brand={b} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">{name(b)}<Platforms keys={b.platforms} /></div>
                <p className="truncate text-xs text-muted-foreground">{sort.key === 'posts' ? `${int(b.posts)} posts` : `${compact(b.total)} followers`}</p>
              </div>
              <Spark brand={b} width={72} height={28} />
              <div className="w-16 shrink-0 text-right tabular-nums">
                <div className="font-medium">{compact(b.views)}</div>
                <div className="text-xs text-muted-foreground">{pct(b.engagement)}</div>
              </div>
            </li>
          ))}
        </ul>
        <More more={more} noun="brands" />
        <Note><p>Lines show daily views over 14 days. {ownNumber(report)}</p></Note>
      </div>
    </>
  );
}

const Platforms = ({ keys }: { keys: string[] }) => <span className="flex shrink-0 items-center gap-1">
  {keys.map(key => <PlatformIcon key={key} identifier={key} size={14} />)}<span className="sr-only">{keys.map(key => platform(key).name).join(', ')}</span>
</span>;

function Spark({ brand: { spark: values, momentum }, width, height, className }: { brand: Brand; width: number; height: number; className?: string }) {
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
