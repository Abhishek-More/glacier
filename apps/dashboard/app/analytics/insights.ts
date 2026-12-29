import { bestTimes, ENOUGH, median, ratedPosts, WINDOW, type BestTime, type Rated } from '../../lib/best-times';
import { clockTime, platform, zoneLabel } from '../../lib/format';
import { outsidePosts } from '../../lib/native-analytics';
import { excerpt, posts, postsBetween, settle } from '../../lib/posts';
import { postTags } from '../../lib/tags';
import { zone } from '../../lib/zone';
import type { Report } from './model';
import { span } from './range';

const DAY = 86_400_000;
/** Posts needed on each side before two groups are compared. */
const SIDE = 5;

export type Takeaway = { title: string; detail: string };
export type BrandTimes = { name: string; posts: number; times: BestTime[] };
/** `zone` is worded: "New York time". `needs` is how many posts a brand must have. */
export type Insights = { takeaways: Takeaway[]; times: { zone: string; needs: number; brands: BrandTimes[] } };

const typical = (posts: Rated[]) => median(posts.map(p => p.ratio))!;
const percent = (ratio: number) => `${Math.round(100 * (ratio - 1))}%`;
const count = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;

/** How much better the first group typically does, or null when either is too small or the gap is slight. */
function lead(group: Rated[], others: Rated[]) {
  if (group.length < SIDE || others.length < SIDE) return null;
  const ratio = typical(group) / typical(others);
  return ratio >= 1.25 && Number.isFinite(ratio) ? ratio : null;
}

/** The tag whose posts lead the others on the same channels by the most. */
export function leadingTag(posts: Rated[], tagsOf: Map<string, { id: string; name: string }[]>) {
  const names = new Map([...tagsOf.values()].flat().map(t => [t.id, t.name]));
  return [...names].flatMap(([id, name]) => {
    const has = (p: Rated) => !!tagsOf.get(p.id)?.some(t => t.id === id);
    const own = posts.filter(has);
    const accounts = new Set(own.map(p => p.account));
    const others = posts.filter(p => accounts.has(p.account) && !has(p));
    const ratio = lead(own, others);
    return ratio ? [{ id, name, ratio, posts: own.length, others: others.length }] : [];
  }).sort((a, b) => b.ratio - a.ratio)[0];
}

/** Cuts posts at the middle `value` and says which side leads. */
export function leadingSide(posts: Rated[], value: (p: Rated) => number | null, round: number) {
  const known = posts.flatMap(p => { const v = value(p); return v == null ? [] : [{ p, v }]; });
  const cut = Math.round((median(known.map(k => k.v)) ?? 0) / round) * round;
  const low = known.filter(k => k.v < cut).map(k => k.p), high = known.filter(k => k.v >= cut).map(k => k.p);
  const [under, over] = [lead(low, high), lead(high, low)];
  if (under) return { cut, under: true, ratio: under, posts: low.length, others: high.length };
  return over ? { cut, under: false, ratio: over, posts: high.length, others: low.length } : null;
}

/** The older post that did best against its channel's usual, with what the card needs to name it. */
async function repost(rated: Rated[], now: number): Promise<Takeaway | null> {
  const counts = new Map([...Map.groupBy(rated, p => p.account)].map(([id, own]) => [id, own.length]));
  const best = rated.filter(p => p.at.getTime() < now - 28 * DAY && p.ratio >= 2 && counts.get(p.account)! > SIDE).sort((a, b) => b.ratio - a.ratio)[0];
  if (!best) return null;
  // Its scheduled time can be a little before the time the platform gives.
  const [from, to] = [-1, 1].map(days => new Date(best.at.getTime() + days * DAY));
  const found = best.outside ? (await outsidePosts([best.account], from, to)).find(p => p.id === best.id)
    : (await postsBetween(from.toISOString(), to.toISOString())).find(p => p.id === best.id);
  if (!found) return null;
  const title = 'at' in found ? found.title : found.title || excerpt(found.content);
  const day = best.at.toISOString().slice(0, 10);
  return { title: 'Worth posting again',
    detail: `“${title.slice(0, 80) || 'Untitled post'}” has ${best.views.toLocaleString('en-US')} views, ${best.ratio.toFixed(1)} times what this channel’s posts usually get. It went out ${span({ from: day, to: day })}.` };
}

