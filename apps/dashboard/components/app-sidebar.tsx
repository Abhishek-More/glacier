'use client';

import { BookOpen, CirclePlus, EllipsisVertical, LogOut } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useSyncExternalStore } from 'react';
import { signOut } from '../app/auth/actions';
import { openChat } from '../app/chat-session';
import type { Role } from '../lib/session';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from './ui/dropdown-menu';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from './ui/sidebar';
import { Logo, NAV, SECONDARY } from './nav';

/** dashboard-01 inset sidebar; the active item follows the URL so it survives client navigation. No `role` in the demo. */
export function AppSidebar({ studio, role }: { studio: boolean; role?: Role }) {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  useEffect(() => setOpenMobile(false), [path, setOpenMobile]);
  // Composing and adding videos are full-screen flows with their own header; /auth pages are outside the dashboard.
  if (path === '/publishing/new' || path === '/publishing/add' || path.startsWith('/auth/')) return null;
  return <SidebarNav path={path} studio={studio} role={role} />;
}

/**
 * Shown above every dashboard page to signed-out visitors. data-demo also sets --demo-banner and stops polling.
 * Pinned on phones, where Overview and Comments scroll inside the page and the rest scroll the page itself.
 */
export function DemoBanner() {
  if (usePathname().startsWith('/auth/')) return null;
  return (
    <p data-demo className="flex h-(--demo-banner) shrink-0 items-center justify-center gap-2 bg-background bg-linear-to-r from-tint to-tint px-4 text-[13px] text-primary max-md:sticky max-md:top-0 max-md:z-30 md:rounded-t-xl">
      <span className="truncate"><strong className="font-semibold">Demo.</strong> Real videos, sample numbers.<span className="max-sm:hidden"> Changes are off.</span></span>
      <a href="/auth/login" className="shrink-0 font-medium underline underline-offset-2">Sign in</a>
    </p>
  );
}

type Item = { href: string; label: string; icon: typeof CirclePlus; studio?: boolean };

/** With no path (prerendering) nothing is highlighted, and the links only some people have keep their place without showing. */
export function SidebarNav({ path, studio, role }: { path?: string; studio?: boolean; role?: Role }) {
  const item = ({ href, label, icon: Icon, studio: only }: Item) => only && studio === false ? null : (
    <SidebarMenuItem key={href} className={only && studio === undefined ? 'invisible' : undefined}>
      <SidebarMenuButton isActive={href === '/' ? path === '/' : path === href || !!path?.startsWith(`${href}/`)} render={<Link href={href} prefetch />}>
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
        {role !== 'viewer' && <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton render={<Link href="/publishing/new" />}
                className="min-w-8 bg-primary text-primary-foreground duration-200 ease-linear hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground">
                <CirclePlus />
                <span>Compose</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>}
        {Object.entries(NAV).map(([category, links]) => (
          <SidebarGroup key={category}>
            <SidebarGroupLabel className="font-semibold tracking-wide text-muted-foreground">{category}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu aria-label={category}>{links.map((link: Item) => item(link))}</SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
        <SidebarGroup className="mt-auto">
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton render={<a href="https://docs.glaciersocials.com" target="_blank" rel="noreferrer" />}>
                  <BookOpen />
                  <span>Docs</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {SECONDARY.map(link => item(link))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter><NavUser role={role} /></SidebarFooter>
    </Sidebar>
  );
}

type Profile = { name: string; email: string; picture: string };
const noop = () => () => {};
// The raw cookie string keeps the snapshot stable between renders; parsed below.
const profileCookie = () => document.cookie.match(/(?:^|; )glacier-profile=([^;]*)/)?.[1] ?? '';

/** dashboard-01 NavUser: the signed-in Google account and Sign out. Hidden without a session (local dev). */
function NavUser({ role }: { role?: Role }) {
  const { isMobile } = useSidebar();
  const raw = useSyncExternalStore(noop, profileCookie, () => '');
  if (!raw) return null;
  const user = JSON.parse(decodeURIComponent(raw)) as Profile;
  const avatar = (className?: string) => (
    <Avatar className={className}>
      {user.picture && <AvatarImage src={user.picture} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback className="rounded-lg">{user.name[0]?.toUpperCase()}</AvatarFallback>
    </Avatar>
  );
  const identity = (
    <div className="grid flex-1 text-left text-sm leading-tight">
      <span className="truncate font-medium">{user.name}</span>
      <span className="truncate text-xs text-muted-foreground">{role && <><span className="capitalize">{role}</span> · </>}{user.email}</span>
    </div>
  );
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="aria-expanded:bg-muted" />}>
            {avatar('size-8 rounded-lg')}
            {identity}
            <EllipsisVertical className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5">{avatar('size-8')}{identity}</div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => { openChat(null); signOut(); }}><LogOut />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
