import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Fragment, Suspense } from 'react';
import { ActiveRun, Empty, Unavailable, type Tone } from '../components/bits';
import { Avatar, BrandFilter, Refresh } from '../components/client';
import { PlatformIcon } from '../components/platform-icon';
import { Shell } from '../components/shell';
import { channelLinks } from '../lib/channel-mapping';
import { overview, postVideos, type PostVideo } from '../lib/data';
import { ago, platform, today, ZONE as timeZone } from '../lib/format';
import { channels, excerpt, posts, settle, type Post } from '../lib/postiz';
import { cn } from '../lib/utils';
import { Attention, failed } from './attention';
import { Performance } from './performance';

const eastern = new Intl.DateTimeFormat('en-CA', { timeZone });
const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
const label = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' });
const shift = (day: string, offset: number) => new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10);
const action = 'inline-flex items-center gap-1.5 font-medium text-primary hover:underline';

export default function Page({ searchParams }: PageProps<'/'>) {
  return <Suspense fallback={<Shell section="/">Loading…</Shell>}><Overview searchParams={searchParams} /></Suspense>;
}

async function Overview({ searchParams }: Pick<PageProps<'/'>, 'searchParams'>) {
  await io();
  const query = await searchParams;
  const utc = today();
  const [db, accounts, feed] = await Promise.all([
    overview(typeof query.brand === 'string' ? query.brand : undefined), settle(channels()), settle(posts(utc)),
  ]);
  const now = Date.now();
  const current = eastern.format(now);
  // Only offer complete Eastern days in the cached UTC window, including on DST changes.
  const first = shift(utc, -30), last = shift(utc, 29);
  const available = (day: string) => day >= first && day <= last;
  const day = typeof query.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.day) && available(query.day)
    && Number.isFinite(Date.parse(query.day)) && shift(query.day, 0) === query.day ? query.day : current;
  const monday = shift(day, -(new Date(day).getUTCDay() + 6) % 7);
  const links = channelLinks(accounts?.data ?? [], db.brands);
  const matches = (id: string) => !db.brand || links.get(id)?.brandId === db.brand.id;
  const connected = db.brand ? accounts?.data.filter(c => matches(c.id)) : accounts?.data;
  const scheduled = db.brand ? feed?.data.filter(p => matches(p.integration.id)) : feed?.data;
  const dayPosts = scheduled?.filter(p => eastern.format(new Date(p.publishDate)) === day)
    .sort((a, b) => Date.parse(a.publishDate) - Date.parse(b.publishDate));
  const videos = dayPosts?.length ? await settle(postVideos(dayPosts.map(p => p.id))) : null;
  const broken = new Set(connected?.filter(c => c.disabled || c.reconnectSuggested).map(c => c.id));
  const rows = dayPosts && groupPosts(dayPosts, videos, broken);
  const href = (date: string) => ({ pathname: '/', query: { ...(date !== current && { day: date }), ...(db.brand && { brand: db.brand.id }) } });
  const header = <>
    {feed && <span className="mr-3 hidden items-center gap-1.5 text-[13px] text-muted-foreground sm:flex">
      <RefreshCw size={14} aria-hidden />Updated {ago(feed.at)}
    </span>}
    <BrandFilter brands={db.brands.map(({ id, name }) => ({ id, name }))} selected={db.brand?.id ?? ''} />
  </>;
  const arrow = (offset: number) => {
    const date = shift(day, offset);
    const text = offset < 0 ? 'Previous day' : 'Next day';
    const Icon = offset < 0 ? ChevronLeft : ChevronRight;
    const style = 'grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted';
    if (!available(date)) return <button disabled aria-label={text} className={cn(style, 'opacity-40')}><Icon size={16} /></button>;
    return <Link href={href(date)} aria-label={text} className={style}><Icon size={16} /></Link>;
  };

  return <Shell section="/" header={header}>
    <Refresh active={db.active.length > 0} />
    <div className="flex flex-wrap items-center justify-between gap-4 xl:px-4 xl:pt-2">
      <div aria-live="polite">
        <h2 className="text-[26px] leading-tight font-[620] tracking-[-0.045em] sm:text-[32px]">{label.format(Date.parse(day))}</h2>
        <p className="mt-1 text-[15px] text-muted-foreground">{rows ? summary(rows) : 'Postiz is unavailable.'}</p>
      </div>
      <nav aria-label="Schedule date" className="flex items-center gap-5">
        <div className="flex items-center rounded-lg border">{arrow(-1)}<Link className="px-1 py-2 font-medium hover:text-primary" href={href(current)}>Today</Link>{arrow(1)}</div>
        <Link className={action} href={`/publishing?day=${day}`}>Publishing <ArrowRight size={16} /></Link>
      </nav>
    </div>
    <Suspense>
      <Attention posts={scheduled ?? []} channels={connected ?? []} brand={db.brand?.id} now={now} />
    </Suspense>
    <div className="grid items-start gap-7 @min-[900px]/main:grid-cols-[minmax(0,1fr)_34%] xl:gap-11 xl:px-4">
      <section className="min-w-0">
        <nav aria-label="Week" className="grid grid-cols-7 gap-1 rounded-2xl bg-sidebar p-1.5">
          {Array.from({ length: 7 }, (_, i) => {
            const date = shift(monday, i);
            const text = <><span className="text-xs font-medium sm:text-[13px]">{weekday.format(Date.parse(date))}</span>
              <span className="text-lg font-semibold sm:text-[22px]">{Number(date.slice(-2))}</span></>;
            const style = 'flex h-15 flex-col items-center justify-center gap-0.5 rounded-xl sm:h-18.5';
            if (!available(date)) return <span key={date} className={cn(style, 'opacity-40')}>{text}</span>;
            return <Link key={date} href={href(date)} aria-label={label.format(Date.parse(date))} aria-current={date === day ? 'date' : undefined}
              className={cn(style, date === day ? 'bg-primary text-primary-foreground' : 'hover:bg-muted [&>span:first-child]:text-muted-foreground')}>{text}</Link>;
          })}
        </nav>
        <div className="flex h-17 items-center justify-between gap-2 pt-2">
          <h3 className="text-[19px] font-semibold tracking-tight">Publishing schedule</h3>
          <span className="text-[13px] text-muted-foreground">New York time</span>
        </div>
        {rows ? <Schedule rows={rows} day={day} now={day === current ? now : null} /> : <Unavailable />}
      </section>
      <aside className="flex min-w-0 flex-col gap-5">
        <section>
          <div className="flex h-14 items-center justify-between">
            <h3 className="text-[19px] font-semibold tracking-tight">Videos in progress</h3>
            <Link className={action} href="/videos">All videos <ArrowRight size={16} /></Link>
          </div>
          {db.active.length ? db.active.map(v => <ActiveRun key={v.id} video={v} />)
            : <p className="border-t py-4 text-muted-foreground">Nothing in progress. {db.lastSeen && `Last heartbeat ${ago(db.lastSeen)}.`}</p>}
        </section>
        <Suspense fallback={<Empty>Loading performance…</Empty>}>
          <Performance day={utc} now={now} accounts={connected} posts={scheduled} matches={matches} />
        </Suspense>
      </aside>
    </div>
  </Shell>;
}

