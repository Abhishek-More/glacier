import { io } from 'next/cache';
import { headers } from 'next/headers';
import { Suspense } from 'react';
import { Loading } from '../components/loading';
import { Separator } from '../components/ui/separator';
import { SidebarTrigger } from '../components/ui/sidebar';
import { ZoneProvider } from '../components/zone';
import { postItems, Refs } from '../lib/assistant-tools';
import type { Message } from '../lib/chat';
import { connections } from '../lib/mcp-access';
import { ago, platform, today } from '../lib/format';
import { posts, settle } from '../lib/posts';
import { isDemo, studioNeedsLogin } from '../lib/session';
import { publicOrigin } from '../lib/studio';
import { zone } from '../lib/zone';
import { loadReport } from './analytics/report';
import { parseRange } from './analytics/range';
import { Attention } from './attention';
import { Chat } from './chat';
import { ConnectApps } from './connect';

// Confirming a card can change many posts, one at a time.
export const maxDuration = 300;

export default function Page() {
  return <Suspense fallback={<Opening />}><Overview /></Suspense>;
}

/** The chat's header, in place before anything is read. */
const Opening = () => <>
  <header className="flex h-(--header-height) shrink-0 items-center gap-1 px-4 lg:gap-2 lg:px-6">
    <SidebarTrigger className="-ml-1" />
    <Separator orientation="vertical" className="mx-2 h-4 data-vertical:self-auto" />
    <h1 className="text-base font-medium">Overview</h1>
  </header>
  <Loading />
</>;

async function Overview() {
  await io();
  const connect = <Suspense><Connect /></Suspense>;
  return <ZoneProvider value={await zone()}>
    {await isDemo() ? <Chat sample={await sample()} connect={connect} />
      : <Chat sample={null} connect={connect}><Suspense><Attention /></Suspense></Chat>}
  </ZoneProvider>;
}

async function Connect() {
  const demo = await isDemo();
  // Without Google sign-in nobody could press Allow.
  if (!demo && !studioNeedsLogin()) return null;
  const list = demo ? [] : await settle(connections()) ?? [];
  const date = new Intl.DateTimeFormat('en-US', { timeZone: await zone(), month: 'long', day: 'numeric' });
  // Connecting a known app again adds to it. Other apps each get their own line.
  const apps = Object.fromEntries([...Map.groupBy(list, c => c.app ?? c.id)].map(([key, group]) => {
    const used = Math.max(...group.map(c => +(c.used ?? 0)));
    return [key, { ids: group.map(c => c.id), name: group[0].name, since: date.format(group[0].since), used: used ? ago(used) : null }];
  }));
  return <ConnectApps mcp={`${publicOrigin(await headers())}/mcp`} demo={demo} apps={apps} />;
}

/** What signed-out visitors see: a finished conversation about the demo's own numbers. No model is called. */
async function sample(): Promise<Message[]> {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: await zone() });
  const tomorrow = day.format(Date.now() + 86_400_000);
  const [feed, report] = await Promise.all([posts(today()), loadReport(parseRange({ range: '30' }, today()), today())]);
  const items = await postItems(new Refs([]), feed.filter(p => day.format(new Date(p.publishDate)) === tomorrow)
    .sort((a, b) => Date.parse(a.publishDate) - Date.parse(b.publishDate)));
  const ranked = report?.accounts.filter(a => a.views != null).slice(0, 6) ?? [];
  const rows = ranked.map(a => `| ${a.name}, ${platform(a.identifier).name} | ${a.views!.toLocaleString('en-US')} | ${a.engagement == null ? 'n/a' : `${a.engagement.toFixed(1)}%`} |`);
  const schedule: Message[] = [
    { role: 'user', text: "What's going out tomorrow?" },
    { role: 'assistant', steps: ['Read the schedule'], parts: items.length
      ? [{ type: 'text', text: `${items.length === 1 ? 'One video goes' : `${items.length} videos go`} out tomorrow.` }, { type: 'posts', items }]
      : [{ type: 'text', text: 'Nothing is scheduled for tomorrow.' }] },
  ];
  if (!ranked.length) return schedule;
  return [...schedule, { role: 'user', text: 'Which accounts did best this month?' }, { role: 'assistant', steps: ['Checked the numbers'], parts: [{ type: 'text',
    text: `**${ranked[0].name} on ${platform(ranked[0].identifier).name}** got the most views in the last 30 days.\n\n| Account | Views | Engagement |\n| --- | --- | --- |\n${rows.join('\n')}` }] }];
}
