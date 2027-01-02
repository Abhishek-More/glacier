# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

An owner, alone or with a team of editors, contributors and viewers, manages several social video brands. On a routine check, they need to know what is scheduled, what went live, and what needs attention.

## Product Purpose

Glacier helps the operator keep each brand publishing on schedule. They should be able to identify a missing or failed post, see which channel is affected, and act without disturbing successful posts.

## Positioning

The operator can ask for any of this in plain words on Overview, which is a chat that looks things up across every page. It can also offer changes to posts, comment replies, brand settings and alerts, and post a video the operator attaches. Each one is a card, and nothing happens until the operator presses its button.

Glacier links each video to its individual channel posts, comments and performance. It doesn't make videos; the operator uploads finished ones. A video can succeed on one channel while another channel is still queued or needs intervention.

## Operating Context

The operator checks the daily agenda, uploads videos and manages publishing. They can change brand settings, review comments and compare results across brands. Real data is private to each workspace and its team; signed-out visitors get a read-only demo with sample numbers. It is used on desktop and mobile web.

## Capabilities and Constraints

- A scheduled post is not confirmation of publication. A video shows Published when at least one linked channel confirms a release. Keep individual channel states available.
- Distinguish a draft awaiting approval, a queued post, a failed post and an unconfirmed submission. An unconfirmed write may already have succeeded. Check before retrying.
- Publishing, including Compose, shows and takes times in the viewer's own time zone. Every other time uses the workspace's, including the clock brands' usual posting times and repeats follow. It starts as New York, and the owner can change it in Settings. Make the time zone clear when scheduling.
- A workspace is on a plan: Beta, Free, Creator or Team (`packages/database/src/plans.ts`). On the hosted version anyone can sign up, and they start on Free. People the operator invites start on Beta. Only the operator moves someone to another plan. From Free, an owner can buy Creator or Team on Stripe's pages, where they also change or cancel it. Their plan follows what Stripe says they pay for, and Free comes after a subscription ends. Over a limit, people keep what they have, and scheduled posts still go out. They only can't add more.
- On TikTok, Glacier sends a TikTok draft unless a person chooses to post directly. Sending one is not publishing: the person still edits and posts it in the TikTok app, so never call it Published or count it as a publication. Call it a TikTok draft, because a draft in Glacier is an unscheduled post.
- To post directly to TikTok, a person chooses its settings for that one post, such as who can see it. Nothing is filled in for them. A video in a bulk upload goes as a TikTok draft unless someone opens it and chooses otherwise. The chat and AI apps only send TikTok drafts.
- Glacier has no comments, first comments or analytics from TikTok.
- YouTube's rules forbid adding its numbers to another platform's, in any total, chart, ranking or AI answer. Numbers Glacier works out itself, such as engagement, have to say so. Every screen with a button that uploads to YouTube shows `YouTubeNotice`.
- Platform analytics arrive at different times. Missing counts are not zero. Distinguish lifetime post totals from activity during a reporting period.

## Brand Commitments

Glacier is the dashboard. The brands it manages are separate identities.

- A brand is one identity, such as Crux Lab. People make it first, with New brand. Glacier never makes or deletes one by itself.
- A channel is that brand's place on YouTube, Instagram, Facebook or TikTok, with at most one on each. Comment settings, posting times, caption and hashtags belong to the brand and count for all of its channels, except that TikTok has no comment settings.
- Never call a channel an account. Keep "account" for a Google, Facebook, Meta or TikTok login, or a professional Instagram account.

## Evidence on Hand

`components/nav.tsx` contains the Glacier mark and navigation. `app/chat.tsx` contains the Overview chat and `lib/assistant-tools.ts` what it can look up. `lib/assistant-changes.ts` contains what it can offer to change. `lib/mcp-tools.ts` adds the rest of what the pages do for AI apps connected over `/mcp`, except connecting channels, the team and the time zone. `app/publishing/`, `app/videos/` and `app/analytics/` show the operator's workflows and reporting terminology.

## Product Principles

- Lead with the day's publishing status and anything that needs action.
- Keep the brand, channel and affected video clear before any change.
- Make it easy to move from a summary to the underlying post and resolve only the affected channel.
- Show what the platform confirmed and what is still unknown.
