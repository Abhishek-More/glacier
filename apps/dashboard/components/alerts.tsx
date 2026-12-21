import { ArrowRight, CircleAlert, CircleCheck } from 'lucide-react';
import Link from 'next/link';
import type { Alert } from '../lib/insights';
import { cn } from '../lib/utils';

export async function Alerts({ items }: { items: Promise<Alert[]> }) {
  const [first, ...rest] = await items;
  if (!first) return <p className="flex items-center gap-2 rounded-2xl border border-success/15 bg-success/5 p-5 font-medium text-success">
    <CircleCheck size={19} aria-hidden /> Nothing needs attention
  </p>;
  return <section aria-label="Notifications" className="order-first space-y-3">
    <Notice item={first} />
    {rest.length > 0 && <details>
      <summary className="cursor-pointer text-sm font-medium text-muted-foreground hover:text-foreground">
        {rest.length} more {rest.length === 1 ? 'notification' : 'notifications'}
      </summary>
      {rest.map((item, i) => <Notice key={i} item={item} />)}
    </details>}
  </section>;
}

function Notice({ item }: { item: Alert }) {
  return <Link href={item.href} className={cn('group flex flex-col gap-2 rounded-2xl border p-5 not-first:mt-3',
    item.tone === 'danger' ? 'border-destructive/15 bg-[#FFF7F6] text-destructive' : 'border-warning/20 bg-warning/5 text-warning')}>
    <h3 className="flex items-start gap-2 text-[17px] font-semibold tracking-tight wrap-anywhere">
      <CircleAlert className="mt-px shrink-0" size={19} aria-hidden />{item.title}
    </h3>
    <p className="text-[15px] leading-snug wrap-anywhere text-foreground/80">{item.detail}</p>
    <span className="inline-flex items-center gap-1.5 font-medium group-hover:underline">{item.action}<ArrowRight size={16} /></span>
  </Link>;
}
