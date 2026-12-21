import { Activity, CalendarDays, ChartLine, Clapperboard, Ellipsis, LayoutGrid, MessageSquare, Package, RadioTower, Server, SquarePen, Wallet, Workflow } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { cn } from '../lib/utils';
import { Button } from './ui/button';

const NAV = [
  { href: '/', label: 'Overview', icon: LayoutGrid },
  { href: '/pipelines', label: 'Pipelines', icon: Activity },
  { href: '/videos', label: 'Videos', icon: Clapperboard },
  { href: '/publishing', label: 'Publishing', icon: CalendarDays },
  { href: '/channels', label: 'Channels', icon: RadioTower },
  { href: '/automation', label: 'Automation', icon: Workflow },
  { href: '/comments', label: 'Comments', icon: MessageSquare },
  { href: '/products', label: 'Products', icon: Package },
  { href: '/analytics', label: 'Analytics', icon: ChartLine },
  { href: '/costs', label: 'Costs', icon: Wallet },
  { href: '/system', label: 'System health', icon: Server },
] as const;
export const MORE = NAV.slice(4);
const TABS = [...NAV.slice(0, 4), { href: '/more', label: 'More', icon: Ellipsis }] as const;
type Section = (typeof TABS)[number]['href'] | (typeof MORE)[number]['href'];

export function Logo() {
  return (
    <span className="flex items-center gap-[9px]">
      <svg width="29" height="25" viewBox="0 0 35 30" className="fill-primary" aria-hidden>
        <path d="M0 27L14 2H21L7 27Z M10 27L22.5 5L26 11L17 27Z M20 27L27.5 14L35 27Z" />
      </svg>
      <span className="text-[23px] leading-8 font-[660] tracking-[-0.05em]">Glacier</span>
    </span>
  );
}

/** Static frame; everything inside children renders per request. */
export function Shell({ title, section, header, children }: {
  title?: string; section: Section; header?: React.ReactNode; children: React.ReactNode;
}) {
  const inMore = section === '/more' || MORE.some(item => item.href === section);
  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-[220px] shrink-0 flex-col overflow-y-auto border-r bg-sidebar px-3.5 lg:flex">
        <Link href="/" className="flex h-[72px] items-center px-[11px]"><Logo /></Link>
        <Button size="lg" className="mt-1 w-full" nativeButton={false} render={<Link href="/publishing/new" />}><SquarePen strokeWidth={1.9} aria-hidden />Compose</Button>
        <nav aria-label="Main" className="mt-3 flex flex-col gap-0.5">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={href === section ? 'page' : undefined}
              className={cn('flex h-9 items-center gap-2.5 rounded-lg px-3 font-medium text-sidebar-foreground hover:bg-sidebar-foreground/5',
                href === section && 'bg-sidebar-accent font-semibold text-sidebar-accent-foreground hover:bg-sidebar-accent')}>
              <Icon size={17} strokeWidth={1.8} aria-hidden />
              {label}
            </Link>
          ))}
        </nav>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b px-5 lg:px-10">
          {header ?? <>
            <Link href="/" className="lg:hidden"><Logo /></Link>
            <span className="hidden font-[570] tracking-[-0.01em] lg:block">All brands</span>
            <Button size="lg" className="lg:hidden" nativeButton={false} render={<Link href="/publishing/new" />}><SquarePen strokeWidth={1.9} aria-hidden />Compose</Button>
          </>}
        </header>
        <main className="flex flex-col gap-5 px-5 pt-6 pb-28 lg:px-10 lg:pt-7 lg:pb-10">
          {title && <h1 className="font-heading text-2xl font-semibold tracking-tight lg:text-3xl">{title}</h1>}
          <Suspense fallback={<p className="py-16 text-center text-muted-foreground">Loading…</p>}>
            <Live>{children}</Live>
          </Suspense>
        </main>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {TABS.map(({ href, label, icon: Icon }) => {
          const current = href === section || (href === '/more' && inMore);
          return (
            <Link key={href} href={href} aria-current={current ? 'page' : undefined}
              className={cn('flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground', current && 'text-primary')}>
              <Icon size={20} strokeWidth={1.8} aria-hidden />
              {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

async function Live({ children }: { children: React.ReactNode }) {
  await io(); // Pages read the clock and live data on every request.
  return children;
}
