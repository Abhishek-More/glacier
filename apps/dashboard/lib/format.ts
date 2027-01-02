const pad = (n: number) => String(n).padStart(2, '0');
const numbers = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const compact = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '–' : numbers.format(n));

/** '1 video', '1,200 videos'. */
export const count = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;
export const sentence = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
/** The color a brand or tag is shown in. `n` is 1 to 6. */
export const chartColor = (n: number) => `var(--chart-${n})`;

export function clock(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function ago(date: Date | string | number) {
  const s = (Date.now() - new Date(date).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

const PLATFORMS: Record<string, { name: string; color: string }> = {
  youtube: { name: 'YouTube', color: '#2455E6' },
  instagram: { name: 'Instagram', color: '#17191D' },
  facebook: { name: 'Facebook', color: '#8D96A5' },
  tiktok: { name: 'TikTok', color: '#087651' },
};

export function platform(identifier: string) {
  const key = identifier.replace(/-standalone$/, '');
  return { key, ...(PLATFORMS[key] ?? { name: key, color: '#606772' }) };
}

/** Whether videos have a title there. Where they don't, it is an optional opening line of the caption. */
export const hasTitle = (identifier: string) => !['instagram', 'tiktok'].includes(platform(identifier).key);
/** Glacier only posts to TikTok: reading numbers or comments takes permissions it doesn't ask for. */
export const postsOnly = (identifier: string) => platform(identifier).key === 'tiktok';

/** For workspaces that haven't chosen, and the demo. The workspace's own is zone() in zone.ts. */
export const DEFAULT_ZONE = 'America/New_York';
/** Holds the time zone of this browser. */
export const ZONE_COOKIE = 'glacier-zone';
/** 'America/New_York' as 'New York time'. */
export const zoneLabel = (zone: string) => zone === 'UTC' ? 'UTC' : `${zone.slice(zone.lastIndexOf('/') + 1).replaceAll('_', ' ')} time`;

/** '19:30' as '7:30 PM'. */
export function clockTime(time: string) {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Today's UTC date, the middle of the window of posts pages load. */
export const today = () => new Date().toISOString().slice(0, 10);
