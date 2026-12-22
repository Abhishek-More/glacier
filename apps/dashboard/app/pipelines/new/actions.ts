'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { closeSession, requireWrite, STUDIO, wakeStudio, writeDb } from '../../../lib/studio';

// Site-wide session action; the sidebar footer and the composer share it.
// The login page sits outside proxy.ts; going to Google directly would sign the browser straight back in.
export async function lockStudio() { await closeSession(); redirect('/auth/login?signedOut=1'); }

async function change(form: FormData, operation: 'write' | 'rewrite' | 'render' | 'retry') {
  try { await requireWrite(); } catch (error) { return (error as Error).message; }
  const sql = writeDb();
  const id = form.get(operation === 'write' ? 'tipId' : 'id');
  if (typeof id !== 'string' || !z.uuid().safeParse(id).success) return 'Choose a valid topic or script.';
  const brief = form.get('brief') ?? '';
  if (typeof brief !== 'string' || brief.length > 500) return 'Keep the brief to 500 characters.';
  const approved = sql`select t.id from tips t join niches n on n.id = t.niche_id where t.status = 'approved' and n.status = 'active'`;
  const queued = sql`jsonb_build_array(jsonb_build_object('name', 'Queued', 'at', now()))`;
  // NOTIFY is delivered on commit only, and RETURNING skips rejected/duplicate requests.
  const wake = sql`returning pg_notify('glacier_studio', '')`;
  let count: number;
  try {
    switch (operation) {
      case 'write':
        ({ count } = await sql`insert into script_requests (tip_id, brief)
          select id, ${brief.trim()} from (${approved}) tips where id = ${id} ${wake}`);
        break;
      case 'rewrite':
        ({ count } = await sql`update script_requests set started_at = null, error = null
          where id = ${id} and tip_id in (${approved}) and error is not null and narration is null and video_id is null ${wake}`);
        break;
      case 'render':
        // Recheck the selection under a row lock: two tabs can only enqueue one copy of the reviewed words.
        ({ count } = await sql`with selected as (
            select id, tip_id, narration from script_requests where id = ${id} and tip_id in (${approved})
              and narration is not null and video_id is null for update
          ), created as (
            insert into videos (tip_id, narration, status, stage, stages)
            select tip_id, narration, 'generating', 'Queued', ${queued} from selected returning id
          ) update script_requests set video_id = created.id from created where script_requests.id = ${id} ${wake}`);
        break;
      case 'retry':
        ({ count } = await sql`update videos v set status = 'generating', stage = 'Queued', stages = v.stages || ${queued},
            error = null, updated_at = now() from script_requests r
          where r.id = ${id} and r.video_id = v.id and r.tip_id = v.tip_id and r.tip_id in (${approved})
            and v.status = 'failed' and v.pipeline_niche_id is null and v.scheduled_at is null and v.submission_started_at is null ${wake}`);
    }
  } catch {
    return 'Could not queue this request. Check the dashboard database permissions and migrations.';
  }
  revalidatePath(STUDIO);
  if (!count) return 'This request changed or the topic is no longer available. Check its current status.';
  try { await wakeStudio(); } catch {
    return 'Queued, but the local worker could not start. Run pnpm pipeline studio on the Mac mini.';
  }
  return '';
}

export async function createScript(_: string, form: FormData) { return change(form, 'write'); }
export async function retryScript(_: string, form: FormData) { return change(form, 'rewrite'); }
export async function generateVideo(_: string, form: FormData) { return change(form, 'render'); }
export async function retryVideo(_: string, form: FormData) { return change(form, 'retry'); }
