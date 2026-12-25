import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireClaudeLogin } from '@glacier/claude';
import { CLOUD_PILOT_DAYS, PublicationPaused, scheduleVideo, slotOccupied, upload } from '@glacier/distributor';
import { directVideo } from '@glacier/generator/direct';
import { renderVideo } from '@glacier/generator/render';
import { EPISODES, Narration, Script } from '@glacier/generator/script';
import { meter, type Meter } from '@glacier/generator/usage';
import { checkVideo } from '@glacier/quality-checks';
import { writeScript } from '@glacier/scriptwriter';
import { storageReady } from '@glacier/storage';
import postgres from 'postgres';

import { astra } from './astra.ts';
import { cloudScript } from './cloud.ts';

const USAGE = 'Usage: pnpm pipeline [studio | listen | [cloud] retry <video-uuid> | cloud]';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LOCK = 0x676c6163; // 'glac': session advisory lock key shared by every pipeline run
const LEAD = 300; // seconds a slot must be ahead to start, resume or schedule a job (scheduleVideo enforces the same)
const OUT = fileURLToPath(new URL('../generator/out/', import.meta.url));

type Channel = { platform: string; postiz_integration_id: string };
type Job = {
  status: string; script: unknown; narration: unknown; rendered_at: Date | null; duration_seconds: number | null; artifact_dir: string | null;
  // Studio jobs (dashboard-selected drafts) have no niche slot: scheduled_at, in_schedule and ahead are null.
  qa_passed_at: Date | null; uploaded: boolean; scheduled_at: Date | null; submission_started_at: Date | null;
  tip_id: string; tip_slug: string; mistake: string; fix: string; why: string; source_url: string; visuals: string[];
  tip_status: string; same_niche: boolean; distributed: boolean; studio: boolean; approved: boolean;
  niche_id: string; niche_slug: string; voice: string; niche_status: string; in_schedule: boolean | null; ahead: boolean | null;
  cloud: boolean; pilot_slot: boolean;
};
type TipBrief = Pick<Job, 'tip_id' | 'niche_id' | 'niche_slug' | 'mistake' | 'fix' | 'why' | 'source_url' | 'visuals'>;
type ScriptRequest = TipBrief & Pick<Job, 'tip_slug' | 'tip_status' | 'niche_status'> & { id: string; brief: string };

class LockLost extends Error {}

const cloud = process.argv[2] === 'cloud';
const args = process.argv.slice(cloud ? 3 : 2);
const retryId = args[0] === 'retry' && args.length === 2 && UUID.test(args[1]) ? args[1] : undefined;
const studioOnly = args.length === 1 && args[0] === 'studio';
const listen = args.length === 1 && args[0] === 'listen';
const { DATABASE_URL, DATABASE_URL_UNPOOLED } = process.env;

if (args.length && !retryId && (cloud || (!studioOnly && !listen))) {
  console.error(USAGE);
  process.exitCode = 1;
} else if (!DATABASE_URL || !DATABASE_URL_UNPOOLED) {
  console.error('Set DATABASE_URL and DATABASE_URL_UNPOOLED in the repo-root .env');
  process.exitCode = 1;
} else if (listen) {
  // Hosted dashboard: subscribe on a direct session. Drain on connection/reconnection too,
  // since Postgres retains the queued rows but not notifications sent while disconnected.
  const listener = postgres(DATABASE_URL_UNPOOLED);
  let running = false;
  let pending = false;
  async function wake() {
    pending = true;
    if (running) return;
    running = true;
    while (pending) {
      pending = false;
      await run();
    }
    running = false;
  }
  await listener.listen('glacier_studio', wake, wake);
  console.log('Listening for studio requests');
} else {
  process.exitCode = await run();
}

async function run() {
  // Each pass releases its advisory lock by closing the direct session, even in listen mode.
  const sql = postgres(DATABASE_URL!, { onnotice: () => {} });
  const lock = postgres(DATABASE_URL_UNPOOLED!, { max: 1, idle_timeout: null, max_lifetime: null, onnotice: () => {} });
  try {
    return await main(sql, lock, retryId, studioOnly || listen);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  } finally {
    await Promise.all([sql.end(), lock.end()]);
  }
}

