import { CalendarDays, ChartLine, ChevronRight, Clapperboard, Layers, LayoutGrid, MessageSquare, Settings, Wallet } from 'lucide-react';
import Link from 'next/link';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { SidebarTrigger } from './ui/sidebar';

/** `studio` links are for the operator's video library and costs. Customers don't get them; see isStudio() in lib/data.ts. */
export const NAV = {
  Workspace: [
    { href: '/', label: 'Overview', icon: LayoutGrid },
    { href: '/videos', label: 'Videos', icon: Clapperboard, studio: true },
  ],
  Social: [
    { href: '/publishing', label: 'Publishing', icon: CalendarDays },
    { href: '/brands', label: 'Brands', icon: Layers },
    { href: '/comments', label: 'Comments', icon: MessageSquare },
  ],
  Insights: [
    { href: '/analytics', label: 'Analytics', icon: ChartLine },
    { href: '/costs', label: 'Costs', icon: Wallet, studio: true },
  ],
} as const;
export const SECONDARY = [{ href: '/settings', label: 'Settings', icon: Settings }] as const;
export const SECTIONS = [...Object.values(NAV).flat(), ...SECONDARY];
export type Section = (typeof SECTIONS)[number]['href'];

/** The iceberg and its reflection, in a 32 by 32 box. */
export const Mark = () => <>
  <path className="mark-tip" d="M0 16A16 16 0 0 1 32 16H28L20 4L14.5 12L11 8L4 16Z" />
  <path d="M0 16A16 16 0 0 0 32 16H28L20 25L14.5 19L11 22L4 16Z" fillOpacity={0.5} />
</>;

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('flex items-center gap-2 text-base font-semibold', className)}>
      <svg width="20" height="20" viewBox="0 0 32 32" className="shrink-0 fill-primary" aria-hidden>
        <Mark />
      </svg>
      Glacier
    </span>
  );
}

/**
 * The bar at the top of every page. On phones `tabs` move to their own row below it, which scrolls sideways.
 * It lives here because shell.tsx only works on the server, and Overview draws its header in the browser.
 */
export function PageHeader({ title, back, count, tabs, children }: { title?: string; back?: { href: string; label: string } | { onClick: () => void; label: string }; count?: React.ReactNode; tabs?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="flex shrink-0 items-center border-b max-md:flex-wrap">
      {/* The header's height includes its 1px line. */}
      <div className={cn('flex h-[calc(var(--header-height)-1px)] min-w-0 items-center gap-1.5 pr-3 pl-2.5 max-md:flex-1', tabs && 'md:shrink-0')}>
        <SidebarTrigger />
        {back && <>{'href' in back ? <Link href={back.href} className="shrink-0 truncate rounded-sm font-medium text-muted-foreground hover:text-foreground focus-ring max-md:max-w-32">{back.label}</Link>
          : <Button variant="ghost" className="-mx-1.5 px-1.5" onClick={back.onClick}>{back.label}</Button>}
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden /></>}
        <h1 className="truncate text-sm font-medium">{title}</h1>
        {count !== undefined && <span className="ml-0.5 text-muted-foreground tabular-nums">{count}</span>}
      </div>
      {tabs && <div className="no-scrollbar min-w-0 overflow-x-auto max-md:order-last max-md:min-h-11 max-md:basis-full max-md:px-3 max-md:pt-1 max-md:pb-2 md:p-1">{tabs}</div>}
      {children && <div className="ml-auto flex shrink-0 items-center gap-2 pr-3">{children}</div>}
    </header>
  );
}
