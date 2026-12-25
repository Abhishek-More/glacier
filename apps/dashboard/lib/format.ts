const pad = (n: number) => String(n).padStart(2, '0');
const numbers = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const compact = (n: number | null | undefined) => (n == null || Number.isNaN(n) ? '–' : numbers.format(n));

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

/** Posting times are shown and saved in this zone. */
export const ZONE = 'America/New_York';

/** '19:30' as '7:30 PM'. */
export function clockTime(time: string) {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Today's UTC date, the middle of the window of posts pages load. */
export const today = () => new Date().toISOString().slice(0, 10);
