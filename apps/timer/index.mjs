// Glacier's clock. A free Cloudflare Worker for Vercel Hobby, whose own cron runs once a day; Docker installs run docker.mjs instead.
export default {
  async scheduled({ scheduledTime }, { GLACIER_URL, CRON_SECRET }) {
    if (!GLACIER_URL) throw new Error('Set GLACIER_URL to the address of your dashboard.');
    const minute = new Date(scheduledTime).getUTCMinutes();
    const run = async job => {
      const response = await fetch(new URL(`/cron/${job}`, GLACIER_URL), { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
      if (!response.ok) throw new Error(`${job}: Glacier answered ${response.status}`);
      const result = await response.json();
      // Older dashboards may report a failed maintenance run in a successful HTTP response.
      if (result?.ok === false) throw new Error(`${job}: Glacier reported a failed job`);
      return result;
    };
    const publish = run('publish');
    const results = await Promise.allSettled([
      publish,
      // Every 15 minutes, and right after a post goes out, so its first comment doesn't wait.
      publish.catch(() => ({})).then(({ published }) => published || minute % 15 === 0 ? run('comments') : null),
      minute % 10 === 5 && run('analytics'),
      minute === 17 && run('costs'),
    ]);
    // Throwing marks the run as failed in Cloudflare's dashboard.
    const failed = results.filter(result => result.status === 'rejected');
    if (failed.length) throw new Error(failed.map(result => result.reason.message).join('; '));
  },
};
