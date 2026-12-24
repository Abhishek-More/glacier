# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

One operator manages several social video brands. On a routine check, they need to know what is scheduled, what went live, and what needs attention.

## Product Purpose

Glacier helps the operator keep each brand publishing on schedule. They should be able to identify a missing or failed post, see which account is affected, and act without disturbing successful posts.

## Positioning

The operator can ask for any of this in plain words on Overview, which is a chat that looks things up across every page. It can also offer changes to posts, comment replies, videos, automation and alerts, and post a video the operator attaches. Each one is a card, and nothing happens until the operator presses its button.

Glacier links the production run and video to its individual channel posts, comments, performance and costs. A video can succeed on one channel while another channel is still queued or needs intervention.

## Operating Context

The operator checks the daily agenda, follows videos in progress, reviews videos and manages publishing through Postiz. They can adjust channel automation, review comments and compare results across brands. Real data is private to the operator; signed-out visitors get a read-only demo with sample numbers. It is used on desktop and mobile web.

## Capabilities and Constraints

- A scheduled post is not confirmation of publication. A video shows Published when at least one linked channel confirms a release. Keep individual channel states available.
- Distinguish a draft awaiting approval, a queued post, a failed post and an unconfirmed submission. An unconfirmed write may already have succeeded. Check before retrying.
- Automation and suggested posting times use New York time and keep it when the clocks change. Publishing controls use the browser's time zone. Make the time zone clear when scheduling.
- Platform analytics arrive at different times. Missing counts are not zero. Distinguish lifetime post totals from activity during a reporting period.

## Brand Commitments

Glacier is the dashboard. The brands and channel accounts it manages are separate identities.

## Evidence on Hand

`components/nav.tsx` contains the Glacier mark and navigation. `app/chat.tsx` contains the Overview chat and `lib/assistant-tools.ts` what it can look up. `lib/assistant-changes.ts` contains what it can offer to change. `app/publishing/`, `app/videos/` and `app/analytics/` show the operator's workflows and reporting terminology.

## Product Principles

- Lead with the day's publishing status and anything that needs action.
- Keep the brand, channel and affected video clear before any change.
- Make it easy to move from a summary to the underlying post and resolve only the affected account.
- Show what the platform confirmed and what is still unknown.
