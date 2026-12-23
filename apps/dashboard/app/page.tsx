import { io } from 'next/cache';
import { Suspense } from 'react';
import { postItems, Refs } from '../lib/assistant-tools';
import type { Message } from '../lib/chat';
import { platform, today, ZONE } from '../lib/format';
import { posts } from '../lib/postiz';
import { isDemo } from '../lib/session';
import { loadReport } from './analytics/report';
import { parseRange } from './analytics/range';
import { Attention } from './attention';
import { Chat } from './chat';

// Confirming a card can change many posts, one Postiz request at a time.
export const maxDuration = 300;

export default function Page() {
  return <Suspense><Overview /></Suspense>;
}

async function Overview() {
  await io();
  if (await isDemo()) return <Chat sample={await sample()} />;
  return <Chat sample={null}><Suspense><Attention /></Suspense></Chat>;
}

const day = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE });

/** What signed-out visitors see: a finished conversation about the demo's own numbers. No model is called. */
async function sample(): Promise<Message[]> {
  const tomorrow = day.format(Date.now() + 86_400_000);
  const [feed, report] = await Promise.all([posts(today()), loadReport(parseRange({ range: '30' }, today()), today())]);
  const items = await postItems(new Refs([]), feed.data.filter(p => day.format(new Date(p.publishDate)) === tomorrow)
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
