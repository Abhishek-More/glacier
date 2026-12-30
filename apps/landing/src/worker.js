// Answers the invite form. Cloudflare serves the pages itself and only runs this for addresses that aren't one.
// Requests go to INVITES_TO, set with `npx wrangler secret put INVITES_TO`. The site only uses Cloudflare Email Routing, which can
// only send to a verified address, so not to admin@.
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/invite') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Use POST', { status: 405, headers: { Allow: 'POST' } });

    const { success } = await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' });
    if (!success) return new Response('Too many requests', { status: 429 });

    const form = await request.formData().catch(() => null);
    const field = name => String(form?.get(name) ?? '').trim();
    const email = field('email'), channels = field('channels');
    if (email.length > 254 || !/^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) || channels.length > 1000) {
      return new Response('Check the form', { status: 400 });
    }
    // People can't see this field, so only a bot fills it in. It's told the request went through.
    if (field('website')) return new Response(null, { status: 204 });

    try {
      await env.EMAIL.send({
        to: env.INVITES_TO,
        from: { email: 'invites@glaciersocials.com', name: 'Glacier' },
        replyTo: email,
        subject: `Invite request from ${email}`,
        text: `Google account: ${email}\n\nChannels: ${channels || 'not given'}\n\nInvite them in Glacier under Settings. Glacier doesn’t email invites, so reply to this to let them know.`,
      });
    } catch (error) {
      console.error('Invite request not sent', error.code, error.message);
      return new Response('Not sent', { status: 502 });
    }
    return new Response(null, { status: 204 });
  },
};
