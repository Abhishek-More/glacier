// The sample numbers in the Analytics window and how they're drawn. Analytics.astro uses it for the page as it's sent, and
// main.js to draw it again.
// The site's Content-Security-Policy drops style attributes, so colors come from classes and SVG attributes.
export const BRANDS = ['Crux Lab', 'Paddle IQ'];
const COLORS = ['#5853dd', '#e56194'], BEFORE = '#a3a3a3';
const THEN = 'Oct 23 – Nov 21';
export const DAYS = 30;

// One list for each brand, a number a day. Views also have the 30 days before, for both brands together.
const DATA = {
  views: [[5160, 7567, 7370, 6083, 8445, 6487, 7175, 7781, 8584, 8187, 7637, 8839, 6441, 7604, 9143, 10795, 9479, 8078, 7966, 9522, 9298, 9947, 10459, 9868, 9813, 10990, 7824, 8776, 10951, 12234],
    [4496, 6170, 7803, 6475, 4749, 5895, 7093, 5926, 8193, 5924, 7592, 7317, 7415, 5767, 6059, 8472, 9107, 8198, 8423, 7562, 6740, 6874, 8520, 7072, 9384, 8516, 6865, 8553, 6726, 9228],
    [13114, 13318, 13950, 12802, 12418, 10669, 12178, 13517, 13309, 14558, 13088, 11198, 10031, 10361, 13396, 12838, 13740, 13482, 11852, 11343, 10782, 12608, 13287, 14565, 13772, 13462, 10734, 13174, 14378, 15021]],
  followers: [[13210, 13251, 13289, 13321, 13346, 13364, 13376, 13385, 13394, 13407, 13426, 13452, 13485, 13524, 13565, 13606, 13643, 13674, 13698, 13714, 13725, 13734, 13744, 13758, 13778, 13805, 13840, 13879, 13921, 13940],
    [10480, 10509, 10535, 10558, 10575, 10587, 10596, 10602, 10609, 10618, 10631, 10649, 10672, 10699, 10728, 10757, 10783, 10804, 10821, 10832, 10840, 10846, 10853, 10863, 10877, 10896, 10920, 10947, 10976, 10990]],
  posts: [[1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
    [1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 0]],
  engagement: [[5, 5.1, 5.6, 5.6, 5.5, 5.4, 5.5, 5.2, 5.6, 5.1, 5.2, 4.5, 4.3, 4.8, 4.6, 4.3, 4.8, 4.6, 5.1, 5, 5.2, 5.2, 5.2, 5.7, 5.8, 5.3, 5.6, 5.1, 5.3, 4.8],
    [5.1, 5, 4.8, 5, 4.7, 4.8, 4.4, 4.5, 4.7, 4.4, 4.6, 4.4, 4.9, 4.9, 4.9, 5.1, 5.4, 5.5, 5.4, 5.2, 5.3, 5.1, 4.7, 4.9, 4.8, 4.5, 4.4, 4.1, 4.6, 4.4]],
};
export const METRICS = {
  views: { name: 'Views', title: 'Views in the last 30 days', total: 475617, change: '+24.2%', note: `92.7K more than ${THEN}`, brands: ['258.5K', '217.1K'] },
  followers: { name: 'Followers', title: 'Followers', total: 24930, change: '', note: '+1,240 in the last 30 days', brands: ['13.9K', '11K'] },
  posts: { name: 'Posts', title: 'Posts in the last 30 days', total: 38, change: '+15.2%', note: `5 more than ${THEN}`, brands: ['20', '18'] },
  engagement: { name: 'Engagement', title: 'Engagement in the last 30 days', total: 5, change: '+0.3 pp', note: `It was 4.7% in ${THEN}`, brands: ['5.0%', '4.9%'] },
};

const large = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const day = i => date.format(Date.UTC(2026, 10, 22 + i));
const short = (metric, value) => metric === 'engagement' ? `${value.toFixed(1)}%` : compact.format(value);
export const total = (metric, value) => metric === 'engagement' ? `${value.toFixed(1)}%` : large.format(Math.round(value));

// A smooth line that never overshoots its points, like the dashboard's
function curve(points) {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const at = points.map((_, i) => {
    const [a, b] = [slopes[i - 1] ?? slopes[i], slopes[i] ?? slopes[i - 1]];
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  return points.slice(1).reduce((path, [x, y], i) => {
    const [px, py] = points[i], third = (x - px) / 3;
    return `${path}C${[px + third, py + at[i] * third, x - third, y - at[i + 1] * third, x, y].map(n => n.toFixed(1)).join(' ')}`;
  }, `M${points[0].map(n => n.toFixed(1)).join(' ')}`);
}

function ticks(metric, max) {
  if (metric === 'followers') return [10000, 12000, 14000];
  const unit = 10 ** Math.floor(Math.log10(max / 4)), step = unit * [1, 2, 2.5, 5, 10].find(n => n * unit >= max / 4);
  const by = metric === 'engagement' ? step : Math.ceil(step);
  return Array.from({ length: Math.floor(max / by) + 1 }, (_, i) => i * by);
}

// Returns the chart as SVG, and what's needed to read a day from it. compare: also draw the 30 days before
export function chart(metric, width, height, compare = false) {
  const [first, second, before] = DATA[metric], both = first.map((v, i) => v + second[i]);
  const bars = metric === 'posts', old = compare ? before : null, right = width - 52, step = right / DAYS;
  const min = metric === 'followers' ? 10000 : 0, max = metric === 'followers' ? 14000 : Math.max(...old || bars ? both : [...first, ...second]);
  const x = i => bars ? step * (i + 0.5) : 1 + (right - 6) * i / (DAYS - 1), y = v => 8 + (height - 8) * (1 - (v - min) / (max - min));

  const line = (values, color, name, opacity = 1) => `<g class="${name}" opacity="${opacity}">
    <path class="line" pathLength="1" d="${curve(values.map((v, i) => [x(i), y(v)]))}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="${x(DAYS - 1)}" cy="${y(values.at(-1))}" r="4.5" fill="${color}"/></g>`;
  const column = (values, brand) => `<g class="brand-${brand}">${values.map((v, i) => {
    if (!v) return '';
    const from = brand ? first[i] : 0, top = y(from + v);
    return `<rect x="${x(i) - step * 0.36}" y="${top}" width="${step * 0.72}" height="${y(from) - top - 1.5}" rx="3" fill="${COLORS[brand]}"/>`;
  }).join('')}</g>`;
  const grid = bars ? '' : Array.from({ length: 6 }, (_, i) => `<path d="M${x(DAYS - 1 - i * 5)} 0V${height}" stroke="#eaeaea"/>`).join('');
  const labels = ticks(metric, max).map(t => `<text x="${right + 12}" y="${y(t) + 4}">${short(metric, t).replace('.0%', '%')}</text>`).join('');
  const drawn = [first, second].map((values, i) => bars ? column(values, i) : line(values, COLORS[i], `brand-${i}`, old ? 0.25 : 1)).join('');

  return {
    svg: `<svg viewBox="0 0 ${width} ${height + 28}" role="img" aria-label="${METRICS[metric].title}, by brand">${grid}${labels}
      <text y="${height + 22}">${day(0)}</text><text x="${right}" y="${height + 22}" text-anchor="end">${day(DAYS - 1)}</text>
      ${old ? line(old, BEFORE, 'before', 0.8) : ''}${drawn}${old ? line(both, '#1a1a1a', 'both') : ''}<g class="here"></g></svg>`,
    right, x,
    marker: i => bars ? '' : `<path d="M${x(i)} 0V${height}" stroke="#696969"/>${[first, second].map((values, b) => `<circle cx="${x(i)}" cy="${y(values[i])}" r="4.5" fill="${COLORS[b]}"/>`).join('')}`,
    reading(i) {
      const row = (name, value, kind) => `<dt class="${kind}">${name}</dt><dd>${short(metric, value)}</dd>`;
      return `<b>${day(i)}</b><dl>${row(BRANDS[0], first[i], 'brand-0')}${row(BRANDS[1], second[i], 'brand-1')}${
        metric === 'engagement' ? '' : row('Total', both[i], '')}${old ? row(THEN, old[i], 'before') : ''}</dl>`;
    },
  };
}

// The small line in the Brands table: the last 14 days
export function spark(brand) {
  const values = DATA.views[brand].slice(-14), min = Math.min(...values), max = Math.max(...values);
  return values.map((v, i) => `${(1 + 102 * i / 13).toFixed(1)},${(23 - 20 * (v - min) / (max - min)).toFixed(1)}`).join(' ');
}
