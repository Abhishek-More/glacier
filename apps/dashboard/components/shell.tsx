import { io } from 'next/cache';
import { Suspense } from 'react';
import { DEFAULT_ZONE } from '../lib/format';
import { settle } from '../lib/posts';
import { zone } from '../lib/zone';
import { Loading } from './loading';
import { SECTIONS, type Section } from './nav';
import { Separator } from './ui/separator';
import { SidebarTrigger } from './ui/sidebar';
import { ZoneProvider } from './zone';

type Props = { title?: string; section: Section; header?: React.ReactNode; children: React.ReactNode };

/** dashboard-01 site header plus page body. The sidebar lives in the root layout. Renders per request, so wrap it in Suspense with ShellLoading. */
export const Shell = ({ children, ...frame }: Props) => <Frame {...frame}><Live>{children}</Live></Frame>;

/** The same page before its data arrives. Static, so it shows the moment a link is pressed. */
export const ShellLoading = (frame: Pick<Props, 'title' | 'section'>) => <Frame {...frame}><Loading /></Frame>;

function Frame({ title, section, header, children }: Props) {
  const label = title ?? SECTIONS.find(item => item.href === section)?.label;
  return <>
    <header className="flex h-(--header-height) shrink-0 items-center gap-2 border-b">
      <div className="flex w-full items-center gap-1 px-4 lg:gap-2 lg:px-6">
        <SidebarTrigger className="-ml-1" />
        <Separator orientation="vertical" className="mx-2 h-4 data-vertical:self-auto" />
        <h1 className="text-base font-medium">{label}</h1>
        {header && <div className="ml-auto flex items-center gap-2">{header}</div>}
      </div>
    </header>
    <div className="@container/main flex flex-1 flex-col gap-4 p-4 md:gap-6 lg:p-6">{children}</div>
  </>;
}

/**
 * Goes beside a page that is preloaded with its data. Next only asks the server again for a page with something missing, so
 * this leaves a gap: the preloaded page shows at once, and what changed since replaces it a moment later. <Refresh> needs it too.
 */
export const Fresh = () => <Suspense><Gap /></Suspense>;

async function Gap() {
  await io();
  return null;
}

async function Live({ children }: { children: React.ReactNode }) {
  await io(); // Pages read the clock and live data on every request.
  // Without the database, System health still has to open.
  return <ZoneProvider value={await settle(zone()) ?? DEFAULT_ZONE}>{children}</ZoneProvider>;
}
