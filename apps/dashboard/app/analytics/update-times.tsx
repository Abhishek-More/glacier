'use client';

import { Info } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';

/** From apps/distributor/video-counters.mjs. Also in apps/docs/use/analytics.mdx. */
const VIDEOS = [
  ['First day', 'Every 10 minutes'],
  ['Days 2 and 3', 'Every 30 minutes'],
  ['Up to a week', 'Every 2 hours'],
  ['Up to 90 days', 'Once a day'],
  ['Older', 'Once a week'],
];

const OTHERS = [
  ['Followers', 'Every hour'],
  ['Facebook and Instagram daily numbers', 'Every hour'],
  ['YouTube daily numbers', 'Once a day'],
  ['Audience', 'Once a day'],
];

const Times = ({ rows }: { rows: string[][] }) => (
  <dl className="divide-y">
    {rows.map(([what, when]) => <div key={what} className="flex justify-between gap-4 py-1.5">
      <dt>{what}</dt>
      <dd className="shrink-0 text-muted-foreground">{when}</dd>
    </div>)}
  </dl>
);

export function UpdateTimes() {
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label="How often numbers update" />}><Info /></PopoverTrigger>
    <PopoverContent align="start" className="w-80">
      <PopoverTitle>How often numbers update</PopoverTitle>
      <PopoverDescription>Views, likes and comments depend on the video&apos;s age:</PopoverDescription>
      <Times rows={VIDEOS} />
      <PopoverDescription>Everything else:</PopoverDescription>
      <Times rows={OTHERS} />
      <PopoverDescription>
        Platforms can take longer to report.{' '}
        <a href="https://docs.glaciersocials.com/use/analytics#why-some-numbers-arrive-late" target="_blank" rel="noreferrer" className="rounded-sm text-primary hover:underline focus-ring">Learn more</a>
      </PopoverDescription>
    </PopoverContent>
  </Popover>;
}
