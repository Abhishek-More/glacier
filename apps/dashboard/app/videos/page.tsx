import { Eye, Heart, MessageCircle, Plus, Search } from 'lucide-react';
import Link from 'next/link';
import { Empty, VideoStatus } from '../../components/bits';
import { Jump, Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { library, UUID, type Video } from '../../lib/data';
import { ago, clock, compact } from '../../lib/format';
import { postResults, sampleSettled } from '../../lib/insights';
import { videoCounters } from '../../lib/native-analytics';
import { COMMENTS, find, LIKES, recentReleases, value, VIEWS } from '../../lib/postiz';

export default function Page({ searchParams }: PageProps<'/videos'>) {
  return <Shell title="Video library" section="/videos" header={
    <Button nativeButton={false} render={<Link href="/videos/new" />}><Plus aria-hidden />New video</Button>
  }><Library searchParams={searchParams} /></Shell>;
}

const LIMIT = 120;
const STATS = [
  ['views', Eye, VIEWS],
  ['likes', Heart, LIKES],
  ['comments', MessageCircle, COMMENTS],
] as const;
type Totals = Record<typeof STATS[number][0], number | null>;
const STATUSES = { generating: 'Generating', rendered: 'Rendered', drafted: 'Drafted', scheduled: 'Scheduled', published: 'Published', failed: 'Failed' } as const;
const DAYS = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' } as const;
type Query = { q?: string; status?: string; brand?: string; days?: string; sort?: string };

const one = (value: string | string[] | undefined) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1]));
  return params.size ? `/videos?${params}` : '/videos';
};

