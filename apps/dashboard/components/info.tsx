'use client';

import { Info as InfoIcon } from 'lucide-react';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from './ui/popover';

/** The small i beside a page's title. `docs` is the docs page that says more, `note` the last line before its link. */
export function Info({ title, note, docs, children }: { title: string; note: string; docs: string; children: React.ReactNode }) {
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={title} />}><InfoIcon /></PopoverTrigger>
    <PopoverContent align="start" className="w-80">
      <PopoverTitle>{title}</PopoverTitle>
      {children}
      <PopoverDescription>
        {note}{' '}
        <a href={`https://docs.glaciersocials.com${docs}`} target="_blank" rel="noreferrer" className="rounded-sm text-primary hover:underline focus-ring">Learn more</a>
      </PopoverDescription>
    </PopoverContent>
  </Popover>;
}

/** What happens and how often, a line each. */
export const Times = ({ rows }: { rows: string[][] }) => (
  <dl className="divide-y">
    {rows.map(([what, when]) => <div key={what} className="flex justify-between gap-4 py-1.5">
      <dt>{what}</dt>
      <dd className="shrink-0 text-muted-foreground">{when}</dd>
    </div>)}
  </dl>
);