async function main(sql: postgres.Sql, lock: postgres.Sql, retryId: string | undefined, studioOnly: boolean) {
  const stageEntry = (name: string) => sql`jsonb_build_array(jsonb_build_object('name', ${name}::text, 'at', now()))`;
  const heartbeat = () => cloud ? undefined : sql`
    insert into generator_health (singleton, last_seen) values (true, now())
    on conflict (singleton) do update set last_seen = excluded.last_seen`;
  // publish_times are local to the niche. ponytail: read through to_jsonb because this checkout can run before migration 025
  // reaches the database; use n.time_zone once it has.
  const zone = sql`coalesce(to_jsonb(n)->>'time_zone', 'UTC')`;
  // Publish slots of every niche from its local today through `days` days ahead; works across midnight and clock changes.
  const slots = (days: number) => sql`
    niches n cross join unnest(n.publish_times) as p(t) cross join generate_series(0, ${days}::int) as d(day)
    cross join lateral (select (((now() at time zone ${zone})::date + d.day) + p.t) at time zone ${zone} as at) s`;

  async function assertLock() {
    const [{ held }] = await lock<{ held: boolean }[]>`
      select exists (select 1 from pg_locks where locktype = 'advisory' and granted and pid = pg_backend_pid()
        and classid = 0 and objid = ${LOCK} and objsubid = 1) as held`.catch(() => [{ held: false }]);
    // A reconnected session no longer holds the lock: stop, leave rows 'generating' for the next run to resume.
    if (!held) throw new LockLost('Lost the pipeline advisory lock; stopping so the next run can resume');
  }

  async function stage(id: string, name: string) {
    await heartbeat();
    const { count } = await sql`
      update videos set stage = ${name}, stages = stages || ${stageEntry(name)}, updated_at = now()
      where id = ${id} and status = 'generating'`;
    if (!count) throw new Error(`Video ${id} is no longer generating`);
  }

  async function load(id: string) {
    const [job] = await sql<Job[]>`
      select v.status, v.script, v.narration, v.rendered_at, v.duration_seconds, v.artifact_dir, v.qa_passed_at, v.scheduled_at,
        v.preview_url is not null as uploaded,
        v.submission_started_at, t.id as tip_id, t.slug as tip_slug, t.mistake, t.fix, t.why, t.source_url, t.visuals,
        t.status as tip_status, t.niche_id = n.id as same_niche, v.pipeline_niche_id is null as studio,
        -- A studio job may only use the exact draft the dashboard selected.
        coalesce(v.narration = r.narration and r.tip_id = v.tip_id, false) as approved,
        -- A handoff without posts counts too: it was cancelled, or it is older than the queue and may be live.
        exists (select 1 from videos o where o.tip_id = t.id and o.id <> v.id
          and (o.status in ('drafted', 'scheduled', 'published') or o.submission_started_at is not null)) as distributed,
        n.id as niche_id, n.slug as niche_slug, n.voice, n.status as niche_status,
        n.cloud_pilot_start is not null as cloud, n.slug in ('beauty', 'pickleball') and
          (v.scheduled_at at time zone 'utc')::date between n.cloud_pilot_start and n.cloud_pilot_start + ${CLOUD_PILOT_DAYS - 1}::int as pilot_slot,
        -- Compared as instants: a time skipped by a clock change still matches the slot it moved to.
        v.scheduled_at in (select ((v.scheduled_at at time zone ${zone})::date + p.t) at time zone ${zone} from unnest(n.publish_times) p(t)) as in_schedule,
        v.scheduled_at > now() + ${LEAD}::int * interval '1 second' as ahead
      from videos v join tips t on t.id = v.tip_id join niches n on n.id = coalesce(v.pipeline_niche_id, t.niche_id)
      left join script_requests r on r.video_id = v.id
      where v.id = ${id} and (v.pipeline_niche_id is not null or r.id is not null)`;
    if (!job) throw new Error(`Video ${id} is not an automated pipeline or studio job`);
    if (job.studio) return { job, channels: [] };
    const channels = await sql<Channel[]>`
      select platform, postiz_integration_id from channels
      where niche_id = ${job.niche_id} and automated and platform in ('youtube', 'instagram', 'facebook')
      order by platform, created_at`;
    return { job, channels };
  }

  // Why this job must not proceed, ignoring its status and slot.
  function problem(job: Job, channels: Channel[]) {
    // The handoff sets this together with the posts, so an unfinished job that has it is older than the queue.
    if (job.submission_started_at) return 'This video was already sent to its channels and may be live; check them before posting it again';
    if (job.niche_status !== 'active') return `Niche ${job.niche_slug} is ${job.niche_status}`;
    if (!job.studio && job.cloud !== cloud) return `Wrong worker for ${job.niche_slug}`;
    if (cloud && (job.studio || !job.pilot_slot)) return 'Outside the cloud pilot';
    if (!job.same_niche || (job.tip_status !== 'approved' && !(cloud && job.tip_status === 'draft'))) {
      return `Tip ${job.tip_slug} is no longer approved for ${job.niche_slug}`;
    }
    // Studio jobs never post, so neither earlier distribution nor channels matter; the saved draft must be untouched.
    if (job.studio) {
      if (!job.approved) return 'Narration no longer matches the selected studio draft';
      return;
    }
    if (job.distributed) return `Tip ${job.tip_slug} was already distributed by another video`;
    if (!channels.length) return `Niche ${job.niche_slug} needs a YouTube, Instagram or Facebook channel`;
  }

  // Credentials every new job needs; checked before a batch consumes fresh tips. Claude uses its own login.
  function missingCredentials(storage: boolean) {
    const env = process.env;
    const voice = env.VOICE_PROVIDER ?? 'local';
    const missing = storage && !storageReady() ? ['video storage (the CLOUDFLARE_ settings, or UPLOAD_DIRECTORY and MEDIA_URL)'] : [];
    if (voice === 'elevenlabs' && !env.ELEVENLABS_API_KEY?.trim()) missing.push('ELEVENLABS_API_KEY');
    if (voice !== 'local' && voice !== 'elevenlabs') missing.push('VOICE_PROVIDER (local or elevenlabs)');
    if (cloud && !env.OPENAI_API_KEY?.trim()) missing.push('OPENAI_API_KEY');
    if (cloud && (voice !== 'elevenlabs' || !env.ELEVENLABS_VOICE_ID?.trim())) missing.push('ElevenLabs voice');
    return missing;
  }

  function slotProblem(job: Job) {
    if (job.studio) return;
    if (!job.in_schedule) return `Slot ${job.scheduled_at?.toISOString()} is no longer in ${job.niche_slug} publish_times`;
    if (!job.ahead) return `Slot ${job.scheduled_at?.toISOString()} is too close or already passed`;
  }

  // Include unselected studio drafts; selected drafts already live on their video.
  async function previousScripts(niche: string) {
    const previous = await sql<{ narration: string | null }[]>`
      select (select string_agg(b.value->>'narration', ' ' order by b.ordinality)
        from jsonb_array_elements(d.body->'beats') with ordinality b) as narration
      from (
        select coalesce(v.script, v.narration) as body, v.created_at
        from videos v join tips t on t.id = v.tip_id where t.niche_id = ${niche}
        union all
        select r.narration, r.created_at
        from script_requests r join tips t on t.id = r.tip_id where t.niche_id = ${niche} and r.video_id is null
      ) d
      where jsonb_typeof(d.body->'beats') = 'array'
      order by d.created_at`;
    return previous.flatMap(row => row.narration ? [row.narration] : []);
  }

  async function writeNarration(tip: TipBrief, usage: Meter, brief?: string) {
    const products = await sql<{ name: string }[]>`
      select p.name from tip_products tp join products p on p.id = tp.product_id
      where tp.tip_id = ${tip.tip_id} order by p.name`;
    const narration = Narration.parse(await writeScript({
      niche: tip.niche_slug, mistake: tip.mistake, fix: tip.fix, why: tip.why, source_url: tip.source_url,
      visuals: tip.visuals, products: products.map(product => product.name),
    }, await previousScripts(tip.niche_id), brief, usage));
    if (narration.niche !== tip.niche_slug) throw new Error(`Narration is for ${narration.niche}, not ${tip.niche_slug}`);
    return narration;
  }

  // One dashboard draft. Never creates a video: the dashboard does that when the user picks a draft.
  async function writeRequest(request: ScriptRequest) {
    try {
      await assertLock();
      await heartbeat();
      if (request.niche_status !== 'active') throw new Error(`Niche ${request.niche_slug} is ${request.niche_status}`);
      if (request.tip_status !== 'approved') throw new Error(`Tip ${request.tip_slug} is no longer approved`);
      const { count } = await sql`
        update script_requests set started_at = now()
        where id = ${request.id} and narration is null and error is null and video_id is null`;
      if (!count) return true;
      console.log(`script request ${request.id}: ${request.niche_slug}/${request.tip_slug}`);
      // Draft usage links to its video later through script_requests.video_id.
      const narration = await writeNarration(request, meter(sql, { script_request_id: request.id }), request.brief.trim() || undefined);
      await assertLock();
      const { count: saved } = await sql`
        update script_requests set narration = ${sql.json(narration)}
        where id = ${request.id} and narration is null and error is null and video_id is null`;
      if (!saved) throw new Error(`Script request ${request.id} changed while scripting`);
      return true;
    } catch (error) {
      if (error instanceof LockLost) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`script request ${request.id} failed: ${message}`);
      await sql`update script_requests set error = ${message} where id = ${request.id} and narration is null and error is null`
        .catch(dbError => console.error(`script request ${request.id}: could not record failure: ${String(dbError)}`));
      return false;
    }
  }

  async function eligible(id: string) {
    const { job, channels } = await load(id);
    const why = job.status === 'generating' ? problem(job, channels) ?? slotProblem(job) : `Video is ${job.status}`;
    if (why) throw new Error(why);
    return { job, channels };
  }

  // One job end to end from whatever it already saved. Any failure marks only this row failed.
  async function runJob(id: string) {
    const usage = meter(sql, { video_id: id });
    try {
      await assertLock();
      const { job } = await eligible(id);
      console.log(`video ${id}: ${job.niche_slug}/${job.tip_slug} for ${job.scheduled_at?.toISOString() ?? 'the studio'}`);

      if (job.studio && !job.rendered_at) {
        const missing = missingCredentials(false);
        if (missing.length) throw new Error(`Set ${missing.join(', ')} on the worker before rendering`);
      }

      // A complete saved script needs neither model; a saved narration skips Claude, so an Astra failure never pays for writing twice.
      let script: Script;
      if (job.script) {
        script = Script.parse(job.script);
      } else if (cloud) {
        await stage(id, 'Research and direction (Astra)');
        script = await cloudScript(job, await previousScripts(job.niche_id), usage);
        await assertLock();
        const { count } = await sql`update videos set script = ${sql.json(script)}, updated_at = now()
          where id = ${id} and status = 'generating' and script is null and submission_started_at is null`;
        if (!count) throw new Error(`Video ${id} changed while scripting`);
      } else {
        let narration: Narration;
        if (job.narration) {
          narration = Narration.parse(job.narration);
          if (narration.niche !== job.niche_slug) throw new Error(`Saved narration is for ${narration.niche}, not ${job.niche_slug}`);
        } else {
          // Unreachable for studio jobs: problem() requires their selected narration, which is never rewritten.
          await stage(id, 'Scripting');
          narration = await writeNarration(job, usage);
          const { count } = await sql`
            update videos set narration = ${sql.json(narration)}, updated_at = now()
            where id = ${id} and status = 'generating' and script is null and narration is null and submission_started_at is null`;
          if (!count) throw new Error(`Video ${id} changed while scripting`);
        }
        await stage(id, 'Directing (Astra)');
        script = Script.parse(await directVideo(narration, job.visuals, usage));
        if (script.niche !== job.niche_slug) throw new Error(`Directed script is for ${script.niche}, not ${job.niche_slug}`);
        const { count } = await sql`
          update videos set script = ${sql.json(script)}, rendered_at = null, duration_seconds = null, artifact_dir = null,
            qa_passed_at = null, preview_url = null, updated_at = now()
          where id = ${id} and status = 'generating' and script is null and narration is not null
            and submission_started_at is null`;
        if (!count) throw new Error(`Video ${id} changed while directing`);
      }
      if (script.niche !== job.niche_slug) throw new Error(`Saved script is for ${script.niche}, not ${job.niche_slug}`);

      const dir = resolve(OUT, id);
      let video = { file: join(dir, 'video.mp4'), duration: job.duration_seconds ?? 0 };
      let qaPassed = job.qa_passed_at;
      // Checkpoints count only for a script saved before this run; a fresh script never reuses earlier output.
      const checkpoint = !!job.script && !!job.rendered_at && video.duration > 0 && !!job.artifact_dir && resolve(job.artifact_dir) === dir;
      if (job.script && qaPassed && job.uploaded) {
        // QA passed and the video is stored: scheduleVideo reuses it, so the local file is no longer needed.
        console.log(`video ${id}: reusing the stored video`);
      } else if (checkpoint && existsSync(video.file)) {
        console.log(`video ${id}: reusing ${video.file}`);
      } else {
        // A new file voids the render checkpoint and any QA verdict or upload of an earlier one.
        const { count } = await sql`
          update videos set rendered_at = null, duration_seconds = null, artifact_dir = null,
            qa_passed_at = null, preview_url = null, updated_at = now()
          where id = ${id} and status = 'generating' and submission_started_at is null`;
        if (!count) throw new Error(`Video ${id} changed before rendering`);
        qaPassed = null;
        await heartbeat();
        video = await renderVideo(sql, id, job.tip_slug, script, job.voice);
      }

      if (!qaPassed) {
        await stage(id, 'Quality check');
        await checkVideo(video.file, video.duration, usage, cloud
          ? (prompt, frames, schema) => astra(prompt, frames, schema, usage)
          : undefined);
        const { count } = await sql`
          update videos set qa_passed_at = now(), stage = 'QA passed', stages = stages || ${stageEntry('QA passed')}, updated_at = now()
          where id = ${id} and status = 'generating'`;
        if (!count) throw new Error(`Video ${id} changed during quality checks`);
      }

      // Studio jobs stop once QA passes: the user publishes them, never this pipeline.
      if (job.studio) {
        await assertLock();
        const { count } = await sql`
          update videos set status = 'rendered', updated_at = now()
          where id = ${id} and status = 'generating' and qa_passed_at is not null`;
        if (!count) throw new Error(`Video ${id} changed before it was marked rendered`);
        console.log(`video ${id}: rendered for the studio`);
        return true;
      }

      // Rendering took minutes: re-check the niche, tip, channels and slot right before posting.
      const { job: current, channels } = await eligible(id);
      await assertLock();
      await heartbeat();
      // videos_pipeline_slot_check guarantees a slot on automated rows. The niche's approval mode, brand copy
      // and the publication pause are read under lock inside scheduleVideo.
      if (cloud && await slotOccupied(sql, current.scheduled_at!, channels.map(c => c.postiz_integration_id))) {
        throw new Error(`Another post already occupies this ${current.niche_slug} slot`);
      }
      const status = await scheduleVideo(sql, id, video.file, script.title, script.caption, channels, current.scheduled_at!, cloud);
      console.log(`video ${id}: ${status === 'drafted' ? 'drafted for approval at' : 'scheduled for'} ${current.scheduled_at!.toISOString()}`);
      return true;
    } catch (error) {
      if (error instanceof LockLost) throw error;
      // Held, not failed: the row stays 'generating' with its QA verdict and upload, and resumes on a later run.
      if (error instanceof PublicationPaused) {
        console.log(`video ${id}: ${error.message}`);
        return true;
      }
      const message = error instanceof Error ? error.message : String(error);
      console.error(`video ${id} failed: ${message}`);
      // Stage stays at the step that failed. Never retried automatically: paid steps may have run.
      await sql`update videos set status = 'failed', error = ${message}, updated_at = now() where id = ${id} and status = 'generating'`
        .catch(dbError => console.error(`video ${id}: could not record failure: ${String(dbError)}`));
      return false;
    }
  }

  async function retry(id: string) {
    const { job, channels } = await load(id);
    const why = job.status === 'failed' ? problem(job, channels) : `Video ${id} is ${job.status}; only failed pipeline jobs can be retried`;
    if (why) throw new Error(why);
    // Studio jobs keep their null slot, so a retry renders again and never schedules.
    let at = job.scheduled_at;
    if (slotProblem(job)) {
      if (cloud) throw new Error('Only retry an upcoming slot in the pilot schedule');
      const [slot] = await sql<{ at: Date }[]>`
        select s.at from ${slots(7)}
        where n.id = ${job.niche_id} and s.at > now() + ${LEAD}::int * interval '1 second'
          and not exists (select 1 from videos v where v.pipeline_niche_id = n.id and v.scheduled_at = s.at)
        order by s.at limit 1`;
      if (!slot) throw new Error(`No free ${job.niche_slug} publish slot in the next 7 days`);
      at = slot.at;
    }
    const { count } = await sql`
      update videos set status = 'generating', error = null, scheduled_at = ${at}, stage = 'Retry',
        stages = stages || ${stageEntry('Retry')}, updated_at = now()
      where id = ${id} and status = 'failed' and submission_started_at is null`;
    if (!count) throw new Error(`Video ${id} changed concurrently`);
    console.log(`video ${id}: retrying for ${at?.toISOString() ?? 'the studio'}`);
    return runJob(id);
  }

  // Dashboard preview request: stores a manual rendered video's own file and saves its address in preview_url.
  // Never posts. Every outcome clears the request; failures set preview_error.
  async function preview(id: string) {
    const token = randomUUID();
    try {
      await assertLock();
      await heartbeat();
      // The distribution lease keeps a concurrent `pnpm draft` of this row from uploading too; a leased row waits a run.
      const [row] = await sql<{ status: string; manual: boolean; artifact_dir: string | null; uploaded: boolean }[]>`
        update videos set distribution_lease = ${token}, distribution_lease_until = now() + interval '10 minutes'
        where id = ${id} and preview_requested_at is not null and not coalesce(distribution_lease_until > now(), false)
        returning status, pipeline_niche_id is null as manual, artifact_dir,
          preview_url is not null as uploaded`;
      if (!row) return true;
      if (!row.uploaded) {
        if (!row.manual || row.status !== 'rendered') throw new Error(`Only rendered manual videos get previews; this one is ${row.manual ? row.status : 'automated'}`);
        // Only the canonical apps/generator/out/<id>/video.mp4, never a path taken from the row or through a symlink.
        const root = await realpath(OUT).catch(() => null);
        const file = root && join(root, id, 'video.mp4');
        if (!file || !row.artifact_dir || resolve(row.artifact_dir) !== resolve(OUT, id) || await realpath(file).catch(() => null) !== file) {
          throw new Error(`Rendered file apps/generator/out/${id}/video.mp4 is missing on the Mac mini; re-render the video, then request the preview again`);
        }
        console.log(`video ${id}: uploading preview`);
        const url = await upload(file);
        const { count } = await sql`
          update videos set preview_url = ${url}, updated_at = now()
          where id = ${id} and distribution_lease = ${token}`;
        if (!count) throw new Error(`Video ${id} changed while uploading its preview`);
      }
      await sql`
        update videos set preview_requested_at = null, preview_error = null,
          distribution_lease = null, distribution_lease_until = null, updated_at = now()
        where id = ${id} and distribution_lease = ${token}`;
      return true;
    } catch (error) {
      // A lost lock leaves the request (and an expiring lease) for the next run.
      if (error instanceof LockLost) throw error;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`video ${id} preview failed: ${message}`);
      await sql`
        update videos set preview_requested_at = null, preview_error = ${message},
          distribution_lease = null, distribution_lease_until = null, updated_at = now()
        where id = ${id} and distribution_lease = ${token}`
        .catch(dbError => console.error(`video ${id}: could not record preview failure: ${String(dbError)}`));
      return false;
    }
  }

  // Dashboard work: queued script requests, previews, then selected videos. We hold the lock, so started or 'generating'
  // ones belong to a run that died. Passes repeat until nothing new turns up, so work queued during a render
  // doesn't wait for the next run; `seen` stops a row whose failure couldn't be recorded from looping.
  async function studio() {
    let ok = true;
    const seen = new Set<string>();
    for (;;) {
      const requests = (await sql<ScriptRequest[]>`
        select r.id, r.brief, t.id as tip_id, t.slug as tip_slug, t.mistake, t.fix, t.why, t.source_url, t.visuals,
          t.status as tip_status, n.id as niche_id, n.slug as niche_slug, n.status as niche_status
        from script_requests r join tips t on t.id = r.tip_id join niches n on n.id = t.niche_id
        where r.narration is null and r.error is null and r.video_id is null
        order by r.created_at`).filter(row => !seen.has(row.id));
      // Only videos the dashboard created from a selected draft; CLI previews have no request.
      const videos = (await sql<{ id: string }[]>`
        select v.id from videos v join script_requests r on r.video_id = v.id
        where v.status = 'generating' and v.pipeline_niche_id is null
        order by v.created_at`).filter(row => !seen.has(row.id));
      const previews = (await sql<{ id: string }[]>`
        select id from videos where preview_requested_at is not null
        order by preview_requested_at`).filter(row => !seen.has(`preview:${row.id}`));
      if (!requests.length && !videos.length && !previews.length) return ok;
      for (const request of requests) {
        seen.add(request.id);
        ok = await writeRequest(request) && ok;
      }
      for (const { id } of previews) {
        seen.add(`preview:${id}`);
        ok = await preview(id) && ok;
      }
      for (const { id } of videos) {
        seen.add(id);
        ok = await runJob(id) && ok;
      }
    }
  }

  // A click can arrive just after the active worker's last queue scan. Wait for its
  // session to release the lock, then recheck; timers and manual retries still skip.
  if (studioOnly) {
    await lock`select pg_advisory_lock(${LOCK})`;
  } else {
    const [{ locked }] = await lock<{ locked: boolean }[]>`select pg_try_advisory_lock(${LOCK}) as locked`;
    if (!locked) {
      console.log('Another pipeline run holds the lock');
      return retryId ? 1 : 0;
    }
  }
  await heartbeat();
  if (cloud) {
    const missing = missingCredentials(true);
    if (missing.length) throw new Error(`Cloud rendering requires ${missing.join(', ')}`);
  }
  if (retryId) return await retry(retryId) ? 0 : 1;
  if (studioOnly) return await studio() ? 0 : 1;
  // Studio work runs after every automated batch, slots or not.
  const automated = await automate();
  if (cloud) return automated ? 0 : 1;
  return await studio() && automated ? 0 : 1;

  async function automate() {
    let ok = true;
    // We hold the lock, so every automated 'generating' row belongs to a run that died or was held by a pause.
    const interrupted = await sql<{ id: string }[]>`
      select v.id from videos v join niches n on n.id = v.pipeline_niche_id
      where v.status = 'generating' and (n.cloud_pilot_start is not null) = ${cloud} order by v.scheduled_at`;
    for (const { id } of interrupted) {
      console.log(`video ${id}: resuming interrupted job`);
      ok = await runJob(id) && ok;
      if (cloud) return ok;
    }

    // Videos are only made for the operator's own workspace. Paused: start nothing new (no tips consumed); resumed jobs above
    // hold at their handoff.
    const [{ paused }] = await sql<{ paused: boolean }[]>`
      select coalesce((select p.paused from publication_control p join workspaces w on w.id = p.workspace_id where w.studio), false) as paused`;
    if (paused) {
      console.log('Publication is paused; no new slots started');
      return ok;
    }
    const open = await sql<{ niche_id: string; slug: string; at: Date }[]>`
      select distinct n.id as niche_id, n.slug, s.at from ${slots(1)}
      where n.status = 'active' and n.workspace_id = (select id from workspaces where studio)
        and (n.cloud_pilot_start is not null) = ${cloud}
        and s.at between now() + ${LEAD}::int * interval '1 second' and now() + ${cloud ? 20 : 1}::int * interval '1 hour'
        ${cloud ? sql`and n.slug in ('beauty', 'pickleball')
          and (s.at at time zone 'utc')::date between n.cloud_pilot_start and n.cloud_pilot_start + ${CLOUD_PILOT_DAYS - 1}::int
          and not exists (select 1 from videos v join tips t on t.id = v.tip_id where t.niche_id = n.id
            and v.scheduled_at = s.at and (v.status in ('drafted','scheduled','published') or v.submission_started_at is not null))
          and (select count(*) from videos v where v.pipeline_niche_id = n.id and
            (v.scheduled_at at time zone 'utc')::date = (s.at at time zone 'utc')::date) < 3` : sql``}
        and exists (select 1 from channels c
          where c.niche_id = n.id and c.automated and c.platform in ('youtube', 'instagram', 'facebook'))
        and not exists (select 1 from videos v where v.pipeline_niche_id = n.id and v.scheduled_at = s.at)
      order by s.at, n.slug`;
    // Only a batch with open slots consumes tips; an idle batch needs neither credentials nor a Claude login.
    if (!open.length) return ok;
    const missing = missingCredentials(true);
    if (missing.length) {
      console.error(`Set ${missing.join(', ')} before the pipeline starts ${open.length} open slot(s); no tips consumed`);
      return false;
    }
    if (!cloud) await requireClaudeLogin();
    for (const slot of open) {
      const when = slot.at.toISOString();
      try {
        if (slot.at.getTime() - Date.now() < LEAD * 1000) {
          console.warn(`${slot.slug} ${when}: slot came too close while earlier jobs ran; skipping`);
          continue;
        }
        if (cloud) {
          const routes = await sql<Channel[]>`select platform, postiz_integration_id from channels where niche_id = ${slot.niche_id} and automated`;
          if (await slotOccupied(sql, slot.at, routes.map(c => c.postiz_integration_id))) {
            console.log(`${slot.slug} ${when}: another post already occupies this slot`);
            continue;
          }
        }
        // A cloud topic needs an existing illustration set or a full court storyboard.
        const artwork = slot.slug === 'pickleball'
          ? sql`cardinality(t.visuals) = 6`
          : sql`t.slug = any(${EPISODES}::text[]) and t.slug not in ('antiperspirant-timing','moisturizer-timing')`;
        // Never used by an automated job and never handed off by hand, even if its posts are gone now
        // (one older than the queue may be live). Manual previews don't count.
        const [job] = await sql<{ id: string }[]>`
          insert into videos (tip_id, status, pipeline_niche_id, scheduled_at, stage, stages)
          select t.id, 'generating', ${slot.niche_id}, ${slot.at}, 'Queued', ${stageEntry('Queued')}
          from tips t
          where t.niche_id = ${slot.niche_id} and ${cloud
            ? sql`t.status in ('draft','approved') and ${artwork}`
            : sql`t.status = 'approved'`}
            and not exists (select 1 from videos v where v.tip_id = t.id
              and (v.pipeline_niche_id is not null or v.status in ('drafted', 'scheduled', 'published')
                or v.submission_started_at is not null))
          order by t.created_at, ${cloud ? sql`t.slug` : sql`t.id`} limit 1
          on conflict do nothing
          returning id`;
        if (!job) {
          console.warn(`${slot.slug} ${when}: no fresh eligible tip; skipping.`);
          continue;
        }
        ok = await runJob(job.id) && ok;
        if (cloud) return ok;
      } catch (error) {
        if (error instanceof LockLost) throw error;
        console.error(`${slot.slug} ${when}: ${error instanceof Error ? error.message : String(error)}`);
        ok = false;
      }
    }
    return ok;
  }
}
