import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { io } from 'next/cache';
import { Suspense } from 'react';
import { AppSidebar, DemoBanner, SidebarNav } from '../components/app-sidebar';
import { SidebarInset, SidebarProvider } from '../components/ui/sidebar';
import { isDemo } from '../lib/session';
import './globals.css';

export const metadata = { title: 'Glacier', description: 'Video production and publishing monitor' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}><body>
    <SidebarProvider style={{ '--sidebar-width': 'calc(var(--spacing) * 60)', '--header-height': 'calc(var(--spacing) * 12)' } as React.CSSProperties}>
      <Suspense fallback={<SidebarNav />}><AppSidebar /></Suspense>
      <SidebarInset><Suspense><Demo /></Suspense>{children}</SidebarInset>
    </SidebarProvider>
  </body></html>;
}

async function Demo() {
  await io(); // Checking a session reads the clock.
  return await isDemo() && <DemoBanner />;
}
