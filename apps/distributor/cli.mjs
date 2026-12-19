import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';

function settings(provider, title) {
  const ai = { __type: provider, made_with_ai: true };
  switch (provider) {
    case 'youtube':
      return { ...ai, title, type: 'public', selfDeclaredMadeForKids: 'no' };
    case 'facebook':
      return { ...ai, title, post_type: 'post' };
    case 'instagram':
    case 'instagram-standalone':
      return { ...ai, post_type: 'post' };
    case 'tiktok':
      return {
        __type: provider, content_posting_method: 'UPLOAD', privacy_level: 'SELF_ONLY',
        duet: false, stitch: false, comment: false, autoAddMusic: 'no',
        brand_content_toggle: false, brand_organic_toggle: false,
      };
    default:
      throw new Error(`Unsupported channel: ${provider}`);
  }
}

async function postiz(endpoint, body) {
  const { POSTIZ_URL, POSTIZ_API_KEY } = process.env;
  if (!POSTIZ_API_KEY || !POSTIZ_URL) throw new Error('Set POSTIZ_URL and POSTIZ_API_KEY in .env');
  const url = new URL(POSTIZ_URL);
  const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.href !== `${url.origin}/`) {
    throw new Error('POSTIZ_URL must be an HTTPS origin');
  }

  const headers = { Authorization: POSTIZ_API_KEY };
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(`${url.origin}/api/public/v1/${endpoint}`, {
    method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Postiz ${endpoint} failed (${response.status})`);
  return response.json();
}

async function main() {
  const [command, file, title, caption, ...channelIds] = process.argv.slice(2);
  if (command === 'channels') return postiz('integrations');
  if (command !== 'draft' || !file?.toLowerCase().endsWith('.mp4') || !title?.trim() ||
      title.length > 100 || !caption?.trim() || !channelIds.length || channelIds.some(id => !id.trim()) ||
      new Set(channelIds).size !== channelIds.length) {
    throw new Error('Usage: pnpm draft video.mp4 "Title" "Caption" channelId [channelId ...]');
  }

  const channels = await postiz('integrations');
  const posts = channelIds.map(id => {
    const channel = channels.find(channel => channel.id === id);
    if (!channel || channel.disabled) throw new Error(`Unknown or disabled channel: ${id}`);
    return { integration: { id }, settings: settings(channel.identifier, title) };
  });

  const form = new FormData();
  form.set('file', await openAsBlob(file, { type: 'video/mp4' }), basename(file));
  const { id, path } = await postiz('upload', form);
  if (!id || !path?.toLowerCase().endsWith('.mp4')) throw new Error('Postiz did not return an MP4');
  const content = `I earn commissions from qualifying purchases. AI-generated voice.\n\n${caption}`;
  const value = [{ content, image: [{ id, path }] }];
  const drafts = await postiz('posts', {
    type: 'draft', date: new Date().toISOString(), shortLink: false, tags: [],
    posts: posts.map(post => ({ ...post, value })),
  });
  if (!Array.isArray(drafts) || !channelIds.every(id => drafts.some(d => d.integration === id && d.postId))) {
    throw new Error('Not all drafts confirmed. Check Postiz before retrying.');
  }
  return drafts;
}

try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
