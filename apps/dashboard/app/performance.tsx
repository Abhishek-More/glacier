import { ArrowRight } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { demoPosts } from '../lib/demo';
import { compact, platform } from '../lib/format';
import { facebook, facebookHistory, unreportedPosts, videoCounters, youtube, youtubeHistory } from '../lib/native-analytics';
import { channelAnalytics, freshPosts, settle, total, type Channel, type Post } from '../lib/postiz';
import { isDemo } from '../lib/session';
import { percentChange } from './analytics/model';
import { periods, reportedPeriods } from './analytics/report';

// The live Postiz window stops 30 days back. Share one historical read per UTC day across brands.
async function cachedPreviousPosts(start: string, end: string) {
  'use cache: remote';
  cacheLife('days');
  return publishedBefore(await freshPosts(new Date(start), new Date(end)), end);
}

const publishedBefore = (history: Post[], end: string) =>
  history.filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) < Date.parse(end)).map(p => p.integration.id);

async function previousPosts(start: string, end: string) {
  return await isDemo() ? publishedBefore(await demoPosts(new Date(start), new Date(end)), end) : cachedPreviousPosts(start, end);
}

export async function Performance({ day, now, accounts, posts, matches }: {
  day: string; now: number; accounts?: Channel[]; posts?: Post[]; matches: (id: string) => boolean;
}) {
  const midnight = Date.parse(day);
  const since = midnight - 29 * 86_400_000;
  const dates = Array.from({ length: 60 }, (_, i) => new Date(since + (i - 30) * 86_400_000).toISOString().slice(0, 10));
  const live = accounts?.filter(c => !c.disabled) ?? [];
  const published = posts?.filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) >= since && Date.parse(p.publishDate) <= now);
  const ids = new Set(live.filter(youtube).map(c => c.id));
  const recent = published?.filter(p => ids.has(p.integration.id)) ?? [];
  const [native, pages, counters, metrics, prior] = await Promise.all([
    youtubeHistory(live), facebookHistory(live), videoCounters(recent),
    Promise.all(live.map(c => youtube(c) || facebook(c) ? null : settle(channelAnalytics(c.id, platform(c.identifier).key === 'instagram' ? 30 : 60)))),
    published ? settle(previousPosts(dates[0], dates[30])) : null,
  ]);
  const channels = live.map((c, i) => youtube(c) || facebook(c)
    ? reportedPeriods(native.get(c.id) ?? pages.get(c.id) ?? [], dates)
    : periods(metrics[i], dates, platform(c.identifier).key === 'instagram'));
  const pending = unreportedPosts(recent, native, counters);
  const views = total([...channels.map(c => c.current.views), ...pending.map(p => counters.get(p.id)?.views ?? null)]);
  const comparable = !pending.length && channels.every(c => c.current.views != null && c.prior.views != null);
  const previous = comparable ? total(channels.map(c => c.prior.views)) : null;
  const daily = dates.slice(30).map((_, i) => total(channels.map(c => c.daily[i + 30].views)));
  const peak = Math.max(1, ...daily.map(v => v ?? 0));
  const range = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  // Break at missing dates rather than plotting unreported views as zero.
  let stroke = '', fill = '';
  daily.forEach((v, i) => {
    if (v == null) return;
    const x = i * 12, y = 60 - (v / peak) * 56;
    const start = daily[i - 1] == null;
    stroke += `${start ? 'M' : 'L'}${x} ${y}`;
    fill += `${start ? `M${x} 64` : ''}L${x} ${y}${daily[i + 1] == null ? `L${x} 64Z` : ''}`;
  });
  return <section className="rounded-2xl border bg-sidebar px-5 pb-4">
    <div className="flex h-14 items-center justify-between gap-2">
      <h3 className="text-[19px] font-semibold tracking-tight">Last 30 days</h3>
      <Link href="/analytics" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">Analytics <ArrowRight size={16} /></Link>
    </div>
    <dl className="my-2 grid grid-cols-2 divide-x">
      <Metric label="Views" amount={views} previous={previous} />
      <Metric label="Posts published" amount={published?.length ?? null} previous={prior?.filter(matches).length ?? null} />
    </dl>
    {stroke.includes('L') ? <figure>
      <svg role="img" aria-label={`Daily views: ${daily.map(v => v ?? 'unreported').join(', ')}`} viewBox="0 0 348 64" preserveAspectRatio="none" className="h-16 w-full text-primary">
        <path d={fill} fill="currentColor" fillOpacity="0.075" />
        <path d={stroke} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="mt-1.5 flex justify-between text-[13px] text-muted-foreground">
        Daily views <span>{range.format(Date.parse(dates[30]))} to {range.format(Date.parse(day))}</span>
      </figcaption>
    </figure> : <p className="mt-4 text-muted-foreground">Not enough daily data to chart views.</p>}
  </section>;
}

function Metric({ label, amount, previous }: { label: string; amount: number | null; previous: number | null }) {
  const change = percentChange(amount, previous);
  return <div className="last:pl-4">
    <dt className="text-[13px] text-muted-foreground">{label}</dt>
    <dd className="text-xl font-semibold tracking-tight">{compact(amount)}</dd>
    {change != null && <dd className={change < 0 ? 'text-destructive' : 'text-success'} title="Compared with the previous 30 days">
      {change > 0 && '+'}{change.toFixed(1)}%<span className="sr-only"> vs. previous 30 days</span>
    </dd>}
  </div>;
}