type Row = {
  id: string; date: string; title: string; preview: string | null; posts: Post[]; broken: Set<string>;
  /** The post to open: the one with a problem, or the only one. */
  open?: Post; status: string; tone: Tone; phrase: string;
};

/** One row per video and time. Posts Glacier can't link to a video keep Postiz's own grouping. */
function groupPosts(posts: Post[], videos: Map<string, PostVideo> | null, channels: Set<string>): Row[] {
  const groups = Map.groupBy(posts, p => `${videos?.get(p.id)?.id ?? p.group ?? p.id} ${p.publishDate}`);
  return [...groups].map(([id, group]) => {
    const [first] = group;
    const video = videos?.get(first.id);
    const failures = group.filter(failed);
    const broken = new Set(group.filter(p => p.state === 'QUEUE' && channels.has(p.integration.id)).map(p => p.id));
    const row = {
      id, date: first.publishDate, title: video?.title || excerpt(first.content) || 'Untitled post', preview: video?.preview_url ?? null,
      posts: group, broken, open: failures[0] ?? group.find(p => broken.has(p.id)) ?? (group.length === 1 ? first : undefined),
    };
    if (failures.length === group.length) return { ...row, status: 'Failed', tone: 'danger', phrase: 'failed' };
    if (failures.length) return { ...row, status: `${failures.length} failed`, tone: 'danger', phrase: 'partly failed' };
    if (broken.size) return { ...row, status: 'Reconnect', tone: 'warning', phrase: 'waiting for a channel' };
    if (group.some(p => p.state === 'QUEUE')) return { ...row, status: 'Scheduled', tone: 'accent', phrase: 'scheduled' };
    if (group.some(p => p.state === 'DRAFT')) return { ...row, status: 'Draft', tone: 'neutral', phrase: 'in drafts' };
    return { ...row, status: 'Published', tone: 'success', phrase: 'published' };
  });
}

