'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { platform } from '../../lib/format';
import { freshChannels, invalidatePostiz, postiz, POSTIZ_PUBLIC, PostizError, type Channel } from '../../lib/postiz';
import { requireWrite, writeDb } from '../../lib/studio';

const DB_ERROR = 'Could not update the channel. Check the dashboard database permissions and migrations.';
// Provider -> the only hosts its OAuth may start on. Anything else from Postiz is refused before the browser goes there.
const OAUTH: Record<string, RegExp> = {
  facebook: /(^|\.)facebook\.com$/,
  instagram: /(^|\.)facebook\.com$/,
  'instagram-standalone': /(^|\.)instagram\.com$/,
  youtube: /^accounts\.google\.com$/,
};

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value : '';
};
const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
// A local Postiz may answer as localhost while its URL says 127.0.0.1; any other host must match exactly.
const comparable = (url: URL) => (LOOPBACK.includes(url.hostname) ? `${url.protocol}//loopback:${url.port}` : url.origin);
const failed = (error: unknown) =>
  error instanceof PostizError ? error.message : 'Postiz did not respond. Try again in a minute.';

/** requireWrite as a form message: empty when allowed. */
async function denied() {
  try {
    await requireWrite();
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : 'Sign in to make changes.';
  }
}

/** The origin this action was posted from, when it matches Host and can safely receive the OAuth return. */
async function returnOrigin() {
  const h = await headers();
  const host = (h.get('x-forwarded-host') ?? h.get('host'))?.split(',')[0].trim();
  try {
    const url = new URL(h.get('origin') ?? '');
    const local = LOOPBACK.includes(url.hostname);
    if (url.host !== host || !(url.protocol === 'https:' || (local && url.protocol === 'http:'))) return null;
    return url.origin;
  } catch {
    return null;
  }
}

async function live(id: string): Promise<Channel | undefined> {
  return (await freshChannels()).find(c => c.id === id);
}

/** Starts a new connection on Postiz's connect page, which sends the browser back to /channels afterwards. */
export async function connect(_: string, form: FormData) {
  const refused = await denied();
  if (refused) return refused;
  const integration = text(form, 'integration');
  if (!Object.hasOwn(OAUTH, integration)) return 'Choose a platform to connect.';
  const origin = await returnOrigin();
  if (!origin) return 'Open the dashboard from its HTTPS address or localhost to connect accounts.';
  let url: string;
  try {
    // Without its app keys Postiz still builds a sign-in address, and the platform shows its own error page.
    const signIn = await postiz<{ url: string }>(`social/${integration}`);
    const app = new URL(signIn.url).searchParams.get('client_id');
    if (!app || app === 'undefined') {
      return integration === 'instagram-standalone'
        ? 'Signing in directly with Instagram is not set up. Choose Instagram via Facebook, or add INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET to Postiz.'
        : `${platform(integration).name} is not set up. Add its app ID and secret to Postiz first.`;
    }
    ({ url } = await postiz<{ url: string }>('integrations/connect', {
      method: 'POST',
      body: JSON.stringify({ integration, redirectUrl: `${origin}/channels?connected=1` }),
    }));
  } catch (error) {
    return failed(error);
  }
  try {
    if (comparable(new URL(url)) !== comparable(new URL(POSTIZ_PUBLIC!))) throw new Error();
  } catch {
    return 'Postiz returned a connect link on another address. Check FRONTEND_URL on the Postiz service.';
  }
  redirect(url);
}

/** Reauthorizes a live account in place. */
export async function reconnect(_: string, form: FormData) {
  const refused = await denied();
  if (refused) return refused;
  const id = text(form, 'id');
  let channel: Channel | undefined;
  try {
    channel = await live(id);
  } catch (error) {
    return failed(error);
  }
  if (!channel) return 'This account is no longer connected in Postiz.';
  const host = Object.hasOwn(OAUTH, channel.identifier) ? OAUTH[channel.identifier] : null;
  if (!host) return `Reauthorize ${platform(channel.identifier).name} accounts in Postiz.`;
  let url: string;
  try {
    ({ url } = await postiz<{ url: string }>(`social/${channel.identifier}?refresh=${encodeURIComponent(id)}`));
  } catch (error) {
    return failed(error);
  }
  try {
    const target = new URL(url);
    if (target.protocol !== 'https:' || !host.test(target.hostname)) throw new Error();
  } catch {
    return 'Postiz returned an unexpected sign-in address, so it was not opened.';
  }
  invalidatePostiz();
  redirect(url);
}

/** Deletes the account in Postiz, including its queued posts, and its brand mapping. */
export async function disconnect(_: string, form: FormData) {
  const refused = await denied();
  if (refused) return refused;
  const id = text(form, 'id');
  if (form.get('confirm') !== 'on') return 'Confirm that this deletes the account and its scheduled posts.';
  try {
    if (!(await live(id))) return 'This account is already disconnected.';
  } catch (error) {
    return failed(error);
  }
  // Assigned inside the transaction callback, so keep TS from narrowing it to the initial value.
  let step = 'database' as 'database' | 'postiz' | 'commit';
  try {
    // The mapping row stays locked while Postiz deletes, and only goes once Postiz confirmed.
    await writeDb().begin(async tx => {
      await tx`delete from channels where postiz_integration_id = ${id}`;
      step = 'postiz';
      await postiz(`integrations/${encodeURIComponent(id)}`, { method: 'DELETE' });
      step = 'commit';
    });
  } catch (error) {
    // A rejection definitely did not apply; anything else may have, so reread Postiz either way.
    if (step === 'database') return `${DB_ERROR} Nothing was disconnected.`;
    if (error instanceof PostizError) return error.message;
    invalidatePostiz();
    revalidatePath('/channels');
    return step === 'commit'
      ? 'Disconnected in Postiz. Remove the disconnected channel from the table.'
      : 'Postiz did not confirm the disconnect. Check the channel status before retrying.';
  }
  invalidatePostiz();
  revalidatePath('/channels');
  return '';
}

/** Only clean up a saved route if the live account really is gone. */
export async function forget(_: string, form: FormData) {
  const refused = await denied();
  if (refused) return refused;
  const id = text(form, 'id');
  try {
    if (await live(id)) return 'This channel is still connected.';
  } catch (error) {
    return failed(error);
  }
  try {
    await writeDb()`delete from channels where postiz_integration_id = ${id}`;
  } catch {
    return DB_ERROR;
  }
  revalidatePath('/channels');
  revalidatePath('/automation');
  return '';
}

/** Expire the shared cache once, after Postiz finishes OAuth, not while the user is signing in. */
export async function finishConnection() {
  if (!(await denied())) invalidatePostiz();
  redirect('/channels');
}
