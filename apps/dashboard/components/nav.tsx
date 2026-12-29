import { CalendarDays, ChartLine, Clapperboard, LayoutGrid, MessageSquare, RadioTower, Settings, Wallet } from 'lucide-react';

/** `studio` links are for the operator's video library and costs. Customers don't get them; see isStudio() in lib/data.ts. */
export const NAV = {
  Workspace: [
    { href: '/', label: 'Overview', icon: LayoutGrid },
    { href: '/videos', label: 'Videos', icon: Clapperboard, studio: true },
  ],
  Social: [
    { href: '/publishing', label: 'Publishing', icon: CalendarDays },
    { href: '/channels', label: 'Channels', icon: RadioTower },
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

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <svg width="20" height="20" viewBox="0 0 32 32" className="shrink-0 fill-primary" aria-hidden>
        <Mark />
      </svg>
      <span className="text-base font-semibold tracking-tight">Glacier</span>
    </span>
  );
}
