// Opens a deployed dashboard as a visitor would and fails if something is broken: node scripts/check-live.mjs https://...
// It only reads. VERCEL_BYPASS lets it open a version that isn't public yet.
const origin = new URL(process.argv[2]).origin, { VERCEL_BYPASS } = process.env;
const open = (path, init = {}) => fetch(origin + path, {
  redirect: 'manual', signal: AbortSignal.timeout(30_000), ...init, headers: { ...(VERCEL_BYPASS && { 'x-vercel-protection-bypass': VERCEL_BYPASS }), ...init.headers },
});

const CHECKS = {
  // The demo comes from the database, so its brands only show when that works.
  ...Object.fromEntries(['/', '/publishing', '/brands', '/comments', '/analytics', '/videos', '/costs', '/settings'].map(path => [`${path} opens`, async () => {
    const response = await open(path), text = await response.text();
    if (response.status !== 200) return `answered ${response.status}`;
    if (!text.includes('Real videos, sample numbers.')) return 'doesn’t show the demo';
    if (path === '/brands' && !text.includes('Crux Lab')) return 'doesn’t show the demo’s brands';
    // How React marks a part of the page that failed on the server.
    if (/\$RX\("/.test(text)) return 'has a part that broke';
  }])),
  'signing in leads to Google': async () => {
    const response = await open('/auth/google'), to = response.headers.get('location') ?? '';
    // Signing in only works at the public address, so a version that isn't there yet sends people to it.
    if (VERCEL_BYPASS && to.endsWith('/auth/google')) return;
    if (!to.startsWith('https://accounts.google.com/')) return `answered ${response.status} and led to ${to || 'nowhere'}`;
  },
  'the timer is set up, and closed to strangers': async () => {
    const { status } = await open('/cron/publish');
    if (status !== 401) return `answered ${status} instead of 401`;
  },
  'AI apps are asked to sign in': async () => {
    const { status } = await open('/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    if (status !== 401) return `answered ${status} instead of 401`;
  },
  'visitors can’t change anything': async () => {
    const { status } = await open('/publishing/new/upload', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{}' });
    if (status !== 401) return `answered ${status} instead of 401`;
  },
};

let failed = false;
for (const [name, check] of Object.entries(CHECKS)) {
  let problem;
  // Once more before giving up: the database may have been asleep, or the connection dropped.
  for (let tries = 0; tries < 2; tries++) {
    problem = await check().catch(error => error.message);
    if (!problem) break;
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  console.log(problem ? `✗ ${name}: ${problem}` : `✓ ${name}`);
  failed ||= !!problem;
}
process.exit(failed ? 1 : 0);
