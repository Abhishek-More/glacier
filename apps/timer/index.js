// A free clock for Glacier on Vercel Hobby, whose own cron runs once a day. Docker installs don't need it.
export default {
  async scheduled(_event, env) {
    const response = await fetch(new URL('/cron/publish', env.GLACIER_URL), { headers: { Authorization: `Bearer ${env.CRON_SECRET}` } });
    // Throwing marks the run as failed in Cloudflare's dashboard.
    if (!response.ok) throw new Error(`Glacier answered ${response.status}`);
    await response.body?.cancel();
  },
};
