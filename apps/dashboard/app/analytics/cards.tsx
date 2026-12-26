'use client';

import { ArrowRight, Clock, FileText, Repeat2, Ruler, Tag, TrendingDown, Zap } from 'lucide-react';
import Link from 'next/link';
import { clockTime } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Insights } from './insights';

const ICONS = { down: TrendingDown, tag: Tag, repost: Repeat2, clock: Clock, draft: FileText, length: Ruler, hook: Zap };

export function Cards({ insights: { takeaways, times } }: { insights: Insights }) {
  return <div className="@container min-w-0"><div className={cn('grid gap-6', takeaways.length > 0 && '@4xl:grid-cols-[1fr_minmax(300px,34%)]')}>
    {takeaways.length > 0 && <section aria-labelledby="takeaways">
      <h2 id="takeaways" className="mb-3 text-[19px] font-semibold tracking-tight">Takeaways</h2>
      <ul className={cn('grid gap-3', takeaways.length > 1 && '@xl:grid-cols-2')}>
        {takeaways.map(({ icon, title, detail, link, href }) => {
          const Icon = ICONS[icon];
          const external = href.startsWith('https:');
          return <li key={title} className="flex break-inside-avoid flex-col rounded-xl border bg-card p-4">
            <p className="flex items-start gap-2 font-semibold"><Icon size={17} aria-hidden className="mt-0.5 shrink-0 text-primary" />{title}</p>
            <p className="mt-1 mb-3 text-[13px] text-muted-foreground">{detail}</p>
            <Link href={href} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}
              className="mt-auto flex w-fit items-center gap-1 text-[13px] font-medium text-primary hover:underline print:hidden">{link}<ArrowRight size={14} aria-hidden /></Link>
          </li>;
        })}
      </ul>
    </section>}
    <section id="best-times" aria-labelledby="best-times-title" className="min-w-0 scroll-mt-16">
      <h2 id="best-times-title" className="mb-3 text-[19px] font-semibold tracking-tight">Best times to post</h2>
      <div className="rounded-xl border bg-card">
        <ul className="max-h-72 divide-y overflow-y-auto px-4 print:max-h-none">
          {times.brands.map(b => <li key={b.id} className="py-3">
            <p className="flex items-center gap-2 font-medium"><span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} /><span className="truncate" title={b.name}>{b.name}</span></p>
            {b.times.length ? <ul className="mt-1.5 grid gap-1 text-[13px]">
              {b.times.map(t => <li key={t.time} className="flex items-baseline gap-2 tabular-nums">
                <span className="w-18 font-semibold">{clockTime(t.time)}</span>
                <span className="text-success">{Math.round(100 * (t.lift - 1))}% more views</span>
                <span className="ml-auto text-muted-foreground">{t.posts} of {b.posts} posts</span>
              </li>)}
            </ul> : <p className="mt-0.5 text-[13px] text-muted-foreground">
              {b.posts < times.needs ? `Needs ${times.needs} posts that are at least 3 days old. It has ${b.posts}.` : `No hour stands out yet, from ${b.posts} posts.`}
            </p>}
          </li>)}
        </ul>
        <p className="border-t px-4 py-3 text-[13px] text-muted-foreground">
          {times.zone}. Compared with each channel’s usual post over the last 6 months. Few posts mean a rough guess.
        </p>
      </div>
    </section>
  </div></div>;
}
