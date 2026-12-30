import { io } from 'next/cache';
import { Suspense } from 'react';
import { DEFAULT_ZONE } from '../lib/format';
import { settle } from '../lib/posts';
import { cn } from '../lib/utils';
import { zone } from '../lib/zone';
import { Loading } from './loading';
import { PageHeader, SECTIONS, type Section } from './nav';
import { ZoneProvider } from './zone';

export { PageHeader };

type Props = {
  section: Section;
  title?: string;
  /** The page this one is inside. */
  back?: { href: string; label: string };
  count?: React.ReactNode;
  tabs?: React.ReactNode;
  header?: React.ReactNode;
  /** No padding around the body, so lists touch the panel's edges. */
  flush?: boolean;
  children: React.ReactNode;
};

/** The page header plus page body. The sidebar lives in the root layout. Renders per request, so wrap it in Suspense with ShellLoading. */
export const Shell = ({ children, ...frame }: Props) => <Frame {...frame}><Live>{children}</Live></Frame>;

/**
 * The same page before its data arrives. Static, so it shows the moment a link is pressed.
 * On phones tabs add a row to the header: a page that has them passes `tabs` here too, or `<></>` to only keep the space.
 */
export const ShellLoading = (frame: Pick<Props, 'section' | 'title' | 'back' | 'tabs' | 'flush'>) => <Frame {...frame}><Loading /></Frame>;

function Frame({ title, back, section, count, tabs, header, flush, children }: Props) {
  const label = title ?? SECTIONS.find(item => item.href === section)?.label;
  return <>
    <PageHeader title={label} back={back} count={count} tabs={tabs}>{header}</PageHeader>
    <div className={cn('@container/main flex flex-1 flex-col', !flush && 'gap-4 p-4 md:gap-6 lg:p-6')}>{children}</div>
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
