import { ArrowUpDown } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { cache, Suspense } from 'react';
import { Empty, Still, VideoStatus } from '../../components/bits';
import { HoverLink, Refresh } from '../../components/client';
import { FilterMenu, LinkMenu } from '../../components/filter-menu';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { Views } from '../../components/views';
import { library, studioPage, UUID, type Video } from '../../lib/data';
import { ago, clock, compact, platform } from '../../lib/format';
import { videoCounters } from '../../lib/native-analytics';
import { recentReleases } from '../../lib/posts';
import { isDemo } from '../../lib/session';
import { SearchField } from './search';

type Search = Pick<PageProps<'/videos'>, 'searchParams'>;

const FRAME = { section: '/videos', flush: true } as const;

export default function Page({ searchParams }: PageProps<'/videos'>) {
  return <><Suspense fallback={<ShellLoading {...FRAME} tabs={<></>} />}><Loaded searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ searchParams }: Pick<PageProps<'/videos'>, 'searchParams'>) {
  'use cache: private';
  cacheLife('page');
  return <Shell {...FRAME} tabs={<Statuses searchParams={searchParams} />} header={<Actions searchParams={searchParams} />}><Library searchParams={searchParams} /></Shell>;
}

const LIMIT = 120;
const STATS = ['views', 'likes', 'comments'] as const;
type Totals = Record<typeof STATS[number], number | null>;
/** By platform, because YouTube's numbers may not be added to another platform's. */
type ByPlatform = Map<string, Totals>;
/** The platform where a video has the most of something. */
const best = (video: ByPlatform | undefined, metric: typeof STATS[number]) =>
  [...video ?? []].flatMap(([name, { [metric]: amount }]) => amount == null ? [] : [{ name, amount }]).sort((a, b) => b.amount - a.amount)[0];
const STATUSES = { rendered: 'Rendered', drafted: 'Drafted', scheduled: 'Scheduled', published: 'Published' } as const;
const DAYS = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days' } as const;
type Query = { q?: string; status?: string; brand?: string; days?: string; sort?: string };

const one = (value: string | string[] | undefined) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1]));
  return params.size ? `/videos?${params}` : '/videos';
};

/** Once per request, for the header and the page. */
const load = cache(async (searchParams: Search['searchParams']) => {
  await studioPage();
  const raw = await searchParams;
  const [status, brandId, days] = [one(raw.status), one(raw.brand), one(raw.days)];
  const sort = one(raw.sort);
  const metric = STATS.find(key => key === sort);
  const query: Query = {
    q: one(raw.q)?.slice(0, 100),
    status: status && Object.hasOwn(STATUSES, status) ? status : undefined,
    brand: brandId && UUID.test(brandId) ? brandId : undefined,
    days: days && Object.hasOwn(DAYS, days) ? days : undefined,
    sort: sort === 'oldest' ? sort : metric,
  };
  const rank = metric && (!query.status || query.status === 'published');
  const [published, demo, { list, counts, brands }] = await Promise.all([recentReleases(), isDemo(), library({
    q: query.q, status: query.status as Video['status'] | undefined, brand: query.brand, days: Number(query.days) || undefined, oldest: sort === 'oldest',
  }, rank ? null : LIMIT)]);
  const count = [...counts.values()].reduce((a, b) => a + b, 0);
  const filtered = !!(query.q || query.status || query.brand || query.days);

  const ids = new Set(list.flatMap(v => v.status === 'published' ? v.post_ids : []));
  const linked = published.filter(p => ids.has(p.id));
  for (const p of linked) ids.delete(p.id);
  const counters = await videoCounters(linked, [...ids]);
  const totals = new Map<Video, ByPlatform>();
  for (const video of list) {
    if (video.status !== 'published') continue;
    const sums: ByPlatform = new Map();
    for (const id of new Set(video.post_ids)) {
      const counter = counters.get(id);
      if (!counter?.platform) continue;
      const { name } = platform(counter.platform), own = sums.get(name) ?? { views: null, likes: null, comments: null };
      for (const key of STATS) {
        const n = counter[key];
        if (n != null) own[key] = (own[key] ?? 0) + n;
      }
      sums.set(name, own);
    }
    totals.set(video, sums);
  }
  // Rank before the display limit. Stable sort keeps newest first for ties, including missing counts.
  if (rank) {
    list.sort((a, b) => (best(totals.get(b), metric)?.amount ?? -1) - (best(totals.get(a), metric)?.amount ?? -1));
    if (list.length > LIMIT) list.length = LIMIT;
  }
  return { query, metric, demo, list, counts, brands, count, filtered, totals, empty: !filtered && !count };
});

async function Statuses({ searchParams }: Search) {
  const { query, counts, count, empty } = await load(searchParams);
  if (empty) return null;
  return <Views label="Video status" value={query.status ?? 'all'} items={[
    { key: 'all', label: 'All', href: href(query, { status: undefined }), count },
    ...Object.entries(STATUSES).map(([key, label]) => ({ key, label, href: href(query, { status: key }), count: counts.get(key as Video['status']) ?? 0 })),
  ]} />;
}

