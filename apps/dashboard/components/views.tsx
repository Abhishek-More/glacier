import Link from 'next/link';
import { cn } from '../lib/utils';

/** Links between the views of one page, as gray pills. The same look as Tabs, for views that live in the URL. */
export function Views({ label, value, items }: {
  label: string;
  value: string;
  items: { key: string; label: string; href: string; count?: number }[];
}) {
  return <nav aria-label={label} className="flex w-fit items-center gap-0.5">
    {items.map(item => {
      const active = item.key === value;
      return <Link key={item.key} href={item.href} scroll={false} aria-current={active ? 'page' : undefined}
        className={cn('flex h-(--control) shrink-0 items-center max-md:h-10 gap-1.5 rounded-md px-2.5 font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
        {item.label}
        {item.count !== undefined && <span className="text-xs font-normal text-muted-foreground tabular-nums">{item.count}</span>}
      </Link>;
    })}
  </nav>;
}
