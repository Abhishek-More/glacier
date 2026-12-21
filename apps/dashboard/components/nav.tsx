import { Activity, CalendarDays, ChartLine, Clapperboard, LayoutGrid, MessageSquare, RadioTower, Server, Wallet, Workflow } from 'lucide-react';

export const NAV = {
  Workspace: [
    { href: '/', label: 'Overview', icon: LayoutGrid },
    { href: '/pipelines', label: 'Pipelines', icon: Activity },
    { href: '/videos', label: 'Videos', icon: Clapperboard },
  ],
  Social: [
    { href: '/publishing', label: 'Publishing', icon: CalendarDays },
    { href: '/channels', label: 'Channels', icon: RadioTower },
    { href: '/automation', label: 'Automation', icon: Workflow },
    { href: '/comments', label: 'Comments', icon: MessageSquare },
  ],
  Insights: [
    { href: '/analytics', label: 'Analytics', icon: ChartLine },
    { href: '/costs', label: 'Costs', icon: Wallet },
  ],
} as const;
export const SECONDARY = [{ href: '/system', label: 'System health', icon: Server }] as const;
export const SECTIONS = [...Object.values(NAV).flat(), ...SECONDARY];
export type Section = (typeof SECTIONS)[number]['href'];

export function Logo() {
  return (
    <span className="flex items-center gap-2">
      <svg width="22" height="19" viewBox="0 0 35 30" className="shrink-0 fill-primary" aria-hidden>
        <path d="M0 27L14 2H21L7 27Z M10 27L22.5 5L26 11L17 27Z M20 27L27.5 14L35 27Z" />
      </svg>
      <span className="text-base font-semibold tracking-tight">Glacier</span>
    </span>
  );
}
