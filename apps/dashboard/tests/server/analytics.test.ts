// What the analytics chart and its comparison make of days that aren't over or reported yet.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { MAX_DAYS, parseRange, shift } from '../../app/analytics/range';
import { loadReport } from '../../app/analytics/report';
import { as, db, team, type Person } from './people';

/** Today in Pacific time, which the platforms count their days in. */
const TODAY = '2026-06-15';
const ago = (days: number) => shift(TODAY, -days);

let owner: Person;
const brands: Record<string, string> = {};

/** A channel with 100 views and 10 likes on every day from 70 to `newest` days ago. Today has 5 views so far. */
async function channel(brand: string, platform: 'youtube' | 'facebook', newest: number) {
  const name = `${brand}-${platform}`;
  const [{ id }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${owner.workspace}, ${platform}, ${name}, ${name}) returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${brands[brand]}, ${platform}, ${id})`;
  const days = Array.from({ length: 71 - newest }, (_, i) => newest + i).map(n => ({ integration_id: id, day: ago(n), views: n ? 100 : 5, likes: n ? 10 : 0 }));
  if (platform === 'facebook') await db`insert into facebook_daily ${db(days)}`;
  else await db`insert into youtube_daily ${db(days.map(day => ({ ...day, shorts_engaged: 0, watch_minutes: 0, average_seconds: 0, comments: 0, shares: 0, subscribers_gained: 0, subscribers_lost: 0 })))}`;
}

beforeAll(async () => {
  ({ owner } = await team('numbers'));
  for (const name of ['mixed', 'quick', 'silent']) {
    const [{ id }] = await db`insert into niches (workspace_id, slug, name, brand_name, voice) values (${owner.workspace}, ${name}, ${name}, ${name}, '') returning id`;
    brands[name] = id;
  }
  await channel('mixed', 'facebook', 0);
  await channel('mixed', 'youtube', 3);
  await channel('quick', 'facebook', 0);
  await channel('silent', 'facebook', 0);
  await channel('silent', 'youtube', 20);
});
afterAll(() => { vi.useRealTimers(); });

async function load(query: Record<string, string>, brand?: string) {
  const day = new Date().toISOString().slice(0, 10);
  const report = await as(owner, () => loadReport(parseRange(query, day, MAX_DAYS), day, { brands: brand ? [brands[brand]] : [], platforms: [], tag: null }));
  return report!;
}
type Loaded = Awaited<ReturnType<typeof load>>;
const lastDay = ({ chart }: Loaded, line: (number | null)[]) => chart.points[line.findLastIndex(v => v != null)]?.to;

// In the evening the UTC day is already the next one, but the platforms' day still isn't over.
describe.each([['in the afternoon', '2026-06-15T20:00:00Z'], ['in the evening', '2026-06-16T03:00:00Z']])('%s in California', (_, now) => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) }); });

  test('lines end at the last full day that every channel has reported', async () => {
    const report = await load({ range: '30' });
    const line = (name: string) => report.chart.stacks.find(s => s.name === name)!.series;
    expect(lastDay(report, line('quick').views)).toBe(ago(1));
    expect(lastDay(report, line('mixed').views)).toBe(ago(3));
    expect(lastDay(report, line('mixed').engagement)).toBe(ago(3));
    expect(lastDay(report, report.chart.lines.views)).toBe(ago(3));
  });

  test('a channel that stopped reporting doesn’t hold its brand back', async () => {
    const report = await load({ range: '30' }, 'silent');
    expect(lastDay(report, report.chart.lines.views)).toBe(ago(1));
  });

  test('steady views are no change, though the total has today’s', async () => {
    const { total, compared, previous, accounts, brands: [brand] } = await load({ range: '7' }, 'quick');
    expect(total.views).toBe(compared.views! + 5);
    expect(compared.views).toBe(previous.views);
    expect([total.change, brand.change, accounts[0].change]).toEqual([0, 0, 0]);
    expect([compared.engagement, previous.engagement]).toEqual([10, 10]);
  });

  test('a period that is over keeps its last day', async () => {
    const report = await load({ from: ago(20), to: ago(10) }, 'quick');
    expect(lastDay(report, report.chart.lines.views)).toBe(ago(10));
    expect(report.total).toMatchObject({ views: 1100, change: 0 });
  });

  test('a weekly line leaves out the week that isn’t over', async () => {
    const { chart } = await load({ range: '365' }, 'quick');
    expect(chart.weekly).toBe(true);
    expect(chart.lines.views.slice(-2)).toEqual([700, null]);
  });
});
