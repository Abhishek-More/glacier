# glacier

Automated short-form video business: generate niche videos with AI, publish them to YouTube Shorts, Instagram Reels and Facebook Reels, and earn affiliate commission (Amazon first) on products shown in them. TikTok is deferred (see [Scale target and platform limits](#scale-target-and-platform-limits)). One dashboard will manage every account as the number of channels and niches grows.

Status: **bouldering** is the launch niche. The [automated pipeline](#automated-pipeline) runs on the Mac mini every 15 minutes: for each publish time a niche opts into, it picks a fresh approved tip, writes the narration with Claude, has GPT-6.3 Astra pick the renderer's shots, narrates and renders it, checks the MP4, and schedules it in Postiz on the brand's automated accounts (or saves drafts for approval). The [dashboard](#dashboard) connects accounts, sets each brand's schedule and captions, composes manual posts and manages the Postiz calendar. The [generator](#generator) still renders hand-written scripts, and the [distributor](#hosting-the-distributor) can still draft them in Postiz from the command line.

## Business model

- One brand per niche, cross-posted to YouTube, Instagram and Facebook.
- End goal: 20 to 30 brands, each posting 3 times a day. Every brand targets a different niche, and every video is unique.
- Each video recommends a product. Money comes from affiliate links, not ad revenue.
- First audience: indoor climbers and boulderers. Start with practical tips that naturally feature gear like chalk bags, brushes and chalk balls. Golf is paused, not deleted.
- Market: US.

### Affiliate links per platform

| Platform | How links work | Requirement |
|---|---|---|
| Instagram Reels | Native Amazon product links on the reel (launched Nov 16, 2026) | US, professional account, >1,000 followers, Amazon Influencer account |
| Facebook Reels | Native affiliate product banner | US, Page or professional profile, >1,000 followers |
| YouTube Shorts | YouTube Shopping product tags. URLs in Shorts descriptions and comments are not clickable | YouTube Partner Program + Shopping affiliate program |
| TikTok (deferred) | One website link on the profile | 1,000 followers or a verified business account |

Amazon Associates:

- Pays 3% on sports and outdoors products.
- Attributes a sale only if the item goes into the cart within 24 hours of the click.
- Needs 3 qualifying sales within 180 days of signing up, and social accounts usually need 500+ organic followers.
- Allows [100 tracking IDs per account](https://affiliate-program.amazon.com/help/node/topic/GJDYPQZK6E37RLPU). Use one per brand to see which brands earn.
- Facebook can link [only one Page or professional profile per Amazon account](https://www.facebook.com/business/help/1992786667924029) for native product links. Other Pages need another approach (open question).

Direct brand affiliate programs often pay 10 to 30%, so consider them alongside Amazon.

Disclose affiliate relationships in the video and near the link. Each Amazon Associates account must also show: "As an Amazon Associate I earn from qualifying purchases." Glacier does not automatically request an AI label on Facebook or YouTube. Review disclosures before publishing: [Facebook](https://www.facebook.com/help/7434563519957988) requires a label for realistic AI audio, and [YouTube](https://support.google.com/youtube/answer/14328491) requires disclosure of realistic synthetic content.

## Reference videos

These are what "good" looks like:

| Video | Views | Style |
|---|---:|---|
| [EasyExplain: traffic gaps](https://www.youtube.com/shorts/T3bsnKtiqDw) | 4.6M | Low-poly 3D, highlight rings, word-by-word captions, myth-busting with cited studies |
| [rafeh3d: Senna](https://www.youtube.com/shorts/LxXjgEPVK4M) | 1.1M | Low-poly 3D, second-person true story, reveal at the end |
| [Mildly Elsewhere: snowplow](https://www.youtube.com/shorts/PQ9mKgAzHgo) | 955K | Realistic 3D, story, then "wait, how?", then the explanation |
| [Play Tactix](https://www.facebook.com/playtactix/) | 18.7K followers | Pickleball. 3D court, simple player figures, ball arcs, ✗/✓ labels, "one mistake, one fix", ends on a product card with an Amazon affiliate link (Facebook affiliate partnerships) |

Finding: these are **not** made with AI video models (Veo, Sora, Kling). They are 3D scenes animated by software, with narration and captions on top. That is cheaper, consistent from video to video, factually controllable, and runs locally.

## Decisions so far

- **Visual style:** 3D, rendered by software. The camera angle and look are fixed per channel.
- **Length:** 30 to 60 seconds, which is about 75 to 150 words of narration.
- **Narration:** second person across all niches. Address the viewer as “you” in the opening beat and throughout the story, not just in the caption.
- **Fully AI-generated:** no filming, and no human voice.
- **Hosting:** the Mac mini generates videos and schedules them directly in Postiz on Railway. Staying on Railway for now (about $29 a month) even though Hetzner would cost about $6.40; see [Hosting cost and moving later](#hosting-cost-and-moving-later).
- **Media storage:** Cloudflare R2 (details in [Media storage](#media-storage-cloudflare-r2)).
- **Glacier database:** Neon Postgres, free plan, signed up at Neon directly rather than through Vercel. All niche data lives here: niches, channels, tips, products, and video records. Postiz and Temporal keep their own Postgres on Railway (details in [Glacier database](#glacier-database-neon)).
- **Platforms:** YouTube, Instagram and Facebook. TikTok is deferred.
- **Voice:** ElevenLabs George for previews, local Kokoro Fenrir without cloud credentials. [Switch narrators](#voice-text-to-speech) without changing the renderer. Regenerate free-plan previews on a commercially licensed plan before monetizing.
- **Distribution:** self-host [Postiz](https://github.com/gitroomhq/postiz-app) instead of paying per channel or building a scheduler. Postiz stores account connections and posts, publishes them and collects analytics. Day-to-day work happens in the Glacier dashboard through Postiz's public API. Use the upstream image, not a fork.
- **Repo:** pnpm workspaces + Turborepo; `apps/*` and `packages/*`.

## Pipeline

```mermaid
flowchart TD
    L[launchd timer on the Mac mini<br/>pnpm pipeline every 15 minutes] --> O[Slot picker<br/>niche publish times 5 to 60 minutes ahead, UTC]
    O --> T[Topic picker<br/>one fresh approved tip per slot]
    T --> S[Scriptwriter<br/>Claude: hook, beat narration, caption; near-duplicate check]
    S --> G[Director<br/>GPT-6.3 Astra via codex exec: shots and optional labels for the renderer]
    G --> V[Voiceover<br/>Kokoro or ElevenLabs, word timings from the provider]
    V --> R[Render<br/>Remotion + React Three Fiber, 1080x1920]
    P[Product catalog<br/>products mapped to tips] --> S
    R --> Q[Quality checks<br/>ffprobe and FFmpeg, Claude vision on sampled frames]
    Q --> D[Distributor<br/>upload once, schedule per account]
    D -->|Upload| M[Postiz on Railway stores media in Cloudflare R2]
    M -->|Scheduled post per account| U[Postiz publishes at the slot time]
    U --> A[Analytics + affiliate reports]
    A --> T
```

Every stage is recorded on the video's row in Neon, so the dashboard shows it live and an interrupted job resumes where it stopped. Blender scenes, golf and TikTok are not part of the automated pipeline.

Design principles:

- **The script is the contract between stages.** It's structured data: beats of `{ narration, visual }`; timing comes from the voice's word timestamps. Every stage reads it, so any stage can be swapped or rerun on its own.
- **One reusable 3D world per niche.** The director picks shots from the niche's vocabulary as data, never code. The bouldering scene demonstrates chalk bag mechanics in a climbing gym. Narration, captions and rendering are shared with the earlier golf world.
- **Formats are templates in code.** A video is a template plus data, so improving a template means re-rendering.
- **Every step is saved and can be redone individually.**
- **Accuracy matters.** Tips come from a vetted library, not whatever the LLM invents.
- **Start generation with a single command-line run (brief in, MP4 out).** Keep the generator independent of Postiz.
- **Variety is a requirement, not polish.** YouTube's spam policy bans AI mass-production; see [Scale target and platform limits](#scale-target-and-platform-limits).

## Scale target and platform limits

Target: 25 brands × 3 platforms × 3 videos a day. That's 75 unique videos and 225 posts a day, across 75 connected accounts. At 30 brands it's 90 videos a day.

| Component | Limit | Fits the target? |
|---|---|---|
| Postiz | Workflow engine (Temporal) with a separate task queue per platform ([architecture](https://docs.postiz.com/self-host/architecture)). Self-hosting has no channel cap | Yes |
| YouTube uploads | [100 a day per Google Cloud project](https://developers.google.com/youtube/data/determine_quota_cost?hl=en), across all channels | Yes at 25 brands (75 a day). At 30 brands (90 a day) it's tight: add a second project or request a quota increase. Since [Nov 2, 2026](https://developers.google.com/youtube/data/revision_history?hl=en), uploads from unaudited projects are no longer forced private |
| Instagram | 50 to 100 API posts a day per account ([limits](https://pubnio.com/docs/providers/instagram/limits)) | Yes |
| Voice (Kokoro) | About 5 seconds per voiceover | Yes, about 6 minutes a day |
| 3D rendering (Remotion) | Not measured on the Mac mini | Time a batch of bouldering videos on the target machine |
| LLM (Claude Code scripts and vision checks, Codex director) | Subscription usage limits per seat, not per-request pricing. Usage per video not measured | Unknown: measure Claude and Codex usage per video against the plans' limits before scaling up |
| Cloudflare R2 | No download fees | Yes, about $0.50 a month at full scale (see below) |
| Human review | 75 videos a day | **No.** Automated checks must decide, with the owner spot-checking a sample and reviewing only flagged videos |

### TikTok is deferred

Until TikTok audits a developer app, every post through it is private, and at most 5 accounts can post per day. TikTok's guidelines name, among apps it won't approve, ["a utility tool to help upload contents to the account(s) you or your team manages"](https://apiwings.com/blog/tiktok-content-posting-api). A self-hosted Postiz posting to our own accounts is exactly that, so Direct Post would stay private-only.

If TikTok comes back:

- **Postiz Cloud** posts through Postiz's already-audited apps. Pro is $49 a month for 30 accounts and Ultimate is $99 for 100. Its API allows [90 requests an hour, and one request can schedule many posts](https://docs.postiz.com/cloud/limits.md).
- **Alternatives:** the inbox upload flow (finish each post in the TikTok app), or another approved service.

### YouTube's spam policy

YouTube's [spam policy](https://support.google.com/youtube/answer/2801973) bans "automated or synthetic mass-production", meaning AI-generated "high volumes of similar content with minimal changes". Its example: "Channels that use the exact same background music and repetitive AI generated imagery across many videos, with each video reading out an AI-generated script."

This means removal, not just losing monetization. Rules:

- **One niche and one 3D world per brand.**
- **No shared assets:** no shared music, and varied formats across brands.
- **No reposts:** never the same video on two channels.
- **Real teaching value:** content comes from vetted tip libraries.
- **Automated duplicate check:** block near-duplicate scripts before rendering.

## Services

| Service | Purpose | Choice | Status |
|---|---|---|---|
| Distribution | Account connections, calendar, scheduling, publishing, analytics | Self-hosted Postiz on Railway | Deployed; connect social accounts before posting |
| Media storage | Public HTTPS media for Postiz and the platforms | Cloudflare R2 | Decided |
| Distributor | Uploads MP4s once and schedules (automated) or drafts (manual) posts through the Postiz API | Mac (`apps/distributor`) | Implemented |
| Dashboard | Private behind Google sign-in: monitoring, account connections, brand automation, composing and calendar changes | Next.js on Vercel (`apps/dashboard`) | Implemented |
| Voice | Narration | `@glacier/voiceover`: local Kokoro or ElevenLabs | Implemented |
| Word timings | Captions | Returned by the voice provider; the generator fails if the narrated words don't match the script. Whisper isn't required | Implemented |
| LLM | Narration, captions and checking rendered frames | Claude Code (`claude -p`, Sonnet) with a JSON schema, on the local Claude subscription login (no API key) | Implemented; usage per video not measured |
| Video director | Shot directions the Remotion renderer reads, never code | GPT-6.3 Astra, pinned, through the local `codex exec` (Codex CLI login, no API key) | Implemented |
| 3D assets | Bouldering gym and gear | Procedural Three.js models | No downloads for bouldering |
| Renderer | 3D scene to 1080x1920 MP4 | Remotion + React Three Fiber (`@remotion/three`). [Free for individuals and teams of up to 3](https://www.remotion.dev/docs/license/faq) | Done |
| Glacier database | Niche data and video records | Neon Postgres, free plan ([details](#glacier-database-neon)) | Bouldering tip and gear catalog |
| Generation jobs | Pipeline steps and retries | `apps/pipeline` on a launchd timer on the Mac mini, with a Postgres advisory lock; add a queue only when needed | Implemented |
| Platform developer apps | Postiz needs our own credentials when self-hosted | Meta app (Facebook and Instagram) and Google Cloud project (YouTube) | In progress |
| Affiliate | Commission | Amazon Associates (one tracking ID per brand), plus the Amazon Influencer Program, which Instagram and Facebook require for native product links | To do |
| Remote access and alerts | Reaching the Mac mini, and hearing when jobs fail | Tailscale, plus ntfy or Healthchecks.io | To do |
| Music | Background track | Skip for version 1. Trending sounds can't be posted through APIs | Deferred |

## Glacier database: Neon

Everything specific to a niche is stored in Postgres, not in files in the repo. Per-video working files (audio, word timings, choreography, MP4) stay on the Mac mini under `out/<id>/`, and each video's database row points to that folder.

| Item | Value |
|---|---|
| Neon organization | `abhimore74@gmail.com` (`org-small-resonance-18227700`). Don't use the `Vercel: abhishekmore's projects` organization: databases there fall under Vercel's terms, and its free Hobby plan only allows non-commercial use |
| Project | `glacier` (`lively-water-98314495`), region `aws-us-east-2`, Postgres 18 |
| Branch and database | `main` branch, database `glacier`, owner role `glacier_owner` |
| Connection strings | Repo-root `.env` (git-ignored, mode 600): `DATABASE_URL` (pooled, for the app) and `DATABASE_URL_UNPOOLED` (direct, for migrations and `pg_dump`). Values are quoted because they contain `&`. Load them with `node --env-file=../../.env` from an app folder. Regenerate them with `npx neonctl connection-string --project-id lively-water-98314495 --database-name glacier [--pooled]` after `npx neonctl auth` |

Free plan limits per project ([pricing](https://neon.com/pricing)):

- 1 GB of storage.
- 100 compute-hours a month. The database pauses after 5 idle minutes and restarts on the next query in a few hundred milliseconds.
- 5 GB of data transfer a month.
- Restore history covers only the last 6 hours, plus one manual snapshot.

If the compute hours run out, Neon pauses the project until the next month; no data is lost.

Rules that follow from those limits:

- **Query in bursts.** The generator's batch runs fit easily. Never poll the database continuously: anything that keeps it awake 24/7 uses about 182 compute-hours a month at the smallest size, which exceeds the free plan. The dashboard queries only while a page is open (every 30 seconds, every 3 while a video is generating).
- **Back up nightly.** Neon's 6-hour restore window is too short to be the only copy of the tip library. Run a nightly `pg_dump` (using `DATABASE_URL_UNPOOLED`) from the Mac mini to R2. Not set up yet.
- **Keep Postiz off Neon.** Temporal queries its database every few seconds, so Postiz's database would never sleep. On the free plan the hours would run out around day 16 of each month, stopping publishing. On the paid plan it would cost about $20 a month, against about $2 on Railway.

Numbered migrations in `apps/generator/db/` create the tables. `005_bouldering.sql` pauses golf, adds the bouldering niche, and links its first approved tip to a chalk bag. `006_pipeline.sql` adds publish times and the pipeline's job columns. `007_distribution.sql` adds the Postiz upload lease. `008_narration.sql` adds the narration checkpoint. `009_script_requests.sql` adds studio drafts. `010_publishing.sql` adds brand settings, the automation switches and the dashboard's publishing records; its defaults change nothing until you edit them in the dashboard. `011_uploads.sql` adds temporary staging for MP4s uploaded through the dashboard. Applied migrations are recorded in `schema_migrations`:

| Table | Holds |
|---|---|
| `niches` | One brand per niche. Slug, name, local voice, status, `publish_times` (UTC times the pipeline fills; empty means opted out), brand settings: `brand_name` (blank shows the niche name), `default_caption`, `hashtags`, `disclosure`, `approval_required` |
| `channels` | Niche (the brand), platform, Postiz account ID, `automated` (whether the pipeline posts to it; default on) |
| `tips` | Niche, mistake, fix, why, source URL, which visuals it needs, status (draft, approved, retired). Only approved tips get generated |
| `products` | Niche, name, Amazon item number, canonical link (`url`), tagged link (`affiliate_url`, blank until set), category |
| `tip_products` | Which products fit each tip |
| `videos` | Tip, status (`generating`, `rendered`, `drafted`, `scheduled`, `published`, `failed`), Claude's narration (`narration`), the complete directed script (`script`), current stage and stage history, render progress, length, preview URL, artifact folder, Postiz upload and post IDs, timestamps. Pipeline jobs also store their niche (`pipeline_niche_id`), slot (`scheduled_at`), QA pass time (`qa_passed_at`) and when submission to Postiz began (`submission_started_at`). Manual runs leave those empty. `preview_requested_at` and `preview_error` track an on-demand preview upload from the dashboard. Used to avoid repeating tips and to drive the dashboard |
| `generator_health` | One row: when the Mac mini last checked in |
| `script_requests` | Studio drafts: tip, story angle, Claude's narration or error, and the video it became |
| `publication_control` | One row: `paused` stops automated publishing for every brand |
| `manual_uploads` | Media uploaded to Postiz from the dashboard (Postiz media ID and path) |
| `deliveries` | One row per account in a dashboard publish request: the media, the Postiz post ID and its state (`pending`, `confirmed`, `unknown`, `rejected`, `cancelled`). A video can have only one active delivery per account |
| `post_operations` | Dashboard changes to a Postiz post that are in flight. A leftover row means the outcome is unknown |
| `upload_staging`, `upload_chunks` | Dashboard uploads in progress, chunk by chunk, until they reach Postiz. Abandoned uploads are swept after an hour |

## Media storage: Cloudflare R2

Postiz supports only two storage backends, local disk or Cloudflare R2 ([docs](https://docs.postiz.com/self-host/configuration/uploads)), so Vercel Blob isn't an option. R2 also has [no download fees](https://developers.cloudflare.com/r2/pricing/), which matters because every video is read once per platform: Meta downloads it by URL, and Postiz pulls it to upload to YouTube.

| | Cloudflare R2 | Vercel Blob (for reference) |
|---|---|---|
| Postiz support | Built in | None |
| Download fees | None | $0.05 per GB plus CDN charges |
| Free allowance | 10 GB stored, 1M writes and 10M reads a month | 1 GB stored and 10 GB downloaded, on Hobby, which is non-commercial |
| Storage price | $0.0185 per GB-month (from Jan 1, 2027) | $0.023 per GB-month |

Cost at full scale, assuming 75 videos a day at about 15 MB each:

- **Stored:** ~34 GB with 30-day retention. That's 24 GB over the free tier, about $0.45 a month.
- **Downloaded:** about 100 GB a month by the platforms, which is free.

Current setup (account `854d211d7f82881a91501c880fd46da9`, following the [Postiz R2 guide](https://docs.postiz.com/self-host/configuration/r2)):

| Item | Value |
|---|---|
| Bucket | `glacier-media`, Standard storage, location ENAM |
| Public URL | `https://pub-78833d90084b4071a88e1a07d5fe281e.r2.dev`. Set `CLOUDFLARE_BUCKET_URL` without a trailing slash or YouTube uploads fail the file size check. Treat every uploaded file as public |
| Lifecycle | `expire-30d`: deletes objects after 30 days. The rule must outlast the furthest-ahead scheduled post; a shorter rule deletes media for posts still on the calendar. The script and assets saved for each video can re-render any MP4 |
| API token | R2 Account API token `postiz`, **Object Read & Write** on `glacier-media` only. Its keys live only in Railway (`CLOUDFLARE_ACCESS_KEY`, `CLOUDFLARE_SECRET_ACCESS_KEY`) |
| Postiz variables | In [postiz.env.example](apps/distributor/railway/postiz.env.example), and set on the Railway Postiz service |
| CORS | Allows `https://postiz-production-a2140cd2.up.railway.app` (GET, POST, HEAD, PUT, DELETE, with the headers from the guide) |

Manage the bucket with `npx wrangler r2 bucket ...` after `npx wrangler login`. Creating S3 keys is dashboard-only (R2 → Manage API tokens).

Still to do:

- **Custom domain:** Cloudflare rate-limits `r2.dev` and recommends a custom domain for production. Moving to one needs a domain on Cloudflare; then update `CLOUDFLARE_BUCKET_URL`.

Keep a copy of each rendered MP4 on the Mac mini, so failed uploads retry without re-rendering.

## Hosting the distributor

Postiz runs on Railway at `https://postiz-production-a2140cd2.up.railway.app` (project `glacier`, Hobby workspace "Abhishek More's Projects").

### Hosting cost and moving later

Measured on Dec 19, 2026, with every service idle. Railway charges $10 per GB of memory a month and $20 per vCPU a month ([pricing](https://docs.railway.com/reference/pricing/plans)):

| Service | Memory | CPU | Cost a month |
|---|---:|---:|---:|
| Postiz | 1.79 GB | 0.18 vCPU | ~$21.50 |
| Temporal | 0.32 GB | 0.11 vCPU | ~$5.40 |
| Postgres | 0.20 GB | 0.005 vCPU | ~$2.00 |
| Redis | 0.01 GB | 0.004 vCPU | ~$0.20 |
| **Total** | **2.3 GB** | **0.30 vCPU** | **~$29** |

Hobby costs $5 a month and includes $5 of usage, so the bill is about $29 a month. Nothing can sleep, because the Temporal worker must stay up to publish scheduled posts. Re-measure once accounts are connected and posting.

Cheaper hosts with 4 GB of memory, checked Dec 19, 2026:

| Provider | Server | Cost a month | Notes |
|---|---|---:|---|
| Hetzner | CX23 (2 vCPU, 4 GB, 40 GB disk) | €5.49 (~$6.40) | Cheapest. Germany and Finland locations ([prices](https://cloudtally.eu/blog/hetzner-june-2026-price-increase)). Fixed price; run Docker Compose with Caddy for HTTPS |
| AWS Lightsail | 4 GB plan | $24 | New-account credits ($100 to $200 for 6 months) could cover the first few months |
| AWS EC2 | t4g.medium + 20 GB disk + public IPv4 address | ~$30 | No cheaper than Railway |
| Mac mini | Docker on the generation machine | $0 | An outage stops scheduled posts, and it needs public HTTPS (for example Tailscale Funnel), which exposes a home machine |
| Postiz Cloud | Hosted service | $49 (30 accounts) or $99 (100) | No hosting to run |

Postiz recommends [8 GB, with 2 GB as the minimum for light single-user use](https://docs.postiz.com/self-host/installation/system-requirements).

**Decision:** stay on Railway for now. The difference, about $22 a month, is the cost of waiting.

**What a later move involves:**

1. **Media:** nothing; it stays in R2.
2. **Postiz:** the same upstream image, configured with the same environment variables.
3. **Data:** pause publishing, then move the whole Postgres server (`pg_dumpall`), which includes connected accounts, scheduled posts and Temporal's queued work. Restore it on the new host, start the stack, check the calendar, then resume publishing. Moving only part of the data, or leaving both hosts running, can lose posts or publish them twice.
4. **URL:** if Postiz is still on the `up.railway.app` address, re-register the Google and Meta callback URLs, update `MAIN_URL`, `FRONTEND_URL` and `NEXT_PUBLIC_BACKEND_URL`, and update the R2 CORS rule.

**Do this before connecting many accounts:** put Postiz on a domain we own (for example `postiz.<domain>`), using Railway's custom-domain support. Callbacks and CORS then register once against that domain, and a later move is just pointing the domain at the new server plus step 3. The same domain can give R2 a production URL (`media.<domain>`) to replace `r2.dev`.

### Railway: Postiz

Create a new Railway project with four services. Use the names below for the [variable references](https://docs.railway.com/variables). Railway charges for resource usage, not per channel. Set a usage alert and leave sleeping off.

1. Add Railway's **Postgres** and **Redis** databases. Use private networking and remove public database proxies. Railway's scheduled volume backups require Pro. On Hobby, arrange separate database backups before relying on the calendar.
2. Add **Temporal** from `temporalio/auto-setup:1.28.1`. Paste [temporal.env.example](apps/distributor/railway/temporal.env.example) into Variables → Raw Editor. Deploy privately. Temporal creates its own databases on the same Postgres service, including SQL visibility. Wait for the default namespace before starting Postiz.
3. Add **Postiz** from `ghcr.io/gitroomhq/postiz-app:v2.30.0`. Generate a Railway domain targeting port `5000`. Paste [postiz.env.example](apps/distributor/railway/postiz.env.example) into Raw Editor and fill in the two R2 keys (see [Media storage](#media-storage-cloudflare-r2)). With R2, no `/uploads` volume is needed. Set `JWT_SECRET` to a unique value from `openssl rand -hex 32`. Keep that secret across deploys. Deploy and register the owner immediately on the HTTPS domain. Further signups are disabled. Only Postiz needs a public domain.
4. Add [Google](https://docs.postiz.com/self-host/providers/youtube) and [Meta](https://docs.postiz.com/self-host/providers/facebook) credentials in Postiz's Railway variables. Use the same Meta app for Facebook Pages and [linked professional Instagram](https://docs.postiz.com/self-host/providers/instagram). Register callbacks on the Postiz origin at `/integrations/social/youtube`, `/integrations/social/facebook` and `/integrations/social/instagram`. Redeploy, connect accounts in Postiz and set Meta to Live before checking public visibility.

In Meta **App settings → Basic**, use [Privacy Policy](https://glaciersocials.com/privacy), [Terms of Service](https://glaciersocials.com/terms) and [Data deletion instructions](https://glaciersocials.com/data-deletion) (not a callback). Monitor `admin@glaciersocials.com` for requests. To update these public pages without deploying the dashboard, run `npx wrangler deploy` from `apps/site` with the domain's Cloudflare account.

For a generated `*.up.railway.app` domain, use this Postiz start command to scope login cookies to this service instead of `.railway.app`. Keep `PORT=3000` for Nest and explicitly target port `5000` on the domain for nginx.

```sh
sh -c 'sed -i "/^http {/a\    proxy_cookie_domain railway.app ${RAILWAY_PUBLIC_DOMAIN};" /etc/nginx/nginx.conf && nginx && exec pnpm run pm2'
```

Meta fetches videos by URL, so media must sit on R2's public domain. Treat drafts as accessible to anyone with the URL. Configure R2 before the first upload, because files already uploaded to local storage aren't moved. Check [Postiz security releases](https://github.com/gitroomhq/postiz-app/releases) and update the Railway image after backing up.

### Mac: stage a video

Use Node 24 and pnpm 9. From `apps/distributor`, copy `.env.example` to `.env` if it doesn't exist. Set `POSTIZ_URL` to the Railway HTTPS origin and `POSTIZ_API_KEY` to the key from Postiz settings. Keep `.env` private.

The dashboard's [composer](#dashboard) is the routine way to post a render. The CLI remains for scripted use. Run these commands from `apps/distributor`. Use the exact enabled account IDs from `channels`, not platform names. One upload is shared by all selected drafts.

```sh
pnpm channels
pnpm draft /absolute/path/video.mp4 "Why your chalk bag leaks" "Check the sleeve inside the rim before packing up." "$YOUTUBE_ID" "$FACEBOOK_ID" "$INSTAGRAM_ID"
```

The CLI uses your caption as written. Include any required disclosures and check the video itself, product links, native labels, audience and visibility in Postiz before scheduling. Native affiliate tags may require the platform's own tools. Nothing is published by the CLI. Check the calendar and each post's status before rerunning a failed batch, since rerunning can create duplicates.

Drafting a generated `apps/generator/out/<video id>/video.mp4` also marks its `videos` row `drafted` with the Postiz post IDs and the uploaded media URL, and refuses to draft the same video twice. It also refuses pipeline videos; those are scheduled by the pipeline only.

TikTok is deferred; see [TikTok is deferred](#tiktok-is-deferred). [Postiz's TikTok provider](https://docs.postiz.com/self-host/providers/tiktok) requires separate credentials, a verified media domain and approval, and self-hosting does not grant Direct Post access.

## Costs

Sign in to see **Costs**. Monthly totals use UTC and separate billed amounts from estimates. Claude and Codex usage shows the API equivalent, not another charge. Generation usage starts with metering; earlier token counts cannot be recovered. Render electricity uses a [65 W M4 Mac mini](https://support.apple.com/en-us/103253) at an illustrative $0.17/kWh, not a measured bill.

Apply `015_costs.sql` and give the dashboard reader access to `generation_usage`, `cost_reports` and `cost_receipts`. Deploy **Costs** as a separate Railway cron service (`17 * * * *`, restart **Never**, no domain), using [the worker variables](apps/distributor/railway/costs.env.example) and `apps/distributor/railway/costs.Dockerfile`. Give it Glacier's Neon connection, not Postiz's. Only configure the providers you use. The worker refreshes previous-month totals daily; failed reads retain their last successful value.

- Railway uses Glacier project usage at [published rates](https://docs.railway.com/pricing/plans), not the whole workspace bill. For an initial sync with the local Railway CLI, run `RAILWAY_PROJECT_ID=<project-id> pnpm --filter @glacier/distributor costs --railway-cli --backfill` with Railway CLI 5.91.2 or newer.
- ElevenLabs reports account credits and next invoice. Monthly USD renewals are estimates until a paid receipt replaces them. R2 uses bucket analytics and assumes the free allowance is available. OpenAI uses the organization Costs API filtered to the named projects. X reports balance, not historical spend.
- Optional receipts: route billing messages to a dedicated Resend inbox. `COSTS_SENDERS` maps trusted lowercase sender addresses to `elevenlabs`, `domains`, `claude` or `codex`. Only DMARC-passing text receipts with an invoice or receipt number and one USD amount paid are counted, by arrival month. Shared AI subscription receipts are shown separately. PDFs and ambiguous messages are not priced.

## Comment automation

Run a separate **Comments** service on Railway. Postiz publishes the video; Glacier posts the first comment and replies through the native APIs, even while the Mac mini is asleep. Don't also schedule a Postiz thread for that first comment.

1. Apply `pnpm --filter @glacier/generator db:migrate` through `014_comments.sql`. Deploy the dashboard with Google sign-in. In **Automation**, save each Postiz account against the right brand. Video and comment automation are separate switches.
2. Run one always-on Railway replica, repo root `/`, Dockerfile `apps/distributor/railway/comments.Dockerfile`, health check `/health`. Set [these variables](apps/distributor/railway/comments.env.example). Leave `POSTIZ_READER_URL` unset for callback verification only (`awaiting accounts`).
3. Reuse Postiz connections. In the **Postiz** database (not Neon), run `psql -v org=WORKSPACE_ID -v integrations=ID1,ID2 -f apps/distributor/railway/postiz-comments.sql` as owner. Use the complete list of allowed Postiz integration IDs each time. Set the reader password with `\\password glacier_comments` on first setup. Set `POSTIZ_READER_URL` to the private connection URL for **glacier_comments**, never the database owner. The reader can only see active access tokens in the allowlist. Postiz handles refresh. This view targets self-hosted v2.30.0 without token encryption; encrypted values are excluded. Check the view before upgrading Postiz.
   - Verify the native IDs under **Comments → Accounts**. Registration starts **Off**. Reconnect in Postiz if permissions expire. A different native account cannot inherit an existing authorization.
   - **YouTube:** Postiz needs `youtube.force-ssl`. No Google client secret or refresh token belongs in Comments.
   - **Facebook Pages and linked professional Instagram:** use the same Meta app as Postiz. Check access to `pages_show_list`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement` and, for Instagram, `instagram_basic` and `instagram_manage_comments`. Configure Live mode and required access for public comments.
4. Generate a Railway HTTPS domain. In [Postiz Settings → Webhooks](https://docs.postiz.com/general/automations/webhooks), send publication notifications to `https://<worker-domain>/published/<POSTIZ_WEBHOOK_SECRET>`. Keep this URL private. Allow headroom in Postiz's hourly API limit for eight background reads plus publication notifications and dashboard traffic. For Instagram or faster Facebook notifications, configure [Meta webhooks](https://developers.facebook.com/documentation/pages-api/webhooks-for-pages) at `/meta` using `META_VERIFY_TOKEN`. Subscribe to Page `feed` or [Instagram `comments`](https://developers.facebook.com/docs/instagram-api/guides/comment-moderation) and enable the app subscription on each linked Page (`pages_manage_metadata`). Only signed events are accepted.
5. Choose **Preview** and the desired switches. Glacier automatically approves new video reply sets generated from your scripts when all entries pass validation and suspicious-content checks. Empty or flagged sets stay drafts. Approve brand defaults, manual edits and revoked sets under **Accounts → Brand defaults** or **Video overrides**. An approved video overrides the same brand topic; an empty first comment inherits the approved brand default. Unmatched comments and missing approvals go to **Inbox → Filters → Review**.
6. Check the first 100 preview decisions under **Inbox → Filters → Preview** before authorizing **Live** per account. Preview never posts or replays. Only new top-level viewer comments on the five latest posts qualify. YouTube and Facebook check every four hours. Instagram requires webhooks. The 15-minute sweep picks up queued manual replies and missed publication notifications. Viewer text never goes into reply generation. Exact keywords use no model; otherwise GPT-6 Luna can select only an approved topic, review or quarantine. Suspicious comments cannot be sent from quarantine.

**Queue & next** opens the next comment. **Undo** returns the reply to Review only while it’s still queued. **Pause sending**, the global publishing pause and a paused brand all block sending. The rolling 24-hour cap includes first comments and unconfirmed sends; each viewer gets at most three replies per channel in that period. [YouTube quota](https://developers.google.com/youtube/data/determine_quota_cost) is shared across the project: budget for reads and 50 units per write. Check **Inbox → Filters → Issues → Delivery unconfirmed** against the native post before marking the result; ambiguous sends are not retried. Comment records expire after 30 days. Disconnecting the channel removes its inbox and settings.

## Automated pipeline

### Glow Theory and Paddle IQ cloud pilots

Run `pnpm pipeline cloud` hourly on Railway with `apps/pipeline/glow.Dockerfile`, no public domain and restart **Never**. Set `DATABASE_URL`, a direct `DATABASE_URL_UNPOOLED` for the lock, `OPENAI_API_KEY`, `VOICE_PROVIDER=elevenlabs`, `ELEVENLABS_VOICE_ID` (Brian), `ELEVENLABS_API_KEY`, `POSTIZ_URL` and `POSTIZ_API_KEY`. Apply migrations through `022_paddle_pilot.sql` before starting. The worker needs no CLI logins.

Set `cloud_pilot_start` on each participating niche (`beauty` or `pickleball`) to its first UTC publication date. Select the channels and three daily UTC times per brand in Automation. For seven days the cloud worker prepares up to three videos per brand per day, one video per run, up to 20 hours ahead. Astra researches unused topics, including draft tips. Glow Theory uses existing illustrations. Paddle IQ uses six-shot court storyboards, checks rulings against USA Pickleball and renders Brian at 1.15×. After quality checks pass, **Automatic** schedules the video for its slot. **Approval required** creates drafts instead. Switching to automatic does not release existing drafts; schedule those in Publishing.

Failed jobs stay visible in Pipelines; retry an upcoming slot with `pnpm pipeline cloud retry <video-uuid>` only after checking the failure and any Postiz submission.

Pause the brand to stop new work. The pilot does not renew automatically. Clear the publish times before clearing `cloud_pilot_start` to avoid handing those times to the Mac timer.

### Local worker

`apps/pipeline` (`@glacier/pipeline`) is a one-shot worker. The Mac mini's launchd timer runs `pnpm pipeline` every 15 minutes. Each run:

1. Takes a Postgres advisory lock on a dedicated unpooled connection. If another run holds it, the run logs that and exits 0. No transaction stays open while rendering.
2. Heartbeats `generator_health`, then resumes any interrupted `generating` job from its saved state.
3. Finds every slot from active niches' `publish_times` that falls 5 to 60 minutes ahead (UTC, across midnight). That 55-minute window, checked every 15 minutes, gives each slot three or four chances.
4. For each slot without a job, picks one fresh approved tip and inserts a `generating` row. A niche needs at least one YouTube, Instagram or Facebook channel; any combination of them works, and TikTok channels are ignored. Each slot and each tip get at most one job.
5. `Scripting`: Claude plans the first frame before writing narration. The opening `shotHint` describes a single picture that shows the problem or contrast with the sound off and text hidden. Review the shot hints alongside the spoken lines in the studio. Astra chooses the final shots; only the spoken words go to voiceover and subtitles. The writer rejects near-duplicates before saving to `videos.narration`.
6. `Directing (Astra)`: `@glacier/generator/direct` asks GPT-6.3 Astra, through `codex exec -m gpt-6.3-astra`, to pick each beat's shot from the niche's shot list, plus optional instructional labels. Timing comes from the TTS word timestamps, not Astra. It returns data only, never code, and Claude's words are kept as written. The complete script is saved to `videos.script` before rendering.
7. Renders with the generator's shared render code (voice, word timings, Remotion), into `apps/generator/out/<video id>/`.
8. Runs `@glacier/quality-checks`: ffprobe and FFmpeg confirm a readable 1080x1920 H.264 MP4 of 30 to 60 seconds, with audible audio and no sustained black or silence. Claude rejects openings that show only setup or depend on text or sound, and checks the first frame and four later samples for blank, broken or clipped visuals and unreadable text. A pass is saved as `qa_passed_at`.
9. Uploads the MP4 to Postiz once and schedules a post at the slot time on each of the niche's automated YouTube, Instagram or Facebook channels. The generated caption comes first, followed by any affiliate links with their disclosure, the brand's default caption and its hashtags. The row ends `scheduled` with the Postiz post IDs. If the brand requires approval, the posts are created as Postiz drafts at the slot time and the row ends `drafted`; approve them in the dashboard's **Publishing** page. The approval setting and the global pause are read at the moment of submission, so a change during rendering or upload is honored.

Pipeline rows stay `generating` through every stage and end `scheduled`, `drafted` or `failed`. **`scheduled` means Postiz accepted the posts for a future time, not that they're live.** Postiz publishes at the slot time; the pipeline never marks a row `published`. Check the Postiz calendar or the dashboard's publishing page for what actually went out.

The pipeline never posts late or to a changed plan. If a slot is less than 5 minutes away or has passed, the niche is paused, the tip is no longer approved, or the slot was removed from `publish_times`, the job fails instead of scheduling. While automated publishing is paused (`publication_control.paused`), runs start no new slots, and jobs already in progress wait at the handoff, failing only if their slot passes.

Not automated: the Blender scenes and climber (`apps/generator/blender/`) stay manual, golf is paused, and TikTok is deferred. Automated videos use only the niche's Remotion world and shot list, so approve only tips that world can show.

### Setup

Use Node 24 and pnpm 9 on the Mac mini, with `ffmpeg` (includes `ffprobe`) and `uv` installed (`brew install ffmpeg uv`). Whisper isn't needed.

Install the current Codex CLI and log it in as the macOS user that owns the timer. The director uses this login and needs no API key in `.env`:

```sh
codex login          # once, as the timer's user
codex login status   # must report logged in
```

Install Claude Code and log it in with the team's Claude subscription, also as the timer's user. The scriptwriter and the vision check run it headless (`claude -p`, model `sonnet`, structured JSON output) on that login. There is no API key, no model setting and no fallback to the Anthropic API: before a run with open slots consumes any tips, it checks this login and exits 1 if it's missing or expired. Idle runs and resumed jobs that already hold their narration and QA pass don't need it.

```sh
claude auth login           # once, as the timer's user; pick the Claude subscription, not Console
claude auth status --json   # must show "loggedIn": true and "authMethod": "claude.ai"
```

Every script and vision check counts against that team seat's Claude usage limits, shared with interactive use of the same account. When the limit is reached, the jobs fail until it resets; retry them then.

Secrets live only in git-ignored `.env` files (and the Codex and Claude logins), never in the launchd plist:

| File | Variables |
|---|---|
| Repo-root `.env` | `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `VOICE_PROVIDER` (plus `ELEVENLABS_API_KEY` when it's `elevenlabs`) |
| `apps/distributor/.env` | `POSTIZ_URL`, `POSTIZ_API_KEY` |

From the repo root:

```sh
pnpm install
pnpm --filter @glacier/generator db:migrate   # through 014_comments.sql; idempotent
```

Pushes to `main` that add files under `apps/generator/db/` run the same command in GitHub Actions ([migrate.yml](.github/workflows/migrate.yml)) with the `DATABASE_URL_UNPOOLED` repository secret. Railway services wait for that workflow before deploying.

In the [dashboard](#brands-and-automation), use **Channels → New** to connect each account. On **Automation**, enable the channels the pipeline should post to and set the brand's UTC publish times.

Run once by hand and watch the dashboard, then install the timer:

```sh
pnpm pipeline                  # one run; exits 1 if any job failed
pnpm pipeline:timer install    # per-user launchd agent, every 900 seconds
tail -f ~/Library/Logs/glacier/pipeline.log
# To stop the timer later:
# pnpm pipeline:timer remove
```

`pnpm pipeline:timer install` writes `~/Library/LaunchAgents/com.glacier.pipeline.plist` with the repo as working directory and absolute paths to `pnpm` and the folders of `node`, `pnpm`, `uv`, `ffmpeg`, `codex` and `claude` on `PATH`. Run it from a shell where those resolve, as the user logged in to Codex and Claude Code; it refuses to install if `codex login status` fails or the pipeline's own Claude login check fails with that `PATH`. Reinstall after upgrading Node, Codex or Claude Code (an update that moves `claude` breaks the pinned `PATH`), or moving the repo. The agent runs only while you're logged in. A sleeping Mac skips runs: launchd runs once on wake, and slots that are now too close fail instead of posting late. Keep the Mac mini awake (System Settings → Energy) and logged in. launchd never starts a second copy while a run is still going.

### Approved tips run out

A fresh tip is approved, in its niche, never used by a pipeline job (in any status, including `failed`), and never drafted, scheduled or published by hand. Manual preview renders don't use it up. When a niche has no fresh tip, the run logs a warning naming the niche, skips the slot and still exits 0; nothing is posted in that slot. Watch the logs and keep approving vetted tips (`update tips set status = 'approved' where ...`) ahead of the schedule: 3 slots a day uses about 90 tips a month per niche.

### Failures and retries

A failed job is marked `failed` with its error and stage; other jobs in the run continue, and the run exits 1. Failed jobs are never retried automatically, so a Claude, Astra or ElevenLabs call isn't repeated blindly, and the slot stays empty. A run killed mid-way leaves the row `generating`; the next run resumes it, or fails it if its slot is now too close or submission had already started.

To retry a failed pipeline job:

```sh
pnpm pipeline retry <video uuid>
```

Retry reuses the same row and its saved narration, script, QA pass and Postiz upload: a job that failed while directing reuses Claude's narration and only asks Astra again. The local `out/<id>/video.mp4` is needed (or re-rendered) only when there's no upload. It keeps the original slot if that's still at least 5 minutes ahead and still in `publish_times`; otherwise it moves the job to the next free slot at least 5 minutes ahead within 7 days. It refuses, leaving the row untouched, for manual rows, any status other than `failed`, a paused niche, an unapproved tip, a niche without automated YouTube, Instagram or Facebook channels, no free slot, or a row with `submission_started_at` set. It takes the same lock as the timer and doesn't wait for it: if a run holds the lock, retry exits nonzero, so try again after the run ends.

### Reconciling a failed submission

`submission_started_at` is written before the request that creates posts. If it's set on a failed row, Postiz may have created some or all of the posts, so the pipeline never resubmits it. Fix it by hand:

1. Read the row's `error`, `scheduled_at` and `postiz_post_ids`, then open the Postiz calendar at that time for the niche's accounts.
2. **All posts exist:** record them and mark the row scheduled.

   ```sql
   update videos set status = 'scheduled', postiz_post_ids = array['<post id>', '<post id>'], error = null, updated_at = now()
   where id = '<video uuid>' and status = 'failed';
   ```

3. **Some posts exist:** either add the missing accounts' posts in Postiz by hand and record all of them as above, or delete the partial posts and continue with step 4.
4. **No posts exist,** and you've confirmed it in Postiz: clear the marker and any leftover distribution lease (from `007_distribution.sql`), then retry.

   ```sql
   update videos set submission_started_at = null, distribution_lease = null, distribution_lease_until = null, updated_at = now()
   where id = '<video uuid>' and status = 'failed';
   ```

Never clear `submission_started_at` without checking Postiz first; that is how posts get duplicated.

### What still needs a human

Automated checks replace per-video review, so posts go out without anyone approving them. People still:

- Vet and approve tips, their source URLs and their product mappings. Approval is the editorial gate.
- Connect accounts and set publish times in the [dashboard](#dashboard). Turn on **approval required** for a brand to review its posts before they go out.
- Add native affiliate tags: Amazon product links on Instagram and Facebook Reels and YouTube Shopping tags may only be addable in each platform's own app, after the post is live. Set each product's `affiliate_url` on **Products** once Amazon tracking IDs exist; until then automated captions carry no product link.
- Check audience, visibility and disclosure settings on each account, and spot-check a sample of scheduled videos. Cancel a queued post from **Publishing** to stop it.
- Reconcile failed submissions (above), retry failures worth keeping, and watch for depleted tips.

## Dashboard

`apps/dashboard` is the control room for routine work. It drives Postiz through its public API, so connecting accounts, posting and fixing failed posts don't need the Postiz web app. Every page needs Google sign-in as the admin.

| Page | Anyone can see | Unlocked, you can also |
|---|---|---|
| `/` | Daily publishing schedule in Eastern time, active pipelines and the last 30 days of views and published posts. Filter by brand, select a date or open a post in Publishing. | |
| `/publishing` | Calendar of drafts, queued, published and failed posts with their dates, accounts and videos | Approve a draft now or for its date, move a queued post back to draft, reschedule or cancel a queued post, retry a failed post |
| `/publishing/new` | | Compose a post from a rendered video (`?video=<uuid>` preselects it) or an uploaded MP4, for one or more accounts, as a draft, now or scheduled |
| `/channels` | One table of accounts, platforms, status, followers and recent posts | **New** connects Facebook, Instagram or YouTube. The row menu lets you reauthorize or disconnect. |
| `/automation` | One row per channel with its brand, publishing mode and daily UTC times | Select a channel to enable automation or edit shared settings. Filter by brand to edit it directly. Pause or resume all automated publishing. |
| `/comments` | Private | Review comments and reply banks, manage accounts and pause sending |
| `/videos` | A video shows **Published** once any linked channel confirms a release, even if other channels are still scheduled. Sort by date or by most views, likes or comments across linked posts. Missing counts show a dash and sort last. | |
| `/analytics` | Compare channels and brands, chart reach and engagement, find breakout posts, and export channel results | |
| `/pipelines/new` | | Write and render studio scripts (below) |

In **Analytics**, choose a platform and the last 7, 14 or 30 days. Choose a metric to change the chart. Select one channel to compare it with its previous period, or several to compare them with each other. The chart filter keeps the overall rankings in view.

- **Channels:** Momentum shows 14 days of daily views. The line color compares the last seven days to the seven before them. A change within 5% is stagnant.
- **Brands:** Compare accounts grouped by their brand assignments. Engagement is likes and comments as a share of views, weighted by views where both views and reactions are available.
- **Breakouts:** A post qualifies at 3× its own channel's average views per measured post by default. Counts use posts published in the chosen window. YouTube and Facebook cover all public videos tracked by Postiz. Other posts use recent publications and a sample of posts at least three days old; check the coverage note.
- Missing metrics are not zero. Some platforms only report post totals. These can contribute to totals but not daily trends.
- **YouTube:** Open **Platforms** and expand a channel to see up to 90 reported days of views, engaged Shorts views, watch time, average duration, reactions, shares and subscriber changes. YouTube reports in Pacific time and lags by several days. Totals include available views, likes and comments from posts published after the last reported day. Once YouTube reports the publish date, its daily figures replace those post counts. The chart shows reported days only. Growth and momentum wait for daily data. **Posts** shows lifetime views by video.
- **Facebook:** Page Insights refreshes every 10 minutes. Daily views include all Page media, not just Reels. Page engagement uses likes; Facebook provides comment counts on individual videos. Lifetime video counts never get added to Page totals.

**Posts** shows when each YouTube or Facebook video was checked. Glacier queries the YouTube Data API and Facebook Graph API for views, likes and comments every 10 minutes in the first 24 hours, every 30 minutes until 72 hours, every two hours until seven days and daily thereafter. Postiz's list of newly published posts can take 15 minutes to update. Both platforms can delay counts.

The private Railway **YouTube** job runs both syncs at `5,15,25,35,45,55 * * * *` UTC and refreshes YouTube daily reports at 17:15 UTC. Apply Glacier migrations through `018_facebook_analytics.sql`, grant the worker read/write access to the YouTube and Facebook analytics tables and run [postiz-youtube.sql](apps/distributor/railway/postiz-youtube.sql) on Postiz with the workspace ID as `org`. Use [youtube.Dockerfile](apps/distributor/railway/youtube.Dockerfile) with `POSTIZ_READER_URL` for the `glacier_youtube` read-only login, `DATABASE_URL` for Glacier and Railway references to Postiz's `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET`. The job exchanges expired Google grants in memory and uses existing Facebook Page tokens. Reconnect in Postiz if access is revoked.

### Access

- **Private.** `proxy.ts` sends signed-out page visits to the login page (`/auth/login`) and rejects other signed-out requests, server actions included, and the server checks the session again on every change, including uploads.
- **Sign in with Google** on any management page (Publishing, Channels, Automation, the composer or the studio). Only `abhimore74@gmail.com` (`ADMIN` in `lib/studio.ts`) gets a session. One session covers the whole dashboard and lasts 12 hours; **Sign out** ends it early.
- **Google client:** a Web OAuth client with the redirect URI `https://dashboard.glaciersocials.com/auth/callback` (add `http://127.0.0.1:3000/auth/callback` to sign in locally). Sign-in only works on hosts whose callback is registered, not on preview URLs.
- **Not configured:** without the Google variables and `AUTH_SECRET`, a hosted dashboard serves nothing (503). Without a writable `DATABASE_URL`, signed-in pages are read-only. Local `pnpm dev` on loopback opens directly unless the Google variables are set.

### Brands and automation

Each niche is one brand. New accounts automatically match a brand or one of its linked channels by display name, ignoring case and extra spaces. Existing saved links stay in place. If there's no match or more than one brand matches, use **No brand** in the composer to post manually.

- **Edit automation:** select a channel row. The switch affects only that channel. The schedule, approval mode, generation and caption defaults apply to the whole brand. New channels start with automation off.
- **Captions:** automated posts start with the generated caption and include only products with an `affiliate_url`. In the composer, select products to include their links. The brand's affiliate disclosure appears only with affiliate links. Changing defaults does not affect queued posts.
- **Video disclosures:** automated renders show the ad notice only when the tip has a mapped affiliate link. Manual renders show it only if the script caption includes that link. Adding or removing links later in the composer changes the caption, not the rendered video.
- **Publish times** are recurring **UTC** times, for example `14:00` (9:00 in New York in winter, 10:00 in summer). An empty list opts the brand out. Nothing turns on automatically: the migration leaves every schedule as it was.
- **Approval required:** the pipeline creates Postiz drafts at the slot time instead of scheduling them, and the video shows as `drafted`. Approve each one in **Publishing**; approval keeps its date. Switching a brand to approval also moves its queued automated posts back to drafts.
- **Pause all** sets `publication_control.paused` and moves every queued automated post back to draft. Manual posts are untouched. While paused, the timer starts no new slots and uses no tips; jobs already rendering finish and wait, and fail only if their slot passes. Resuming affects future slots only: held drafts stay drafts until you approve them. If some posts couldn't be moved, the page lists them; run the pause again to retry them.

### Publishing changes

- **Compose:** pick a recent render or upload an MP4. In **Publish to**, search by account or filter by platform and select up to 20 channels for one brand. Shared copy applies to every platform unless you customize a field on its tab. Review each post before choosing **Schedule**, **Publish now** or **Save as draft**.

- **Calendar:** select a day in the week to see posts in your local time. A red dot marks days with failures. Use **Today** to return to the current week, or open **Drafts**, **Scheduled**, **Published** or **Failed** for posts within 30 days of today. The same video appears once per day or status tab. Select a channel in its row to see that post’s caption, status and actions.
- **Scheduling:** dates are stored in UTC. Check the time zone when scheduling or rescheduling. Postiz publishes at the post's date; the pipeline never marks a row `published`.
- **Retry** only applies to a failed post that never went out. It reschedules that same post; accounts where the same submission succeeded are left alone, so nothing is posted twice.
- **Cancel** deletes only that account's post (its Postiz group, including any thread). Posts from the same submission on other accounts stay queued; cancel each one you want gone.
- **Unknown outcomes:** if a request to Postiz times out or the dashboard stops mid-change, it can't tell whether Postiz acted. The delivery is marked `unknown`, or the post stays locked by its `post_operations` row, and the dashboard won't retry it on its own. Check the post in Postiz before doing anything else with it. Each publish request has its own ID, so submitting the same request again never creates a second post, and a video can have only one active post per account until the earlier one is cancelled or rejected.
- **Reconnect** an account when Postiz reports it disconnected or its login expired. Sign in as the same account: Postiz refreshes the existing connection and keeps its ID, brand and queued posts.
- **Disconnect** removes the account from Postiz, **deletes every queued post for it** and removes its saved link. Reconnecting later creates a new account ID with no queued posts and automation off.

### Previews

A generated video plays in the dashboard once it's uploaded to Postiz. Pipeline videos upload when they're scheduled. For a studio or CLI render, **Request preview** on the video page or in the composer queues an upload: the Mac mini's studio worker uploads `apps/generator/out/<video id>/video.mp4`, saves the media ID and preview URL, and never publishes. A failed upload shows its error on the video; request it again after fixing the cause. Uploaded media is public on R2 (see [Media storage](#media-storage-cloudflare-r2)).

### Studio

**Pipelines → New pipeline** opens the script studio. Choose an approved tip from an active niche, optionally give Claude a story angle, then create one or more versions. Review the hook, spoken lines and caption. **Generate video** queues only that version for Astra, voiceover, rendering and QA. Follow the run in Videos. The MP4 stays on the Mac mini in `apps/generator/out/<video id>/video.mp4`. Studio renders aren't uploaded or posted until you request a preview or publish them from the composer. The automatic publishing schedule is independent.

### Running it

Apply `pnpm --filter @glacier/generator db:migrate` first. On the Mac mini, `pnpm dev` starts studio work and preview uploads on each click. Jobs run one at a time; a busy worker takes the next request as soon as it finishes. The 15-minute timer also drains studio and preview requests, checks publishing slots and recovers missed work. Run `pnpm pipeline studio` to drain the studio queue manually without checking publishing slots. Preview uploads need `apps/distributor/.env` on the Mac mini.

For a hosted dashboard, leave `pnpm pipeline listen` running on the Mac mini. It listens for committed studio and preview requests on the direct Postgres connection and catches up on reconnect. Use an always-on database for this mode: automatic reconnections can prevent Neon from staying asleep and exhaust free compute hours. Local development needs no listener.

The dashboard uses Next.js 16 (Cache Components), React 19, Tailwind CSS 4, shadcn/ui and Recharts. Monitoring pages read Neon in read-only transactions and Postiz through its public API.

- **Postiz budget:** Postiz allows 30 API requests an hour by default, shared with the pipeline and the distributor. Monitoring caches channels and posts for 15 minutes, channel analytics for an hour and post analytics for 6 hours; errors are never cached. Changes read the post or account fresh before acting and refresh the cache afterwards, so each change costs at least two requests, and **Pause all** or a switch to approval costs one or more per queued post. When Postiz rejects requests for the limit, wait for the hour to roll over. Past about 15 channels, or before bulk changes, raise `API_LIMIT` on the Railway Postiz service.
- **Generator status:** the [pipeline timer](#automated-pipeline) updates `generator_health` at the start of every run, per job and on every stage update, so no separate heartbeat job is needed. Without the timer, schedule `pnpm heartbeat` (in `apps/generator`) with launchd instead. The generator shows offline after 20 minutes without a heartbeat. A run with no update for 10 minutes shows as stalled.

### Postiz API calls

All under `/api/public/v1` on `POSTIZ_URL`, authenticated with `POSTIZ_API_KEY`. Page loads only read; every write runs from a server action after the session check.

| Purpose | Call |
|---|---|
| Accounts | `GET integrations` |
| Connect | `POST integrations/connect` with the provider and a `redirectUrl` back to `/channels` |
| Reauthorize | `GET social/<provider>?refresh=<account id>` |
| Disconnect | `DELETE integrations/<account id>` (also deletes its queued posts) |
| Calendar | `GET posts` for a date range. Postiz doesn't return media here, so the dashboard looks it up in `deliveries` or the video row |
| Create, reschedule or retry | `POST posts`. Changes to an existing post resend its ID (`value[0].id`) and group with its original media |
| Approve or hold | `PUT posts/<id>/status` with `schedule` or `draft`; keeps the date |
| Cancel | `DELETE posts/<id>`, which deletes that post's group: one account's post and its thread, never other accounts' posts |
| Upload | `POST upload`. The browser sends the MP4 (up to 256 MiB) in 3 MiB chunks to the dashboard's `/publishing/new/upload`, which checks the session, stages them in Postgres and forwards the complete file |

Run it locally from `apps/dashboard` with `pnpm dev`. It reads the repo-root `.env` and `apps/distributor/.env`.

To deploy to Vercel, create a project with root directory `apps/dashboard`, then set these variables:

| Variable | Value |
|---|---|
| `DASHBOARD_DATABASE_URL` | Optional read-only Neon pooled URL for reads. Needs select on every table, including `script_requests` and the `010_publishing.sql` tables. Defaults to `DATABASE_URL`. |
| `DATABASE_URL` | Neon pooled URL used for changes. Needs read access plus insert, update and delete on `script_requests`, `videos`, `niches`, `channels`, `products`, `tip_products`, `publication_control`, `manual_uploads`, `deliveries`, `post_operations`, `upload_staging`, `upload_chunks`, `comment_settings`, `comment_templates` and `comments`. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Web OAuth client for admin sign-in. Required on a hosted dashboard. |
| `AUTH_SECRET` | Random string that signs sessions, e.g. `openssl rand -hex 32`. Changing it signs everyone out. |
| `POSTIZ_URL`, `POSTIZ_API_KEY` | Same as the distributor |

## Generator

`apps/generator` (`@glacier/generator`) turns an approved tip into a 1080x1920 MP4 on the Mac mini.

:::tree
- apps/generator/
  - db/ (numbered SQL migrations, applied in order by `pnpm db:migrate`)
  - src/
    - cli.ts (`pnpm gen`: tip from Postgres, voice, render, video row)
    - migrate.ts (migration runner, uses `DATABASE_URL_UNPOOLED`)
    - script.ts (script schema: title, hook, caption, beats of narration plus visual; 75 to 150 words, numbers spelled out. Also `Narration`, the Claude-only part)
    - direct.ts (`directVideo`: GPT-6.3 Astra via `codex exec` turns a narration into a complete script)
  - remotion/
    - Short.tsx (the `Short` composition: 3D scene, hook, per-beat label, word-by-word captions, "AI-generated voice · illustration")
    - ChalkBagScene.tsx (bouldering gym, chalk bag, chalk ball and animated closure)
    - golf/visual.ts (the golf vocabulary and ball flight laws, shared with the script schema)
    - golf/prepare.py (one-time Blender conversion of the swing and course)
    - golf/Golfer.tsx (rigged golfer and course, sampled by narration time)
    - golf/Scene.tsx (lighting, moving cameras, ball flight, shot tracer, overhead arrows)
  - scripts/ (hand-written, hand-choreographed scripts for manual renders)
  - out/ (git-ignored; one folder per video ID)
:::

Run from `apps/generator`. The repo-root `.env` provides the database URLs. Install `ffmpeg` for both providers and `uv` for local narration. Bouldering requires no downloaded models.

```sh
pnpm db:migrate                                              # idempotent
pnpm gen chalk-bag-spills scripts/chalk-bag-spills.json      # prints the MP4 path and a pnpm draft command
pnpm studio                                                  # preview the composition in Remotion Studio
```

What `pnpm gen` does:

1. Loads the tip (it must be `approved`, in an `active` niche) and that niche's voice from Postgres, then inserts a `videos` row with status `generating`.
2. Validates the script and saves it to `out/<video id>/script.json`.
3. Calls `@glacier/voiceover` for a normalized WAV and word timestamps. Both providers must return the script words in order.
4. Times each beat from the measured word timestamps: a beat starts at its first word. It fails if the script's word count doesn't match the narrated words.
5. Bundles the selected scene and voiceover, then renders H.264 with `--gl=angle`. The video runs 0.5 seconds past the narration.
6. Writes `meta.json` (title, caption, video path), marks the row `rendered` (or `failed` with the error), and prints the `pnpm draft` command.

Each step start (`Voiceover`, `Word timings`, `Bundling`, `Rendering`, `Rendered`) is appended to the row's stage history, and render progress is written at most once a second. A run killed mid-way stays `generating`; the dashboard shows it as stalled.

For a manual render, drafting is still manual: run the printed command in `apps/distributor` with Postiz account IDs from `pnpm channels`. The [automated pipeline](#automated-pipeline) calls the same render code and schedules its own videos.

### Shared Blender character

Use the same [Pip rig](apps/generator/blender/climber-pip.blend) for every Blender niche. From `apps/generator/blender/`, export a standing character with no chalk bag or climbing logo:

```sh
blender -b --python-exit-code 1 -P character.py -- pickleball --shirt '#3476CA'
```

Append **Collection → Pip** from `../out/pickleball/Pip.blend` with **Instance Collections** off. Use `--logo /path/to/transparent.png` for an embedded back print. `bouldering` keeps the Hip Turn pose, gear and mascot. The export is generated; save your animated scenes separately.

Blender scripts can call `add_pip(scene, 'pickleball', shirt='#3476CA', logo=path)` from `character.py` directly. The returned objects include `Move climber` (whole rig), `Hips`, `Grip.L/R` (hands) and `Pivot.L/R` (feet). Keyframe those in the scene, then call `check_reach(objects, frame)` after `scene.frame_set(frame)` to catch slipping IK targets. This does not change the Remotion pipeline.

### Paddle IQ

For manual Blender shorts, start with [the court and sample serve](apps/generator/blender/paddle_court.py). From `apps/generator/blender/`, run `blender -b --factory-startup --python-exit-code 1 -P paddle_court.py -- ../out/pickleball/serve` with a **new** output directory. Omit `--` and the directory for an in-memory check.

`court()` returns the portrait camera, ball and player factory. Court coordinates are metres from the left sideline and net; players face −Y at heading zero. Use [Shot](apps/generator/blender/pickleball.py) for `serve`, `drive`, `drop`, `dink`, `volley` or `overhead`. Set outgoing velocity (m/s) and spin (rad/s) in player space. For a return, pass the previous shot's `outgoing` as `incoming` and its elapsed flight time as `arrival`. Place the player so `contact(kind)` meets that ball. Flight models gravity, approximate drag, spin and bounce, not paddle elasticity.

Render and export at **24 fps**, including the outro. Sample a fresh pose and camera position for every frame, even in slow motion. Use physical seconds relative to contact, including zero. Slow the replay clock, not the physics. Store the result of `shot.sample(ball, t, frame)` as `motion` in each `tracks.json` row; add other players with `move((dx, dy), t, frame, watch=ball.location)` or `dodge=True`. Give each cut a distinct `cut` value. The frame renderer checks the saved poses, planted shoes, paddle contact and ball path before reusing or rendering frames.

### Bouldering

For climbing technique videos, start with [the Blender wall](apps/generator/blender/bouldering-wall.blend). **Save As** a new file under `apps/generator/out/` before editing. Pick `Hip Turn` (the original) or `Cross Step` in the scene selector. Both use the same `Studio` panels, lighting and portrait camera. In `Layout`, move holds and volumes along X/Z, rotate around Y, or duplicate with Shift+D. Each hold includes its bolt.

For new shorts, append [Pip](apps/generator/blender/climber-pip.blend) via **File → Append → climber-pip.blend → Collection → Climber** with **Instance Collections** off. The mascot print is embedded. Move `Move climber` to place the whole rig. Set `Grip.L/R` and `Pivot.L/R` at the holds, rotate the pivots to edge the shoes, then pose `Hips` and the elbow and knee guides. The limbs use non-stretch IK; the outfit, head and bag follow without a cloth bake. The starting contacts fit `Hip Turn`, not arbitrary routes. Check new moves against the holds: IK doesn't simulate gravity or friction.

For new Crux Lab takes, use [climbing.py](apps/generator/blender/climbing.py) with `Climber(scene.objects)` on a fresh Pip rig. Supply contact positions in metres relative to `Move climber`. Use `transfer(start_hips, end_hips, contacts, limb, target, u)` to shift weight before reaching or stepping (`u` runs from zero to one). For flags and other custom positions use `pose(hips, contacts, free)`. Store `bake(frame)` as `motion` on each tracking row. The Blender frame renderer checks reach and planted contacts before rendering.

For a two-hand jump, create `Dyno(climber, start, target)` once. `start` maps `Grip.L`, `Grip.R`, `Pivot.L`, `Pivot.R` to `mathutils.Vector` positions; `target` is the center of the finishing jug. Store `jump.sample(seconds, frame)` as `motion`. Sample the same move for every angle, using physical seconds relative to hand release (zero). Slow the clock for replays, not gravity. The flight check uses an estimated body center of mass, not a full muscle or friction simulation.

For Hip Turn with Pip, use `pip` instead of `mpfb` in both commands below. Output goes to `../out/bouldering/Hip Turn - Pip/`.

Add [the climber](apps/generator/blender/climber.blend) with **File → Append → climber.blend → Collection → Climber**. Disable **Instance Collections** to edit the rig. The starting pose fits `Hip Turn`. Use `Move climber` for placement, `Grip.L/R` for the hands, `Pivot.L/R` for the shoe tips and `Hips` for weight shifts. Use the elbow and knee guides to control the bend. Adjust muscle definition on `Climber | proportions`; the shirt follows. Bake the shorts after blocking the animation. The [MB-Lab license](https://github.com/animate1978/MB-Lab/blob/master/license.txt) applies to the 3D model, not the rendered videos.

For the [shirtless MPFB climber](apps/generator/blender/climber-mpfb.blend), append `Climber` from that file instead. The shorts follow the rig without a cloth bake. On Apple silicon, EEVEE uses Metal and the MPFB video export uses VideoToolbox. From `apps/generator/blender/`, with the original Hip Turn narration and word timings in `../out/bouldering/Hip Turn/`:

```sh
blender -b --gpu-backend metal --python-exit-code 1 -P hip_turn.py -- mpfb
uv run --with numpy --with pillow finish_hip_turn.py mpfb preview
```

For a full video, add `render` after `-- mpfb` and omit `preview` from the second command. Outputs go to `../out/bouldering/Hip Turn - MPFB/`, separate from the original.

For the Remotion chalk bag video, use `"niche": "bouldering"` in the script. Each beat's `visual.camera` selects a shot: `spill`, `open_rim`, `cord_lock`, `gap`, `chalk_ball` or `packed`. The animation follows the duration of the narration. Golf scripts use `"niche": "golf"` and require reactivating that niche.

The [chalk bag tip](https://www.rei.com/learn/expert-advice/chalk-chalk-bags.html) links to the [Black Diamond Mojo Zip](https://www.amazon.com/dp/B00T762OV6) in Postgres. The animation illustrates a generic bag, not an exact product replica. The catalog URL is untagged. No commission is earned until a real affiliate link or product tag and disclosures are added.

### Golf world

Once per render machine, download **Golf Drive** from [Mixamo](https://www.mixamo.com/) using the Ch44 character (FBX Binary, With Skin, 30 fps, no keyframe reduction). The driver is calibrated for that rig. Keep the FBX and generated assets private. Only distribute rendered video, not the model or Studio bundle.

From `apps/generator`, with Blender 5 and ImageMagick installed:

```sh
mkdir -p public/golf
course=https://dl.polyhaven.org/file/ph-assets/HDRIs
curl -fsSL "$course/hdr/1k/limpopo_golf_course_1k.hdr" -o public/golf/light.hdr
curl -fsSL "$course/extra/Tonemapped%20JPG/limpopo_golf_course.jpg" | magick - -resize 5120x2560 -quality 93 out-course.jpg
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 \
  -P remotion/golf/prepare.py -- "$HOME/Downloads/Golf Drive.fbx" out-course.jpg public/golf/drive.glb
rm out-course.jpg
```

`pnpm studio` previews a silent five-second drive. Blender isn't needed for day-to-day renders. The grass and trees are a projected photograph, not separate models, so keep camera moves near the tee.

Each beat's `visual` picks from a fixed vocabulary (`remotion/golf/visual.ts`). The renderer derives everything else, so a script can't show a ball flight that contradicts the physics.

| Field | Values | Effect |
|---|---|---|
| `camera` | `down_the_line`, `face_on`, `overhead` | Cut to the preset, then dolly over five seconds. Overhead keeps the face and path arrows in focus |
| `swing` | `true`, `false` | The golfer swings from the beat's start, with impact at 1.2 seconds. `false` holds the address position |
| `face` | `open` (+4°), `square`, `closed` (-4°) | Clubface relative to the target |
| `path` | `out_to_in` (-4°), `straight`, `in_to_out` (+4°) | Club path relative to the target |
| `label` | text up to 28 characters, tone `bad` (✗, red), `good` (✓, green) or `neutral` | Pill under the hook area |

Ball flight follows the ball flight laws: start direction = 0.85 × face + 0.15 × path, and curve = 8 m per degree of face-to-path (Trackman: 5° curves a tour drive about 44 yards). Carry is 210 m with a 28 m apex at 65% of carry, launched at about 13° (a symmetric parabola climbed too fast and filled the frame near the camera). The flight takes 3.4 seconds. The tracer is a fixed 9-pixel line, like a broadcast tracer. In the overhead view the flying ball and tracer are hidden, and the face (orange) and path (blue) arrows are drawn at 3× their real angle so 4° is visible. The ball is drawn about twice real size so it reads on a phone.

Right-handed golfer, target down -z, ball at the origin. Every swing beat hits a fresh ball.

M1 result (Dec 19, 2026): the slice script in 7 beats (down the line, overhead, three shot shapes with labels, address for "film from behind") rendered a 36-second video in about 18 seconds end to end. Frames checked from every beat: tracer shapes match each beat's face and path (slice, starts-left-curves-right, starts-right-curves-right, straight).

M0 result (Dec 19, 2026): `slice-face-to-path` produced a 36-second video. 109 words were narrated, timed and captioned, the audio measured -16 LUFS integrated, and the full run took about 17 seconds once Remotion's headless Chrome was downloaded (the first run downloads 140 MB). The draft was created on the Facebook account in Postiz, and the MP4 landed in R2 and is publicly readable.

| # | Milestone | Status |
|---|---|---|
| M0 | Hand-written script, Kokoro voice, captions on a plain background, posted as a Postiz draft | Done |
| M1 | Golf world: course, rigged golfer, ball flight curves, camera angles, labels and arrows; choreography written by hand | Done |
| M2 | LLM steps: tip to script with shot directions, schema validation, rule checks and bounded corrections | Built, not yet run live |
| M3 | FFmpeg and vision-model checks, automatic Postiz scheduling, batch runs, launchd timer. Whisper dropped: provider word timings suffice | Built, not yet run live |
| M4 | Measure render time, and Claude Code and Codex usage per video against plan limits; harden failure handling | Next |

## Voice (text to speech)

Run from the repo root. `pnpm voiceover` accepts a plain text file or a Glacier script JSON and needs no database, 3D assets or video render. Use a separate output directory for each take.

```sh
VOICE_PROVIDER=local pnpm voiceover apps/generator/scripts/chalk-bag-spills.json out/local
VOICE_PROVIDER=elevenlabs pnpm voiceover apps/generator/scripts/chalk-bag-spills.json out/eleven
```

Set `VOICE_PROVIDER=local` (default) or `VOICE_PROVIDER=elevenlabs` in the root `.env` to switch both `pnpm voiceover` and `pnpm gen`. Local uses Fenrir for standalone reads and the niche's voice for videos. ElevenLabs sends only narration to the [speech with timestamps API](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps) and consumes credits. Set `ELEVENLABS_API_KEY` in `.env`; optional overrides are `ELEVENLABS_VOICE_ID` (default `JBFqnCBsd6RMkjVDRZzb`, George) and `ELEVENLABS_MODEL_ID` (default `eleven_v4`). Free-plan generations are for noncommercial evaluation only.

`packages/voiceover` writes `voice.wav` (mono, 24 kHz, 16-bit, loudness target -14 LUFS) and `words.json` (`duration` and `words` with `text`, `start`, `end` in seconds). Provider failures stop the run rather than switching voices or retrying a paid request.

| Option | Status |
|---|---|
| Ming-3.0-tts-0.5B (MIT) | Tested on an M3 Max. Works after replacing the CUDA-only `torch.autocast(device_type='cuda')` calls in `modeling_bailingmm.py` with the current device. About 0.55x real time (45 seconds of audio takes about 80 seconds). Built-in voices `US_Emma` and `UK_George` and the freeform "energetic golf coach" prompt read the script perfectly; the voice-design prompt garbled words. Run with `--no_text_normalization` (`pynini` is unreliable on macOS) and write numbers as words in scripts |
| Kokoro-82M (Apache 2.0) | **Chosen model; current voice `am_fenrir`.** Use a question mark to lift the pitch at the end of a question without moving the captions. The pipeline returns word timestamps itself, so Whisper isn't needed. Requires `torch==2.6.0` and `kokoro==0.9.4`. Uses `KPipeline(lang_code="a" or "b", device="mps")` at speed 1.1 |
| ElevenLabs | Optional cloud narration. Uses the original character alignment for captions and the model's own question phrasing. |
| OpenAI TTS | Rejected. `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` shut down Jan 6, 2027, and ChatGPT Plus doesn't include API usage |

Both providers return word timings with the audio, and the generator fails the job if the narrated words don't match the script, so Whisper isn't required. Garbled audio that still matches the word list isn't caught automatically; the quality checks only confirm the audio is present and not silent. Spot-check narration on published videos, and add a Whisper transcript check only if bad takes slip through.

## Open questions

- Set up the nightly `pg_dump` of the Neon database to R2.
- Buy a domain and move Postiz (`postiz.<domain>`) and R2 (`media.<domain>`) onto it before connecting many accounts.
- Whether later channels get their own voice.
- Where the product catalog comes from, and the rules for using product images.
- Verify public Reel placement, disclosures and native affiliate tagging on the connected accounts. Native Amazon links on Instagram and Facebook, and YouTube Shopping tags, may only be addable in each platform's own app, which would make them a manual step per post.
- How to get native Amazon links on more than one Facebook Page, given the one-Page-per-Amazon-account limit.
- Measured Claude Code (scripts and vision checks) and Codex (director) subscription usage per video, against each plan's limits.
- Measured render time per video on the Mac mini.
