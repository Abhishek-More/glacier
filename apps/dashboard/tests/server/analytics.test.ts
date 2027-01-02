// What the analytics chart and its comparison make of days that aren't over or reported yet.
import { open } from '@glacier/database';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { first as facebook } from '../../../distributor/facebook.mjs';
import { counters } from '../../../distributor/youtube.mjs';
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

describe('videos deleted on the platform', () => {
  const now = new Date('2026-06-15T20:00:00Z'), collector = open(db);
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'], now }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  /** What the collector is given for a channel. */
  type Posted = {
    account: { id: string; external_id: string; token: string; followers_at: Date };
    due: { post_id: string; integration_id: string; video_id: string; published_at: Date; details: boolean }[];
  };
  /** A new brand's channel with these posts out, named after their videos. */
  async function posted(brand: string, platform: 'youtube' | 'facebook', videos: string[], days = 1): Promise<Posted> {
    if (!brands[brand]) {
      const [{ id }] = await db`insert into niches (workspace_id, slug, name, brand_name, voice) values (${owner.workspace}, ${brand}, ${brand}, ${brand}, '') returning id`;
      brands[brand] = id;
    }
    const external = `${brand}-${platform}`, published_at = new Date(+now - days * 86_400_000);
    await db`insert into accounts (workspace_id, platform, external_id, name) values (${owner.workspace}, ${platform}, ${external}, ${external}) on conflict do nothing`;
    const [{ id }] = await db`select id from accounts where external_id = ${external}`;
    await db`insert into channels (niche_id, platform, integration_id) values (${brands[brand]}, ${platform}, ${id}) on conflict do nothing`;
    const rows = await db`insert into posts ${db(videos.map(video => ({ workspace_id: owner.workspace, account_id: id, title: video, media_url: `https://media.test/${video}.mp4`,
      state: 'published', publish_at: published_at, published_at, release_id: video })))} returning id, release_id`;
    return { account: { id, external_id: external, token: external, followers_at: now },
      due: rows.map(row => ({ post_id: row.id, integration_id: id, video_id: row.release_id, published_at, details: false })) };
  }
  const shown = async (brand: string) => (await load({ range: '7' }, brand)).videos.map(v => v.title).sort();

  /** YouTube with these videos. Only the channel itself sees a private one. */
  function youtube(videos: Record<string, { on: Posted; status: string }>, refuses?: Posted) {
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      const token = new Headers(init.headers).get('Authorization')!.slice(7);
      if (token === refuses?.account.token) return Response.json({ error: { errors: [{ reason: 'forbidden' }] } }, { status: 403 });
      const items = new URL(url).searchParams.get('id')!.split(',').flatMap(id => {
        const video = videos[id];
        if (!video || (video.status === 'private' && video.on.account.token !== token)) return [];
        return { id, snippet: { channelId: video.on.account.external_id, publishedAt: '2026-06-14T20:00:00Z' }, statistics: { viewCount: '50', likeCount: '5', commentCount: '1' },
          status: { privacyStatus: video.status } };
      });
      return Response.json(items.length ? { items } : {});
    });
  }
  const collect = (...channels: Posted[]) => counters(collector, channels.map(c => c.account), new Map(channels.map(c => [c.account.id, c.due])));

  test('YouTube: a deleted one leaves, a private or unlisted one stays', async () => {
    const one = await posted('tube', 'youtube', ['kept', 'deleted', 'unlisted']), two = await posted('other', 'youtube', ['private']);
    expect(await shown('tube')).toEqual(['deleted', 'kept', 'unlisted']);
    youtube({ kept: { on: one, status: 'public' }, unlisted: { on: one, status: 'unlisted' }, private: { on: two, status: 'private' } });
    await collect(one, two);
    expect(await shown('tube')).toEqual(['kept', 'unlisted']);
    expect(await shown('other')).toEqual(['private']);
    expect((await load({ range: '7' }, 'tube')).total.posts).toBe(2);
    // The same answer for a whole batch, which YouTube gives without a list.
    youtube({});
    await collect(two);
    expect(await shown('other')).toEqual([]);
    youtube({ private: { on: two, status: 'public' } });
    await collect(two);
    expect(await shown('other')).toEqual(['private']);
  });

  test('YouTube: nothing leaves when the channel’s own sign-in is refused', async () => {
    const fine = await posted('fine', 'youtube', ['here']), suspended = await posted('suspended', 'youtube', ['unknown']);
    youtube({ here: { on: fine, status: 'public' } }, suspended);
    await collect(fine, suspended);
    expect(await shown('suspended')).toEqual(['unknown']);
  });

  test('a deleted one that was posted without Glacier leaves too', async () => {
    const channel = await posted('direct', 'youtube', ['ours']), { account: { id }, due: [{ published_at }] } = channel;
    const outside = ['direct-kept', 'direct-deleted'].map(video_id => ({ id: `${id}:${video_id}`, integration_id: id, video_id, title: video_id, published_at }));
    await db`insert into native_posts ${db(outside)}`;
    channel.due.push(...outside.map(({ id: post_id, video_id }) => ({ post_id, integration_id: id, video_id, published_at, details: false })));
    youtube({ ours: { on: channel, status: 'public' }, 'direct-kept': { on: channel, status: 'public' } });
    await collect(channel);
    expect(await shown('direct')).toEqual(['direct-kept', 'ours']);
    expect((await load({ range: '7' }, 'direct')).total).toMatchObject({ posts: 2 });
  });

  test('a deleted one doesn’t count in the period before either', async () => {
    await posted('before', 'youtube', ['now']);
    const earlier = await posted('before', 'youtube', ['then', 'then-deleted'], 8);
    await posted('before', 'youtube', ['first'], 30);
    youtube({ then: { on: earlier, status: 'public' } });
    await collect(earlier);
    expect((await load({ range: '7' }, 'before')).previous.posts).toBe(1);
  });

  test.each([
    ['leaves when the Page lists its others', { data: [{ id: '1' }] }, ['1']],
    ['stays when the Page still lists it', { data: [{ id: '1' }, { id: '2' }] }, ['1', '2']],
    ['stays when the Page lists nothing', { data: [] }, ['1', '2']],
    ['stays when the Page may not list', { error: { code: 200 } }, ['1', '2']],
  ])('Facebook: one that Meta can’t find %s', async (name, listing, expected) => {
    const page = await posted(`page ${name}`, 'facebook', ['1', '2']);
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
      const batch: { relative_url: string }[] = JSON.parse((init.body as URLSearchParams).get('batch')!);
      return Response.json(batch.map(({ relative_url: path }) => {
        const body = path.includes('/video_reels') ? listing : path.startsWith('1?')
          ? { id: '1', from: { id: page.account.external_id }, created_time: '2026-06-14T20:00:00Z', published: true, views: 50 } : { error: { code: 100, error_subcode: 33 } };
        return { code: 'error' in body ? 400 : 200, body: JSON.stringify(body) };
      }));
    });
    await facebook[0](collector, page.account, +now, page.due);
    expect(await shown(`page ${name}`)).toEqual(expected);
  });
});