async function Library({ searchParams }: Pick<PageProps<'/videos'>, 'searchParams'>) {
  const raw = await searchParams;
  const [status, brandId, days] = [one(raw.status), one(raw.brand), one(raw.days)];
  const sort = one(raw.sort);
  const metric = STATS.find(([key]) => key === sort)?.[0];
  const query: Query = {
    q: one(raw.q)?.slice(0, 100),
    status: status && Object.hasOwn(STATUSES, status) ? status : undefined,
    brand: brandId && UUID.test(brandId) ? brandId : undefined,
    days: days && Object.hasOwn(DAYS, days) ? days : undefined,
    sort: sort === 'oldest' ? sort : metric,
  };
  const published = await recentReleases();
  const rank = metric && (!query.status || query.status === 'published');
  const { list, counts, brands } = await library({
    q: query.q, status: query.status as Video['status'] | undefined, brand: query.brand, days: Number(query.days) || undefined, oldest: sort === 'oldest',
  }, rank ? null : LIMIT, published.map(p => p.id));
  const count = [...counts.values()].reduce((a, b) => a + b, 0);
  const shown = query.status ? counts.get(query.status as Video['status']) ?? 0 : count;
  const filtered = !!(query.q || query.status || query.brand || query.days);
  if (!filtered && !count) return <Empty>No videos yet.</Empty>;

  const ids = new Set(list.flatMap(v => v.status === 'published' ? v.postiz_post_ids : []));
  const linked = published.filter(p => ids.has(p.id)).sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  // Native sync can confirm a release before the cached Postiz queue updates.
  for (const p of linked) ids.delete(p.id);
  const now = Date.now();
  const [counters, metrics] = await Promise.all([
    videoCounters(linked, [...ids]),
    postResults([...linked.slice(0, 10), ...sampleSettled(linked, now)], now),
  ]);
  const totals = new Map<Video, Totals>();
  for (const video of list) {
    if (video.status !== 'published') continue;
    const sums: Totals = { views: null, likes: null, comments: null };
    for (const id of new Set(video.postiz_post_ids)) {
      const counter = counters.get(id);
      for (const [key, , patterns] of STATS) {
        const n = counter?.[key] ?? value(find(metrics.get(id), patterns));
        if (n != null && Number.isFinite(n)) sums[key] = (sums[key] ?? 0) + n;
      }
    }
    totals.set(video, sums);
  }
  // Rank before the display limit. Stable sort keeps newest first for ties, including missing counts.
  if (rank) {
    list.sort((a, b) => (totals.get(b)?.[metric] ?? -1) - (totals.get(a)?.[metric] ?? -1));
    if (list.length > LIMIT) list.length = LIMIT;
  }

  function engagement(video: Video) {
    const sums = totals.get(video);
    if (!sums) return null;
    return (
      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] font-medium tabular-nums">
        {STATS.map(([key, Icon]) => {
          const amount = sums[key];
          return (
            <div key={key} className="flex items-center gap-1" title={`${key}: ${amount?.toLocaleString('en-US') ?? 'Unavailable'}`}>
              <dt><Icon size={14} className="text-muted-foreground" aria-hidden /><span className="sr-only">{key}</span></dt>
              <dd>{compact(amount)}</dd>
            </div>
          );
        })}
      </dl>
    );
  }

  const brand = brands.find(b => b.id === query.brand)?.name;
  const scope = [query.q && `match “${query.q}”`, brand && `in ${brand}`, query.days && `from the ${DAYS[Number(query.days) as keyof typeof DAYS].toLowerCase()}`]
    .filter(Boolean).join(' ');
  return <>
    <Refresh active={list.some(v => v.status === 'generating')} />
    <Tabs value={query.status ?? 'all'}>
      <TabsList variant="line" aria-label="Video status"
        className="w-full justify-start gap-5 overflow-x-auto border-b px-0 [scrollbar-width:none] group-data-horizontal/tabs:h-11 *:flex-none *:px-0 *:after:bg-primary *:data-active:text-primary">
        {[['all', 'All', count] as const, ...Object.entries(STATUSES).map(([key, label]) => [key, label, counts.get(key as Video['status']) ?? 0] as const)]
          .map(([key, label, count]) => <TabsTrigger key={key} value={key} nativeButton={false}
            render={<Link href={href(query, { status: key === 'all' ? undefined : key })} />}>
            {label}<span className="font-mono text-xs tabular-nums opacity-70">{count}</span>
          </TabsTrigger>)}
      </TabsList>
    </Tabs>

    <div className="flex flex-wrap items-center gap-2">
      <form action="/videos" role="search" className="relative w-full sm:w-72">
        <Search size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" name="q" defaultValue={query.q} placeholder="Search by title or tip" aria-label="Search videos" className="h-9 pl-8" />
        {Object.entries(query).map(([key, value]) => key !== 'q' && value && <input key={key} type="hidden" name={key} value={value} />)}
      </form>
      <Jump label="Filter by brand" value={query.brand ?? ''} options={[
        { value: '', label: 'All brands', href: href(query, { brand: undefined }) },
        ...brands.map(b => ({ value: b.id, label: b.name, href: href(query, { brand: b.id }) })),
      ]} />
      <Jump label="Filter by date" value={query.days ?? ''} options={[
        { value: '', label: 'All dates', href: href(query, { days: undefined }) },
        ...Object.entries(DAYS).map(([days, label]) => ({ value: days, label, href: href(query, { days }) })),
      ]} />
      <span className="sm:ml-auto">
        <Jump label="Sort" value={query.sort ?? ''} options={[
          { value: '', label: 'Newest first', href: href(query, { sort: undefined }) },
          { value: 'oldest', label: 'Oldest first', href: href(query, { sort: 'oldest' }) },
          ...STATS.map(([key]) => ({ value: key, label: `Most ${key}`, href: href(query, { sort: key }) })),
        ]} />
      </span>
    </div>

    {filtered && <p className="text-[13px] text-muted-foreground">
      <span className="font-semibold text-foreground">{shown} {shown === 1 ? 'video' : 'videos'}</span>{scope && ` ${scope}`}
      {' · '}<Link href={href({}, { sort: query.sort })} className="font-medium text-primary">Clear filters</Link>
    </p>}

    {!list.length ? <Empty>No videos match these filters.</Empty> : <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {list.map(v => (
          <Link key={v.id} href={`/videos/${v.id}`} className="group flex min-w-0 flex-col gap-2.5">
            <div className="relative aspect-[9/16] overflow-hidden rounded-[13px] bg-[#0E1013]">
              {v.preview_url
                ? <video src={`${v.preview_url}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
                : <span className="flex size-full items-center justify-center p-4 text-center text-[13px] text-white/60">
                    {v.status === 'generating' ? `${v.stage ?? 'Generating'}…` : v.status === 'failed' ? 'Generation failed' : 'Preview appears once uploaded to Postiz'}
                  </span>}
              {v.duration_seconds != null && (
                <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 font-mono text-xs text-white">{clock(v.duration_seconds)}</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 font-[570] group-hover:text-primary">{v.title ?? v.tip}</p>
              <p className="truncate text-muted-foreground">{v.niche} · {ago(v.created_at)}</p>
            </div>
            <VideoStatus video={v} />
            {engagement(v)}
          </Link>
        ))}
      </div>
      {shown > list.length && <p className="text-center text-[13px] text-muted-foreground">Showing the first {list.length} of {shown}. Narrow the search to see the rest.</p>}
    </>}
  </>;
}
