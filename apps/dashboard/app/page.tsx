import { ArrowRight, ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Fragment, Suspense } from 'react';
import { Alerts } from '../components/alerts';
import { ActiveRun, Empty, Unavailable } from '../components/bits';
import { Avatar, BrandFilter, Refresh } from '../components/client';
import { Shell } from '../components/shell';
import { channelLinks } from '../lib/channel-mapping';
import { overview, postVideos } from '../lib/data';
import { ago, platform, today } from '../lib/format';
import { alerts } from '../lib/insights';
import { channels, excerpt, posts, POST_STATE, settle, type Post } from '../lib/postiz';
import { cn } from '../lib/utils';
import { Performance } from './performance';

const timeZone = 'America/New_York';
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
  const connected = accounts && { data: accounts.data.filter(c => matches(c.id)) };
  const scheduled = feed && { data: feed.data.filter(p => matches(p.integration.id)) };
  const rows = scheduled?.data.filter(p => eastern.format(new Date(p.publishDate)) === day)
    .sort((a, b) => Date.parse(a.publishDate) - Date.parse(b.publishDate));
  const issues = alerts({ db, connected, scheduled });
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
        <Link className={action} href={`/publishing?month=${day.slice(0, 7)}`}>Publishing <ArrowRight size={16} /></Link>
      </nav>
    </div>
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
          <span className="text-[13px] text-muted-foreground">Eastern time</span>
        </div>
        <Suspense fallback={<Empty>Loading posts…</Empty>}>
          {rows ? <Schedule rows={rows} now={day === current ? now : null} /> : <Unavailable />}
        </Suspense>
      </section>
      <aside className="contents @min-[900px]/main:flex min-w-0 flex-col gap-5">
        <Suspense fallback={<Empty>Checking alerts…</Empty>}><Alerts items={issues} /></Suspense>
        <section>
          <div className="flex h-14 items-center justify-between">
            <h3 className="text-[19px] font-semibold tracking-tight">Active pipelines</h3>
            <Link className={action} href="/pipelines">All runs <ArrowRight size={16} /></Link>
          </div>
          {db.active.length ? db.active.map(v => <ActiveRun key={v.id} video={v} />)
            : <p className="border-t py-4 text-muted-foreground">No active runs. {db.lastSeen && `Last heartbeat ${ago(db.lastSeen)}.`}</p>}
        </section>
        <Suspense fallback={<Empty>Loading performance…</Empty>}>
          <Performance day={utc} now={now} accounts={connected?.data} posts={scheduled?.data} matches={matches} />
        </Suspense>
      </aside>
    </div>
  </Shell>;
}

function summary(rows: Post[]) {
  if (!rows.length) return 'No posts planned for this day.';
  const groups = Map.groupBy(rows, p => p.state);
  const counts = (['PUBLISHED', 'ERROR', 'QUEUE', 'DRAFT'] as const).flatMap(state => {
    const count = groups.get(state)?.length;
    if (!count) return [];
    return `${count} ${POST_STATE[state][0].toLowerCase()}${state === 'DRAFT' && count !== 1 ? 's' : ''}`;
  });
  return new Intl.ListFormat('en-US').format(counts) + '.';
}

async function Schedule({ rows, now }: { rows: Post[]; now: number | null }) {
  if (!rows.length) return <Empty>Nothing on the schedule. <Link className={action} href="/publishing/new">Compose a post</Link></Empty>;
  const videos = await settle(postVideos(rows.map(p => p.id)));
  const next = now == null ? -1 : rows.findIndex(p => Date.parse(p.publishDate) > now);
  const marker = now != null && <li className="flex h-6 items-center text-xs font-semibold text-primary">
    <span className="w-18 @lg:w-22"><span className="sr-only">Now: </span>{clock.format(now)}</span>
    <span className="size-2 rounded-full bg-primary" /><span className="h-px flex-1 bg-primary" />
  </li>;
  return <ul className="@container">
    {rows.map((p, index) => {
      const video = videos?.get(p.id);
      const [status, tone] = POST_STATE[p.state];
      const color = { danger: 'text-destructive', accent: 'text-primary', success: 'text-success', neutral: 'text-muted-foreground' }[tone];
      return <Fragment key={p.id}>
        {index === next && marker}
        <li className={index === next ? undefined : 'border-t'}>
          <Link href={`/publishing?post=${encodeURIComponent(p.id)}`} className="group flex min-h-20 items-center py-3 hover:bg-sidebar">
            <time dateTime={p.publishDate} className="w-18 shrink-0 text-xs font-medium text-muted-foreground @lg:w-22 @lg:text-sm">{clock.format(new Date(p.publishDate))}</time>
            <span className="mr-4 hidden h-13 w-18.5 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted @lg:flex">
              {video?.preview_url ? <video aria-hidden src={`${video.preview_url}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
                : <Avatar src={p.integration.picture} name={p.integration.name} />}
            </span>
            <span className="grid min-w-0 flex-1 gap-y-1 pr-2 @lg:grid-cols-[minmax(0,1fr)_105px] @lg:gap-x-4">
              <span className="line-clamp-2 font-[570] tracking-tight wrap-anywhere group-hover:text-primary @lg:text-[16px]">{video?.title || excerpt(p.content) || 'Untitled post'}</span>
              <span className="truncate text-[13px] text-muted-foreground @lg:col-start-1 @lg:text-sm">{p.integration.name} · {platform(p.integration.providerIdentifier).name}</span>
              <span className={cn('flex items-center gap-1.5 text-[13px] font-medium @lg:col-start-2 @lg:row-span-2 @lg:row-start-1', color)}>
                <span className="size-1.5 rounded-full bg-current" />{status}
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
