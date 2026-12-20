import 'server-only';
import type postgres from 'postgres';
import { z } from 'zod';
import { platform } from './format';
import { freshChannels, PostizError } from './postiz';

const brand = z.union([z.uuid(), z.literal('')]);
const mapping = z.object({ id: z.string().min(1), niche: brand, current: brand });

/** Resolve the provider before opening a transaction. Both editors check write access first. */
export async function planAssignment(form: FormData) {
  const parsed = mapping.safeParse(Object.fromEntries(form));
  if (!parsed.success) return 'Choose a valid channel and brand.';
  const { id, niche, current } = parsed.data;
  const automated = form.get('automated') === 'on';
  if (!niche) {
    // A stale mapping must be removable even after its account disappears from Postiz.
    return async (tx: postgres.TransactionSql) => {
      if (!current) return '';
      const { count } = await tx`delete from channels where postiz_integration_id = ${id} and niche_id = ${current}`;
      return count ? '' : 'This mapping changed in the meantime. Reload and try again.';
    };
  }
  if (current && niche !== current && form.get('move') !== 'on') return 'Confirm moving this account to another brand.';
  let channel;
  try {
    channel = (await freshChannels()).find(c => c.id === id);
  } catch (error) {
    return error instanceof PostizError ? error.message : 'Postiz did not respond. Try again in a minute.';
  }
  if (!channel) return 'This account is no longer connected in Postiz. Refresh the inventory.';
  const key = platform(channel.identifier).key;
  if (!['youtube', 'instagram', 'facebook', 'tiktok'].includes(key)) return 'Only YouTube, Instagram, Facebook and TikTok accounts can belong to a brand.';
  if (automated && channel.disabled) return 'Enable this account in Postiz before automating it.';
  return async (tx: postgres.TransactionSql) => {
    const { count } = current
      ? await tx`update channels set niche_id = ${niche}, platform = ${key}, automated = ${automated}
          where postiz_integration_id = ${id} and niche_id = ${current}`
      : await tx`insert into channels (niche_id, platform, postiz_integration_id, automated)
          select id, ${key}, ${id}, ${automated} from niches where id = ${niche}
          on conflict (postiz_integration_id) do nothing`;
    return count ? '' : 'This account or brand changed in the meantime. Reload and try again.';
  };
}
