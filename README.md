# glacier

Automated short-form video business: generate niche videos with AI, publish them to YouTube Shorts, Instagram Reels and Facebook Reels, and earn affiliate commission (Amazon first) on products shown in them. TikTok is deferred (see [Scale target and platform limits](#scale-target-and-platform-limits)). One dashboard will manage every account as the number of channels and niches grows.

Status: the [generator](#generator) turns an approved tip plus a hand-written, hand-choreographed script into a narrated, captioned MP4 set in a 3D golf world (milestone M1), and the [distributor](#hosting-the-distributor) drafts it in Postiz.

## Business model

- One brand per niche, cross-posted to YouTube, Instagram and Facebook.
- End goal: 20 to 30 brands, each posting 3 times a day. Every brand targets a different niche, and every video is unique.
- Each video recommends a product. Money comes from affiliate links, not ad revenue.
- First niche: **golf**. Pickleball was researched first and is a candidate for a later channel.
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

Every video must disclose the affiliate relationship, both in the video and near the link. Each account must also show: "As an Amazon Associate I earn from qualifying purchases." OpenAI's and the platforms' policies also call for disclosing that the voice is AI-generated.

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
- **Fully AI-generated:** no filming, and no human voice.
- **Hosting:** the Mac mini generates videos and submits drafts directly to Postiz on Railway. Staying on Railway for now (about $29 a month) even though Hetzner would cost about $6.40; see [Hosting cost and moving later](#hosting-cost-and-moving-later).
- **Media storage:** Cloudflare R2 (details in [Media storage](#media-storage-cloudflare-r2)).
- **Glacier database:** Neon Postgres, free plan, signed up at Neon directly rather than through Vercel. All niche data lives here: niches, channels, tips, products, and video records. Postiz and Temporal keep their own Postgres on Railway (details in [Glacier database](#glacier-database-neon)).
- **Platforms:** YouTube, Instagram and Facebook. TikTok is deferred.
- **Voice:** local Kokoro (Fenrir for golf) by default, or ElevenLabs. [Switch narrators](#voice-text-to-speech) without changing the renderer.
- **Distribution:** self-host [Postiz](https://github.com/gitroomhq/postiz-app) instead of paying per channel or building a scheduler. Postiz owns account connections, the review calendar, scheduling, publishing and analytics. Use the upstream image, not a fork.
- **Repo:** pnpm workspaces + Turborepo; `apps/*` and `packages/*`.

## Planned pipeline

```mermaid
flowchart TD
    T[Topic picker<br/>vetted mistake and fix library] --> S[Script<br/>structured JSON: hook, beats, CTA, disclosure]
    S --> V[Voiceover<br/>Kokoro or ElevenLabs]
    V --> W[Whisper alignment<br/>word timings and transcript check]
    S --> C[Choreography<br/>LLM writes scene directions in a fixed vocabulary]
    C --> X[Validator<br/>bounds, physics, timing]
    X -->|invalid| C
    W --> R[Render<br/>Remotion + React Three Fiber, 1080x1920]
    X --> R
    P[Product catalog<br/>products mapped to topics] --> R
    R --> Q[Automated quality check<br/>vision model on sampled frames]
    Q --> D[Glacier distributor on Mac]
    D -->|Upload once| M[Postiz on Railway stores media in Cloudflare R2]
    M -->|Draft per account| H[Human review and scheduling in Postiz]
    H --> U[Postiz publishes to connected accounts]
    U --> A[Analytics + affiliate reports]
    A --> T
```

Design principles:

- **The script is the contract between stages.** It's structured data: beats of `{ narration, onScreenText, visual, seconds }`. Every stage reads it, so any stage can be swapped or rerun on its own.
- **One reusable 3D "world" per niche.** The golf world is a range, a tee box, a golfer model with swing animations, club and ball paths, and overlays (titles, ✗/✓ labels, arrows, captions, product card). The LLM only outputs choreography in that world's vocabulary, never free-form visuals. A new niche means building a new world; the pipeline stays the same.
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
| 3D rendering (Remotion) | Not measured yet. Estimated 1 to 3 minutes per video | Probably, on one Mac mini. Measure once the golf world exists |
| LLM | Roughly estimated at $0.05 to $0.20 per video (not measured) | About $110 to $450 a month at full scale |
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
| Distributor CLI | Uploads MP4s and creates drafts directly through the Postiz API | Mac (`apps/distributor`) | Ready |
| Voice | Narration | `@glacier/voiceover`: local Kokoro or ElevenLabs | Implemented |
| Transcript check and word timings | Captions, catching garbled audio | mlx-whisper large-v3-turbo, local | Decided |
| LLM | Topics, scripts, choreography, checking rendered frames | Claude or OpenAI API with structured output. Local models aren't reliable enough for the strict choreography format | To choose |
| 3D assets | Golfer, swing and scenery | Mixamo Golf Drive with the Ch44 rig, [Poly Haven's Limpopo Golf Course](https://polyhaven.com/a/limpopo_golf_course) panorama and HDR lighting | [Local setup](#golf-world) |
| Renderer | 3D scene to 1080x1920 MP4 | Remotion + React Three Fiber (`@remotion/three`). [Free for individuals and teams of up to 3](https://www.remotion.dev/docs/license/faq) | Done |
| Glacier database | Niche data and video records | Neon Postgres, free plan ([details](#glacier-database-neon)) | Schema and golf seed applied |
| Generation jobs | Pipeline steps and retries | A launchd timer on the Mac mini; add a queue only when needed | To do |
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

- **Query in bursts.** The generator's batch runs fit easily. Never poll the database continuously: anything that keeps it awake 24/7 uses about 182 compute-hours a month at the smallest size, which exceeds the free plan. A future dashboard must cache or query on demand.
- **Back up nightly.** Neon's 6-hour restore window is too short to be the only copy of the tip library. Run a nightly `pg_dump` (using `DATABASE_URL_UNPOOLED`) from the Mac mini to R2. Not set up yet.
- **Keep Postiz off Neon.** Temporal queries its database every few seconds, so Postiz's database would never sleep. On the free plan the hours would run out around day 16 of each month, stopping publishing. On the paid plan it would cost about $20 a month, against about $2 on Railway.

Tables, created by numbered SQL migrations in `apps/generator/db/` (`001_schema.sql`, plus `002_golf.sql` seeding the golf niche and its first tip). Applied migrations are recorded in `schema_migrations`:

| Table | Holds |
|---|---|
| `niches` | Slug, name, voice (`am_fenrir` for golf), status |
| `channels` | Niche, platform, Postiz account ID |
| `tips` | Niche, mistake, fix, why, source URL, which visuals it needs, status (draft, approved, retired). Only approved tips get generated |
| `products` | Niche, name, Amazon item number, link, category |
| `tip_products` | Which products fit each tip |
| `videos` | Tip, status, artifact folder, Postiz post IDs, timestamps. Used to avoid repeating tips and to drive the dashboard |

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
| Public URL | `https://pub-78833d90084b4071a88e1a07d5fe281e.r2.dev/`. Meta downloads media from here, so treat every uploaded file as public |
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

For a generated `*.up.railway.app` domain, use this Postiz start command to scope login cookies to this service instead of `.railway.app`. Keep `PORT=3000` for Nest and explicitly target port `5000` on the domain for nginx.

```sh
sh -c 'sed -i "/^http {/a\    proxy_cookie_domain railway.app ${RAILWAY_PUBLIC_DOMAIN};" /etc/nginx/nginx.conf && nginx && exec pnpm run pm2'
```

Meta fetches videos by URL, so media must sit on R2's public domain. Treat drafts as accessible to anyone with the URL. Configure R2 before the first upload, because files already uploaded to local storage aren't moved. Check [Postiz security releases](https://github.com/gitroomhq/postiz-app/releases) and update the Railway image after backing up.

### Mac: stage a video

Use Node 24 and pnpm 9. From `apps/distributor`, copy `.env.example` to `.env` if it doesn't exist. Set `POSTIZ_URL` to the Railway HTTPS origin and `POSTIZ_API_KEY` to the key from Postiz settings. Keep `.env` private.

Run these commands from `apps/distributor`. Use the exact enabled account IDs from `channels`, not platform names. One upload is shared by all selected drafts.

```sh
pnpm channels
pnpm draft /absolute/path/golf.mp4 "Fix your slice" "Check your grip before changing your swing." "$YOUTUBE_ID" "$FACEBOOK_ID" "$INSTAGRAM_ID"
```

The CLI adds affiliate and AI voice disclosures to the caption. Check the video itself, product links, native labels, audience and visibility in Postiz before scheduling. Native affiliate tags may require the platform's own tools. Nothing is published by the CLI. Check the calendar and each post's status before rerunning a failed batch, since rerunning can create duplicates.

TikTok is deferred; see [TikTok is deferred](#tiktok-is-deferred). [Postiz's TikTok provider](https://docs.postiz.com/self-host/providers/tiktok) requires separate credentials, a verified media domain and approval, and self-hosting does not grant Direct Post access.

## Generator

`apps/generator` (`@glacier/generator`) turns an approved tip into a 1080x1920 MP4 on the Mac mini.

:::tree
- apps/generator/
  - db/ (numbered SQL migrations, applied in order by `pnpm db:migrate`)
  - src/
    - cli.ts (`pnpm gen`: tip from Postgres, voice, render, video row)
    - migrate.ts (migration runner, uses `DATABASE_URL_UNPOOLED`)
    - script.ts (script schema: title, hook, caption, beats of narration plus visual; 75 to 150 words, numbers spelled out)
  - remotion/
    - Short.tsx (the `Short` composition: 3D scene, hook, per-beat label, word-by-word captions, "AI-generated voice · illustration")
    - golf/visual.ts (the golf vocabulary and ball flight laws, shared with the script schema)
    - golf/prepare.py (one-time Blender conversion of the swing and course)
    - golf/Golfer.tsx (rigged golfer and course, sampled by narration time)
    - golf/Scene.tsx (lighting, moving cameras, ball flight, shot tracer, overhead arrows)
  - scripts/ (hand-written, hand-choreographed scripts until the LLM step exists)
  - out/ (git-ignored; one folder per video ID)
:::

Run from `apps/generator` after [preparing the local golf assets](#golf-world). The repo-root `.env` provides the database URLs. Install `ffmpeg` for both providers and `uv` for local narration.

```sh
pnpm db:migrate                                              # idempotent
pnpm gen slice-face-to-path scripts/slice-face-to-path.json  # prints the MP4 path and a pnpm draft command
pnpm studio                                                  # preview the composition in Remotion Studio
```

What `pnpm gen` does:

1. Loads the tip (it must be `approved`, in an `active` niche) and that niche's voice from Postgres, then inserts a `videos` row with status `generating`.
2. Validates the script and saves it to `out/<video id>/script.json`.
3. Calls `@glacier/voiceover` for a normalized WAV and word timestamps. Both providers must return the script words in order.
4. Times each beat from the measured word timestamps: a beat starts at its first word. It fails if the script's word count doesn't match the narrated words.
5. Bundles the local golf assets and this run's voiceover, then renders H.264 with `--gl=angle`. The video runs 0.5 seconds past the narration.
6. Writes `meta.json` (title, caption, video path), marks the row `rendered` (or `failed` with the error), and prints the `pnpm draft` command.

Drafting is still manual: run the printed command in `apps/distributor` with Postiz account IDs from `pnpm channels`, then set the row to `drafted` with its Postiz post IDs. Automating this is part of M3.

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
| M2 | LLM steps: tip to script to choreography, with schema validation, rule checks and retries | Next |
| M3 | Whisper check, vision-model frame check, automatic Postiz drafts, batch runs, launchd timer | |
| M4 | Measure render time and LLM cost per video; harden failure handling | |

## Voice (text to speech)

Run from the repo root. `pnpm voiceover` accepts a plain text file or a Glacier script JSON and needs no database, 3D assets or video render. Use a separate output directory for each take.

```sh
pnpm voiceover apps/generator/scripts/slice-face-to-path.json out/local
VOICE_PROVIDER=elevenlabs pnpm voiceover apps/generator/scripts/slice-face-to-path.json out/eleven
```

Set `VOICE_PROVIDER=local` (default) or `VOICE_PROVIDER=elevenlabs` in the root `.env` to switch both `pnpm voiceover` and `pnpm gen`. Local uses Fenrir for standalone reads and the niche's voice for videos. ElevenLabs sends only narration to the [speech with timestamps API](https://elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps) and consumes credits. Set `ELEVENLABS_API_KEY` in `.env`; optional overrides are `ELEVENLABS_VOICE_ID` (default `JBFqnCBsd6RMkjVDRZzb`, George) and `ELEVENLABS_MODEL_ID` (default `eleven_v4`). Free-plan generations are for noncommercial evaluation only.

`packages/voiceover` writes `voice.wav` (mono, 24 kHz, 16-bit, loudness target -14 LUFS) and `words.json` (`duration` and `words` with `text`, `start`, `end` in seconds). Provider failures stop the run rather than switching voices or retrying a paid request.

| Option | Status |
|---|---|
| Ming-3.0-tts-0.5B (MIT) | Tested on an M3 Max. Works after replacing the CUDA-only `torch.autocast(device_type='cuda')` calls in `modeling_bailingmm.py` with the current device. About 0.55x real time (45 seconds of audio takes about 80 seconds). Built-in voices `US_Emma` and `UK_George` and the freeform "energetic golf coach" prompt read the script perfectly; the voice-design prompt garbled words. Run with `--no_text_normalization` (`pynini` is unreliable on macOS) and write numbers as words in scripts |
| Kokoro-82M (Apache 2.0) | **Chosen model; current voice `am_fenrir`.** Use a question mark to lift the pitch at the end of a question without moving the captions. The pipeline returns word timestamps itself, so Whisper is only needed as a check. Requires `torch==2.6.0` and `kokoro==0.9.4`. Uses `KPipeline(lang_code="a" or "b", device="mps")` at speed 1.1 |
| ElevenLabs | Optional cloud narration. Uses the original character alignment for captions and the model's own question phrasing. |
| OpenAI TTS | Rejected. `tts-1`, `tts-1-hd` and `gpt-4o-mini-tts` shut down Jan 6, 2027, and ChatGPT Plus doesn't include API usage |

Whatever the voice model, run Whisper (`mlx-whisper`, large-v3-turbo) on the generated audio. It produces word timings for captions and catches garbled output, which triggers a regeneration.

## Open questions

- Set up the nightly `pg_dump` of the Neon database to R2.
- Buy a domain and move Postiz (`postiz.<domain>`) and R2 (`media.<domain>`) onto it before connecting many accounts.
- Whether later channels get their own Kokoro voice (golf uses `am_fenrir` for now).
- Where the product catalog comes from, and the rules for using product images.
- Verify public Reel placement, disclosures and native affiliate tagging on the connected accounts. Native Amazon links on Instagram and Facebook, and YouTube Shopping tags, may only be addable in each platform's own app, which would make them a manual step per post.
- How to get native Amazon links on more than one Facebook Page, given the one-Page-per-Amazon-account limit.
- Which LLM provider, and the measured cost per video.
- Measured render time per video on the Mac mini.