function summary(rows: Row[]) {
  if (!rows.length) return 'No posts planned for this day.';
  const groups = [...Map.groupBy(rows, r => r.phrase)];
  const videos = `${rows.length} ${rows.length === 1 ? 'video' : 'videos'}`;
  if (groups.length === 1) return `${videos} ${groups[0][0]}.`;
  return `${videos}: ${new Intl.ListFormat('en-US').format(groups.map(([phrase, group]) => `${group.length} ${phrase}`))}.`;
}

function Schedule({ rows, day, now }: { rows: Row[]; day: string; now: number | null }) {
  if (!rows.length) return <Empty>Nothing on the schedule. <Link className={action} href="/publishing/new">Compose a post</Link></Empty>;
  const next = now == null ? -1 : rows.findIndex(r => Date.parse(r.date) > now);
  const marker = now != null && <li className="flex h-6 items-center text-xs font-semibold text-primary">
    <span className="w-18 @lg:w-22"><span className="sr-only">Now: </span>{clock.format(now)}</span>
    <span className="size-2 rounded-full bg-primary" /><span className="h-px flex-1 bg-primary" />
  </li>;
  return <ul className="@container">
    {rows.map((row, index) => {
      const color = { danger: 'text-destructive', warning: 'text-warning', accent: 'text-primary', success: 'text-success', neutral: 'text-muted-foreground' }[row.tone];
      const { name, picture } = row.posts[0].integration;
      return <Fragment key={row.id}>
        {index === next && marker}
        <li className={index === next ? undefined : 'border-t'}>
          <Link href={row.open ? `/publishing?post=${encodeURIComponent(row.open.id)}` : `/publishing?day=${day}`}
            className="group flex min-h-20 items-center py-3 hover:bg-sidebar">
            <time dateTime={row.date} className="hidden w-22 shrink-0 font-medium text-muted-foreground @lg:block">{clock.format(new Date(row.date))}</time>
            <span className="mr-3 flex h-12 w-16.5 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted @lg:mr-4 @lg:h-13 @lg:w-18.5">
              {row.preview ? <video aria-hidden src={`${row.preview}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
                : <Avatar src={picture} name={name} />}
            </span>
            <span className="grid min-w-0 flex-1 gap-y-1 pr-2 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:gap-x-4">
              <span className="line-clamp-2 font-[570] tracking-tight wrap-anywhere group-hover:text-primary @lg:text-[16px]">{row.title}</span>
              <span className="truncate text-[13px] text-muted-foreground @lg:col-start-1 @lg:text-sm"><span className="@lg:hidden">{clock.format(new Date(row.date))} · </span>{name}</span>
              <span className="flex items-center gap-2.5 @lg:col-start-2 @lg:row-span-2 @lg:row-start-1">
                {row.posts.map(p => {
                  const mark = failed(p) ? 'failed' : row.broken.has(p.id) ? 'needs reconnecting' : '';
                  return <span key={p.id} className="relative">
                    <PlatformIcon identifier={p.integration.providerIdentifier} size={20} />
                    <span className="sr-only">{platform(p.integration.providerIdentifier).name} {mark}</span>
                    {mark && <span aria-hidden className={cn('absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background', failed(p) ? 'bg-destructive' : 'bg-warning')} />}
                  </span>;
                })}
                <span className={cn('flex items-center gap-1.5 text-[13px] font-medium @lg:w-23', color)}>
                  <span className="size-1.5 rounded-full bg-current" />{row.status}
                </span>
              </span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
          </Link>
        </li>
      </Fragment>;
    })}
    {next === -1 && marker}
  </ul>;
}