/** What stands out on the report's channels, computed from their posts, never guessed. */
export async function loadInsights(report: Report, day: string): Promise<Insights> {
  const now = Date.now();
  const shown = new Map(report.accounts.map(a => [a.id, a]));
  const [local, every, scheduled] = await Promise.all([zone(), settle(ratedPosts()), settle(posts(day))]);
  // Rated against all of the channel's posts first, so narrowing to a tag still shows how those do.
  const known = (every ?? []).filter(p => shown.has(p.account));
  const tagsOf = known.length && report.options.tags.length ? await settle(postTags(known.map(p => p.id))) ?? new Map() : new Map<string, { id: string; name: string }[]>();
  const { tag } = report.filter;
  const rated = tag ? known.filter(p => tagsOf.get(p.id)?.some((t: { id: string }) => t.id === tag)) : known;

  const byAccount = Map.groupBy(rated, p => p.account);
  const brands = report.brands.map(({ name, channelIds }): BrandTimes => {
    const own = channelIds.flatMap(c => byAccount.get(c) ?? []);
    return { name, posts: own.length, times: bestTimes(own, local) };
  }).sort((a, b) => b.posts - a.posts);

  const since = `the last ${Math.round(WINDOW / 30)} months`;
  const takeaways: (Takeaway | null | false | undefined)[] = [];

  const slow = report.accounts.flatMap(a => a.weeks && a.weeks.before >= 100 && a.weeks.now < 0.8 * a.weeks.before ? [{ ...a, ...a.weeks }] : [])
    .sort((a, b) => (b.before - b.now) - (a.before - a.now))[0];
  takeaways.push(slow && { title: `${slow.name} on ${platform(slow.identifier).name} is falling behind`,
    detail: `${count(slow.now, 'view')} in the 7 days to ${span({ from: slow.to, to: slow.to })}, down ${Math.round(100 * (1 - slow.now / slow.before))}% from ${slow.before.toLocaleString('en-US')} the week before.` });

  const winner = !tag && leadingTag(rated, tagsOf);
  takeaways.push(winner && { title: `“${winner.name}” posts do better`,
    detail: `They typically get ${percent(winner.ratio)} more views than other posts on the same channels: ${count(winner.posts, 'post')} against ${winner.others} in ${since}.` });

  takeaways.push(await settle(repost(rated, now)));

  const hour = brands.flatMap(b => b.times.filter(t => t.lift >= 1.15 && t.posts >= SIDE && b.posts - t.posts >= SIDE).map(t => ({ ...t, name: b.name, total: b.posts })))
    .sort((a, b) => b.lift - a.lift)[0];
  takeaways.push(hour && { title: `${hour.name} does best around ${clockTime(hour.time)}`,
    detail: `The ${hour.posts} posts from that hour typically get about ${percent(hour.lift)} more views than usual, out of ${hour.total} posts in ${since}. ${zoneLabel(local)}.` });

  const drafts = scheduled?.filter(p => p.state === 'DRAFT' && shown.has(p.integration.id)) ?? [];
  takeaways.push(!!drafts.length && { title: `${count(drafts.length, 'draft')} waiting`,
    detail: `${drafts.length === 1 ? 'It won’t' : 'They won’t'} go out until someone schedules ${drafts.length === 1 ? 'it' : 'them'}.` });

  // No platform gives the length, but the average time watched and the share of the video that is say it.
  const size = leadingSide(rated, p => p.average && p.percent ? 100 * p.average / p.percent : null, 5);
  takeaways.push(size && { title: `Videos ${size.under ? 'under' : 'of'} ${size.cut} seconds${size.under ? '' : ' or more'} do better`,
    detail: `They typically get ${percent(size.ratio)} more views than ${size.under ? 'longer' : 'shorter'} ones: ${count(size.posts, 'post')} against ${size.others} in ${since}.` });

  const hook = leadingSide(rated, p => p.skip, 1);
  takeaways.push(hook?.under && { title: 'Strong openings pay off',
    detail: `Posts that fewer than ${hook.cut}% skip in the first 3 seconds typically get ${percent(hook.ratio)} more views: ${count(hook.posts, 'post')} against ${hook.others} in ${since}.` });

  return { takeaways: takeaways.filter(t => !!t).slice(0, 4), times: { zone: zoneLabel(local), needs: ENOUGH, brands } };
}
