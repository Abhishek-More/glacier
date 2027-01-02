import { cacheLife } from 'next/cache';
import { Suspense } from 'react';
import { postItems, Refs } from '../lib/assistant-tools';
import type { Message } from '../lib/chat';
import { connections } from '../lib/mcp-access';
import { ago, platform, today } from '../lib/format';
import { posts, settle } from '../lib/posts';
import { ORIGIN, studioNeedsLogin } from '../lib/auth';
import { isDemo } from '../lib/session';
import { zone } from '../lib/zone';
import { loadReport } from './analytics/report';
import { MAX_DAYS, parseRange } from './analytics/range';
import { Fresh } from '../components/shell';
import { Attention } from './attention';
import { About, Chat, Sample } from './chat';
import { ConnectApps } from './connect';

// Confirming a card can change many posts, one at a time.
export const maxDuration = 300;

/** The chat is static, so it's ready the moment the page opens. What has to be read arrives in the gaps. */
export default function Page() {
  return <><Chat about={<Suspense><Visitor /></Suspense>} connect={<Suspense><Connect /></Suspense>}><Suspense><Attention /></Suspense></Chat><Fresh /></>;
}

async function Visitor() {
  'use cache: private';
  cacheLife('page');
  const demo = await isDemo();
  return <><About demo={demo} zone={await zone()} />{demo && <Suspense><Example /></Suspense>}</>;
}

async function Example() {
  return <Sample messages={await sample()} />;
}

async function Connect() {
  'use cache: private';
  cacheLife('page');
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
  return <ConnectApps mcp={`${ORIGIN}/mcp`} demo={demo} apps={apps} />;
}

/** What signed-out visitors see: a finished conversation about the demo's own numbers. No model is called. */
async function sample(): Promise<Message[]> {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: await zone() });
  const tomorrow = day.format(Date.now() + 86_400_000);
  const [feed, report] = await Promise.all([posts(today()), loadReport(parseRange({ range: '30' }, today(), MAX_DAYS), today())]);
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
  return [...schedule, { role: 'user', text: 'Which channels did best this month?' }, { role: 'assistant', steps: ['Checked the numbers'], parts: [{ type: 'text',
    text: `**${ranked[0].name} on ${platform(ranked[0].identifier).name}** got the most views in the last 30 days.\n\n| Channel | Views | Engagement |\n| --- | --- | --- |\n${rows.join('\n')}\n\nGlacier works out engagement itself, as likes and comments divided by views.` }] }];
}
