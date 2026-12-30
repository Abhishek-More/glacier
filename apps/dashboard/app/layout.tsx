import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { io } from 'next/cache';
import { Suspense } from 'react';
import { AppSidebar, DemoBanner, SidebarNav, SidebarPlaceholder } from '../components/app-sidebar';
import { QueryProvider } from '../components/query';
import { ThemeSync } from '../components/theme';
import { SidebarInset, SidebarProvider } from '../components/ui/sidebar';
import { WebAnalytics } from '../components/web-analytics';
import { isStudio } from '../lib/data';
import { isDemo, session } from '../lib/session';
import './globals.css';

export const metadata = {
  title: 'Glacier', description: 'Social media manager',
  // Shown when someone shares a link. The same words as the homepage, in apps/landing/src/pages/index.astro.
  openGraph: {
    type: 'website', siteName: 'Glacier', title: 'Glacier | Publish videos to YouTube, Facebook and Instagram',
    description: 'Glacier schedules your videos, brings your comments together and shows how your posts perform on YouTube, Facebook and Instagram.',
  },
};

// Runs before the first paint, so a dark page never flashes white. components/theme.tsx keeps it up to date.
// Also marks a page that is about to reopen a chat, so the start screen doesn't show first; see app/chat-session.ts.
const THEME = `try{var t=localStorage.getItem('theme');if(/[?&]chat=/.test(location.search)||JSON.parse(sessionStorage.getItem('glacier-chat')||'{}').id)document.documentElement.dataset.chat=''}catch{}
document.documentElement.classList.toggle('dark',t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head><body>
    <ThemeSync />
    <QueryProvider><SidebarProvider style={{ '--sidebar-width': 'calc(var(--spacing) * 55)' } as React.CSSProperties}>
      {/* The inner one is for addresses with an id, which aren't known while prerendering. */}
      <Suspense fallback={<Suspense fallback={<SidebarNav />}><SidebarPlaceholder /></Suspense>}><Navigation /></Suspense>
      <SidebarInset><Suspense><Demo /></Suspense>{children}</SidebarInset>
    </SidebarProvider></QueryProvider>
    {/* Vercel serves the script, so self-hosted copies skip it. */}
    {process.env.VERCEL && <WebAnalytics />}
  </body></html>;
}

async function Navigation() {
  await io();
  // Without the database, show everything: each page says what is wrong.
  const [studio, who] = await Promise.all([isStudio(), session()]).catch(() => [true, null] as const);
  return <AppSidebar studio={studio} role={who?.role} />;
}

async function Demo() {
  await io(); // Checking a session reads the clock.
  return await isDemo().catch(() => false) && <DemoBanner />;
}
