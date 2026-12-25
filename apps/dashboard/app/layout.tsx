import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { io } from 'next/cache';
import { Suspense } from 'react';
import { AppSidebar, DemoBanner, SidebarNav } from '../components/app-sidebar';
import { ThemeSync } from '../components/theme';
import { SidebarInset, SidebarProvider } from '../components/ui/sidebar';
import { isStudio } from '../lib/data';
import { isDemo } from '../lib/session';
import './globals.css';

export const metadata = { title: 'Glacier', description: 'Video production and publishing monitor' };

// Runs before the first paint, so a dark page never flashes white. components/theme.tsx keeps it up to date.
const THEME = `try{var t=localStorage.getItem('theme')}catch{}
document.documentElement.classList.toggle('dark',t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))`;

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html: THEME }} /></head><body>
    <ThemeSync />
    <SidebarProvider style={{ '--sidebar-width': 'calc(var(--spacing) * 60)', '--header-height': 'calc(var(--spacing) * 12)' } as React.CSSProperties}>
      <Suspense fallback={<SidebarNav />}><Navigation /></Suspense>
      <SidebarInset><Suspense><Demo /></Suspense>{children}</SidebarInset>
    </SidebarProvider>
  </body></html>;
}

async function Navigation() {
  await io();
  // Without the database, show everything: each page says what is wrong.
  return <AppSidebar studio={await isStudio().catch(() => true)} />;
}

async function Demo() {
  await io(); // Checking a session reads the clock.
  return await isDemo() && <DemoBanner />;
}
