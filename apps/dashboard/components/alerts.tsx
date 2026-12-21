import { ChevronRight } from 'lucide-react';
import Link from 'next/link';
import type { Alert } from '../lib/insights';
import { cn } from '../lib/utils';
import { Empty } from './bits';

export function Alerts({ items }: { items: Alert[] }) {
  if (!items.length) return <Empty>Nothing needs attention.</Empty>;
  return (
    <ul aria-label="Notifications">
      {items.map((item, i) => (
        <li key={i} className="border-b last:border-b-0">
          <Link href={item.href} className="flex items-start gap-3 px-5 py-3.5 hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none">
            <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', item.tone === 'danger' ? 'bg-destructive' : 'bg-warning')} aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="sr-only">{item.tone === 'danger' ? 'Problem: ' : 'Warning: '}</span>
              <span className="block truncate font-[570]">{item.title}</span>
              <span className="line-clamp-2 text-muted-foreground">{item.detail}</span>
              <span className="mt-0.5 flex items-center gap-0.5 text-xs font-medium text-primary">
                {item.action}<ChevronRight size={13} aria-hidden />
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
