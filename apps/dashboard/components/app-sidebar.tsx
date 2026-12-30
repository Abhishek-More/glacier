'use client';

import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, EllipsisVertical, LogOut, Search, SquarePen, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { unstable_rethrow, usePathname } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { signOut } from '../app/auth/actions';
import { openChat } from '../app/chat-session';
import type { Role } from '../lib/session';
import { Message } from './bits';
import { CommandMenu } from './command-menu';
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from './ui/dropdown-menu';
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar,
} from './ui/sidebar';
import { Logo, NAV, SECONDARY } from './nav';

/** The sidebar and the search menu it opens. The active item follows the URL so it survives client navigation. No `role` in the demo. */
export function AppSidebar({ studio, role }: { studio: boolean; role?: Role }) {
  const path = usePathname();
  const { setOpenMobile } = useSidebar();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpenMobile(false), [path, setOpenMobile]);
  // Outside the dashboard. Leaving out CommandMenu there also turns its shortcuts off.
  if (path.startsWith('/auth/')) return null;
  return <>
    <SidebarNav path={path} studio={studio} role={role} onSearch={() => { setOpenMobile(false); setOpen(true); }} />
    <CommandMenu studio={studio} role={role} open={open} onOpenChange={setOpen} />
  </>;
}

/** Until AppSidebar is ready. Signing in never gets one, so it has to be left out here too, or it would show and disappear. */
export const SidebarPlaceholder = () => usePathname().startsWith('/auth/') ? null : <SidebarNav />;

/**
 * Shown above every dashboard page to signed-out visitors. data-demo also sets --demo-banner and stops polling.
 * Pinned on phones, where Overview and Comments scroll inside the page and the rest scroll the page itself.
 */
export function DemoBanner() {
  if (usePathname().startsWith('/auth/')) return null;
  return (
    <p data-demo className="flex h-(--demo-banner) shrink-0 items-center justify-center gap-2 bg-primary-fill px-4 text-sm text-primary-foreground max-md:sticky max-md:top-0 max-md:z-30 md:rounded-t-xl">
      <span className="truncate"><strong className="font-semibold">Demo.</strong> Real videos, sample numbers.<span className="max-sm:hidden"> Changes are off.</span></span>
      <a href="/auth/login" className="shrink-0 font-medium underline underline-offset-2">Sign in</a>
    </p>
  );
}

type Item = { href: string; label: string; icon: LucideIcon; studio?: boolean };

/** With no path (prerendering) nothing is highlighted, search does nothing yet, and the links only some people have keep their place without showing. */
export function SidebarNav({ path, studio, role, onSearch }: { path?: string; studio?: boolean; role?: Role; onSearch?: () => void }) {
  const item = ({ href, label, icon: Icon, studio: only }: Item) => {
    if (only && studio === false) return null;
    const active = href === '/' ? path === '/' : path === href || !!path?.startsWith(`${href}/`);
    return (
      <SidebarMenuItem key={href} className={only && studio === undefined ? 'invisible' : undefined}>
        <SidebarMenuButton isActive={active} aria-current={active ? 'page' : undefined} render={<Link href={href} prefetch />}>
          <Icon />
          <span>{label}</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    );
  };

  return (
    <Sidebar variant="inset" collapsible="offcanvas">
      <SidebarHeader>
        <div className="flex h-(--header-height) items-center justify-between max-md:my-1">
          <SidebarMenuButton className="w-auto text-foreground" render={<Link href="/" />}><Logo className="text-sm [&_svg]:size-4" /></SidebarMenuButton>
          <SidebarMenuButton aria-label="Search" aria-keyshortcuts="Meta+K Control+K" title="Search (⌘K or Ctrl+K)" onClick={onSearch}
            className="size-(--control) justify-center p-0"><Search /></SidebarMenuButton>
        </div>
        {role !== 'viewer' && <SidebarMenuButton render={<Link href="/publishing/new" />} aria-keyshortcuts="C"
          className="border border-input bg-popover font-medium text-foreground">
          <SquarePen />
          <span>Compose</span>
          <span aria-hidden className="ml-auto text-xs font-normal text-muted-foreground max-md:hidden">C</span>
        </SidebarMenuButton>}
      </SidebarHeader>
      <SidebarContent>
        {Object.entries(NAV).map(([category, links]) => (
          <SidebarGroup key={category}>
            <SidebarGroupLabel>{category}</SidebarGroupLabel>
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

/** The signed-in Google account and Sign out. Hidden without a session (local dev). */
function NavUser({ role }: { role?: Role }) {
  const { isMobile } = useSidebar();
  const queries = useQueryClient();
  const [stuck, setStuck] = useState(false);
  const raw = useSyncExternalStore(noop, profileCookie, () => '');
  if (!raw) return null;
  const user = JSON.parse(decodeURIComponent(raw)) as Profile;
  const avatar = (size?: 'sm') => (
    <Avatar size={size}>
      {user.picture && <AvatarImage src={user.picture} alt="" referrerPolicy="no-referrer" />}
      <AvatarFallback>{user.name[0]?.toUpperCase()}</AvatarFallback>
    </Avatar>
  );
  async function leave() {
    setStuck(false);
    openChat(null);
    try {
      await signOut();
    } catch (error) {
      // Signing out ends in a redirect, which arrives as an error too.
      unstable_rethrow(error);
      setStuck(true);
    } finally {
      // Nothing loaded in between stays for the next person.
      queries.clear();
    }
  }
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Message className="px-2 pb-2 text-xs">{stuck && 'You’re still signed in. Try signing out again.'}</Message>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton className="h-8 pl-1 aria-expanded:bg-sidebar-accent aria-expanded:text-foreground" />}>
            {avatar('sm')}
            <span className="truncate">{user.name}</span>
            <EllipsisVertical className="ml-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-56" side={isMobile ? 'bottom' : 'right'} align="end" sideOffset={4}>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5">
                  {avatar()}
                  <div className="grid flex-1 text-sm">
                    <span className="truncate font-medium text-foreground">{user.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{role && <><span className="capitalize">{role}</span> · </>}{user.email}</span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => void leave()}><LogOut />Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
