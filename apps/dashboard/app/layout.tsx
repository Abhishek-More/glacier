import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import { Suspense } from 'react';
import { AppSidebar, SidebarNav } from '../components/app-sidebar';
import { SidebarInset, SidebarProvider } from '../components/ui/sidebar';
import './globals.css';

export const metadata = { title: 'Glacier', description: 'Video production and publishing monitor' };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}><body>
    <SidebarProvider style={{ '--sidebar-width': 'calc(var(--spacing) * 60)', '--header-height': 'calc(var(--spacing) * 12)' } as React.CSSProperties}>
      <Suspense fallback={<SidebarNav />}><AppSidebar /></Suspense>
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  </body></html>;
}
