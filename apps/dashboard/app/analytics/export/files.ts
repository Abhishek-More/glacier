import Papa from 'papaparse';
import { platform } from '../../../lib/format';
import { filterText, kept, ownNumber, type Account, type Report } from '../model';
import type { loadReport } from '../report';
import { span } from '../range';

type Loaded = NonNullable<Awaited<ReturnType<typeof loadReport>>>;
type Cell = string | number | null | undefined;
/** YouTube wants numbers it didn't report to be told apart from its own. */
const OWN = 'worked out by Glacier';

// Text cells are quoted; a leading formula character is neutralised so spreadsheets never evaluate channel names or captions.
const csv = (rows: Cell[][]) => Papa.unparse(rows.map(row => row.map(v => typeof v === 'number' ? Math.round(v * 100) / 100 : v)),
  { quotes: value => typeof value === 'string', escapeFormulae: /^\s*[=+\-@\t\r\n]/ });

function channels(report: Loaded) {
  const against = report.range.compare ? ` vs ${span(report.range.compare)}` : '';
  const head = ['Channel', 'Platform', 'Handle', 'Brand', 'Posts', 'Views', 'Of which pending YouTube views', `Views change %${against}`, `Engagement %, ${OWN}`, 'New followers', 'Lost followers',
    'Net new followers', 'Followers at the end', 'Likes', 'Comments', 'Shares', 'Watch minutes', 'Average view seconds', `Momentum, ${OWN}`];
  const row = (s: Report['total'], name: string, a?: Account) => [name, a && platform(a.identifier).name, a?.profile, a?.brand, s.posts, s.views,
    a ? a.pendingViews : report.accounts.reduce((sum, channel) => sum + (channel.pendingViews ?? 0), 0),
    s.change, s.engagement, s.followers, s.lost, a && kept(a), s.total, s.likes, s.comments, s.shares, s.minutes, s.seconds, a?.momentum];
  return csv([head, ...report.accounts.map(a => row(a, a.name, a)), row(report.total, 'Total')]);
}

function posts(report: Loaded) {
  const accounts = new Map(report.accounts.map(a => [a.id, a]));
  const tags = new Map(report.options.tags.map(t => [t.id, t.name]));
  const head = ['Post', 'Channel', 'Platform', 'Brand', 'Tags', 'Published (UTC)', 'Link', 'Posted with Glacier', ...['Views', `Engagement %, ${OWN}`, 'Likes', 'Comments', 'Shares', 'Saves', 'Reach',
    'Follows', 'Watch seconds', 'Average watch seconds', 'Average % viewed', 'Skip rate %'].map(label => `${label}, all time`)];
  return csv([head, ...report.posts.map(p => {
    const a = accounts.get(p.channelId);
    return [p.title, a?.name, a && platform(a.identifier).name, a?.brand, p.tags.map(id => tags.get(id)).join(', '), new Date(p.at).toISOString().slice(0, 16).replace('T', ' '), p.url,
      p.outside ? 'No' : 'Yes', p.views, p.engagement, p.likes, p.comments, p.shares, p.saves, p.reach, p.follows, p.watch, p.average, p.percent, p.skip];
  })]);
}

function daily(report: Loaded) {
  const head = ['Day', 'Channel', 'Platform', 'Brand', 'Views', 'Likes', 'Comments', 'Shares', 'Reach', 'New followers', 'Lost followers', 'Followers, earlier YouTube totals estimated by Glacier', 'Watch minutes', 'Average view seconds', 'Posts'];
  return csv([head, ...report.accounts.flatMap(a => report.history.get(a.id)!.map(d => [d.date, a.name, platform(a.identifier).name, a.brand,
    d.views, d.likes, d.comments, d.shares, d.reach, d.followers, d.lost, d.total, d.minutes, d.seconds, d.posts]))]);
}

const text = (v: string) => v.replace(/\s+/g, ' ').replace(/[\\|[\]*_<>`]/g, '\\$&');
const int = (n: number | null) => n == null ? '–' : Math.round(n).toLocaleString('en-US');
const pct = (n: number | null) => n == null ? '–' : `${n.toFixed(1)}%`;
const change = (n: number | null) => n != null && n > 0 ? `+${pct(n)}` : pct(n);
const table = (head: string[], rows: string[][]) => [head, head.map((_, i) => i ? '---:' : '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');

function summary(report: Loaded) {
  const { range, total, accounts, brands, tags, gaps } = report;
  const against = range.compare && span(range.compare);
  const filters = filterText(report);
  const accountOf = new Map(accounts.map(a => [a.id, a]));
  const numbers = (r: Report['total']) => [int(r.views), ...against ? [change(r.change)] : [], pct(r.engagement), int(r.followers), int(r.total), int(r.posts)];
  const columns = ['Views', ...against ? ['Change'] : [], 'Engagement', 'New followers', 'Followers', 'Posts'];
  const top = report.posts.toSorted((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 50);
  return [
    '# Social media report', [span(range), against && `compared with ${against}`, filters && `only ${text(filters)}`].filter(Boolean).join(', '),
    table(['Total', ...columns], [['All channels', ...numbers(total)]]),
    ...gaps.length ? [`> ${text(gaps.join(' '))}`] : [],
    ...accounts.length ? [`> ${text(ownNumber(report))}`] : [],
    '## Channels', table(['Channel', ...columns], accounts.map(a => [`${text(a.name)}, ${platform(a.identifier).name}`, ...numbers(a)])),
    ...brands.length > 1 ? ['## Brands', table(['Brand', ...columns], brands.map(b => [text(b.name), ...numbers(b)]))] : [],
    ...top.length ? [`## Posts\n\nAll-time numbers for ${top.length < report.posts.length ? `the ${top.length} most viewed of ${report.posts.length}` : 'the'} posts published ${report.period}.`,
      table(['Post', 'Channel', 'Published', 'Views', 'Engagement', 'Likes', 'Comments', 'Shares', 'Avg. % viewed'], top.map(p => {
        const [a, day] = [accountOf.get(p.channelId), new Date(p.at).toISOString().slice(0, 10)];
        return [p.url ? `[${text(p.title)}](<${p.url}>)` : text(p.title), a ? `${text(a.name)}, ${platform(a.identifier).name}` : '–', span({ from: day, to: day }),
          int(p.views), pct(p.engagement), int(p.likes), int(p.comments), int(p.shares), pct(p.percent)];
      }))] : [],
    ...tags.length ? ['## Tags', table(['Tag', 'Posts', 'Views', 'Typical views', 'Engagement', 'Avg. % viewed'],
      tags.map(t => [text(t.name), int(t.posts), int(t.views), int(t.typical), pct(t.engagement), pct(t.percent)]))] : [],
  ].join('\n\n') + '\n';
}

export const FILES = new Map<string | null, { make: (report: Loaded) => string; type: string; extension: string }>([
  ['channels', { make: channels, type: 'text/csv', extension: 'csv' }], ['posts', { make: posts, type: 'text/csv', extension: 'csv' }],
  ['daily', { make: daily, type: 'text/csv', extension: 'csv' }], ['summary', { make: summary, type: 'text/markdown', extension: 'md' }],
]);
