import { io } from 'next/cache';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { Access } from '../../../components/access';
import { Empty } from '../../../components/bits';
import { Shell, ShellLoading } from '../../../components/shell';
import { studioNeedsLogin } from '../../../lib/auth';
import { session } from '../../../lib/session';
import { can, studioAccess } from '../../../lib/studio';
import { Drop } from './drop';

const FRAME = { section: '/publishing', title: 'Upload for your AI app' } as const;

/** Where upload_file sends people whose AI app can't take a video from them, such as Claude on the web or a phone. */
export default function Page() {
  return <Suspense fallback={<ShellLoading {...FRAME} />}><Upload /></Suspense>;
}

async function Upload() {
  await io(); // Checking a session reads the clock.
  // Often opened from an app, in a browser that isn't signed in yet.
  if (studioNeedsLogin() && !await session()) redirect(`/auth/login?${new URLSearchParams({ next: '/publishing/upload' })}`);
  if (await studioAccess() !== 'open') return <Shell {...FRAME}><Access /></Shell>;
  return <Shell {...FRAME}>{await can('contributor') ? <Drop /> : <Empty>Your role can see posts but not write them. Ask the owner of this workspace.</Empty>}</Shell>;
}