async function Actions({ searchParams }: Search) {
  const { query, brands, empty } = await load(searchParams);
  if (empty) return null;
  return <>
    <SearchField key={query.q ?? ''} q={query.q}>
      {Object.entries(query).map(([key, value]) => key !== 'q' && value && <input key={key} type="hidden" name={key} value={value} />)}
    </SearchField>
    <div className="flex items-center gap-2 max-sm:peer-focus-within:hidden">
      <FilterMenu clear={href(query, { brand: undefined, days: undefined })} groups={[
        { label: 'Brand', value: query.brand ?? '', options: [
          { value: '', label: 'All brands', href: href(query, { brand: undefined }) },
          ...brands.map(b => ({ value: b.id, label: b.name, href: href(query, { brand: b.id }) })),
        ] },
        { label: 'Date', value: query.days ?? '', options: [
          { value: '', label: 'All dates', href: href(query, { days: undefined }) },
          ...Object.entries(DAYS).map(([days, label]) => ({ value: days, label, href: href(query, { days }) })),
        ] },
      ]} />
      {/* Only the icon where the header is short on space. */}
      <div className="max-lg:[&_button>span]:hidden">
        <LinkMenu label="Sort" icon={<ArrowUpDown />} value={query.sort ?? ''} options={[
          { value: '', label: 'Newest first', href: href(query, { sort: undefined }) },
          { value: 'oldest', label: 'Oldest first', href: href(query, { sort: 'oldest' }) },
          ...STATS.map(key => ({ value: key, label: `Most ${key}`, href: href(query, { sort: key }) })),
        ]} />
      </div>
    </div>
  </>;
}

async function Library({ searchParams }: Search) {
  const { query, metric = 'views', demo, list, counts, brands, count, filtered, totals, empty } = await load(searchParams);
  if (empty) return <Empty>No videos yet.</Empty>;

  /** The count of its best platform in view, all of them on hover and for screen readers. */
  function state(video: Video) {
    const sums = totals.get(video);
    if (!sums) return <VideoStatus video={video} />;
    const top = best(sums, metric);
    const all = [...sums].map(([name, own]) => `${name}, ${STATS.map(key => `${key}: ${own[key]?.toLocaleString('en-US') ?? 'Unavailable'}`).join(', ')}`).join('. ');
    return <span title={all}>
      <span aria-hidden>{top ? `${compact(top.amount)} ${top.amount === 1 ? metric.slice(0, -1) : metric} on ${top.name}` : 'Published'}</span>
      <span className="sr-only">Published{all && `. ${all}`}</span>
    </span>;
  }

  const shown = query.status ? counts.get(query.status as Video['status']) ?? 0 : count;
  const brand = brands.find(b => b.id === query.brand)?.name;
  const scope = [query.q && `match “${query.q}”`, brand && `in ${brand}`, query.days && `from the ${DAYS[Number(query.days) as keyof typeof DAYS].toLowerCase()}`]
    .filter(Boolean).join(' ');
  return <div className="flex flex-col gap-4 p-4 md:p-5">
    <Refresh />
    {filtered && <p className="text-muted-foreground">
      <span className="font-medium text-foreground">{shown} {shown === 1 ? 'video' : 'videos'}</span>{scope && ` ${scope}`}
      {' · '}<Link href={href({}, { sort: query.sort })} className="font-medium text-primary">Clear filters</Link>
    </p>}

    {!list.length ? <Empty>No videos match these filters.</Empty> : <>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 @xl/main:grid-cols-3 @4xl/main:grid-cols-4 @min-[75rem]/main:grid-cols-6">
        {list.map(v => (
          <HoverLink key={v.id} href={`/videos/${v.id}`} data-nav-row
            className="group flex min-w-0 flex-col gap-2 rounded-lg focus-ring">
            <div className="relative aspect-[9/16] overflow-hidden rounded-lg bg-muted transition-opacity group-hover:opacity-90">
              {v.thumbnail_url ? <img src={v.thumbnail_url} alt="" loading="lazy" className="size-full object-cover" />
                : v.preview_url ? <Still src={v.preview_url} />
                : <span className="flex size-full items-center justify-center p-4 text-center text-muted-foreground">
                    No preview
                  </span>}
              {v.thumbnail_url && !v.preview_url && (
                <span className="absolute bottom-2 left-2 rounded-sm bg-black/70 px-1.5 text-xs font-medium text-white">Video deleted</span>
              )}
              {v.duration_seconds != null && (
                <span className="absolute right-2 bottom-2 rounded-sm bg-black/70 px-1.5 text-xs text-white tabular-nums">{clock(v.duration_seconds)}</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 font-medium">{v.title ?? v.tip}</p>
              <p className="mt-0.5 truncate text-muted-foreground"><span className="sr-only">{v.niche}, </span>{state(v)} · {ago(v.created_at)}</p>
            </div>
          </HoverLink>
        ))}
      </div>
      {shown > list.length && <p className="text-center text-muted-foreground">Showing the first {list.length} of {shown}. Narrow the search to see the rest.</p>}
    </>}

    {!demo && <p className="text-xs text-muted-foreground">
      Glacier deletes videos 2 days after they’re posted, to save storage. Their thumbnail, script and details stay here, but you can’t play them.
    </p>}
  </div>;
}
