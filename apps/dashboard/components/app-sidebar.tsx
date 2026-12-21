'use client';

import { CirclePlus } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import {
  Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from './ui/sidebar';
import { Logo, NAV, SECONDARY } from './nav';

// The composer is a full-screen flow with its own header; auth pages are outside the dashboard.
const BARE = ['/publishing/new', '/auth/signed-out'];

/** dashboard-01 inset sidebar; the active item follows the URL so it survives client navigation. */
export function AppSidebar() {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [path, setOpenMobile]);
  if (BARE.includes(path)) return null;
  return <SidebarNav path={path} />;
}

/** The sidebar for a known path; with no path (prerendering dynamic routes) nothing is highlighted. */
export function SidebarNav({ path }: { path?: string }) {
  const item = ({ href, label, icon: Icon }: { href: string; label: string; icon: typeof CirclePlus }) => (
    <SidebarMenuItem key={href}>
      <SidebarMenuButton isActive={href === '/' ? path === '/' : path === href || !!path?.startsWith(`${href}/`)} render={<Link href={href} />}>
        <Icon />
        <span>{label}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );

  return (
    <Sidebar variant="inset" collapsible="offcanvas">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton className="data-[slot=sidebar-menu-button]:p-1.5!" render={<Link href="/" />}><Logo /></SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent className="flex flex-col gap-2">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton render={<Link href="/publishing/new" />}
                  className="min-w-8 bg-primary text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground">
                  <CirclePlus />
                  <span>Compose</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            <SidebarMenu>{NAV.map(item)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>{SECONDARY.map(item)}</SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}
