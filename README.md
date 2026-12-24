<h1 align="center">Glacier</h1>

<p align="center">
  <strong>Self-hosted social media manager for YouTube, Instagram and Facebook.</strong>
  <a href="https://dashboard.glaciersocials.com">View the live demo</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Abhishek-More/glacier?style=flat&colorA=222222&colorB=2455E6" alt="MIT license"></a>
  <a href="https://www.typescriptlang.org"><img src="https://img.shields.io/badge/TypeScript-3178C6?style=flat&colorA=222222&logo=typescript&logoColor=white" alt="TypeScript"></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-555555?style=flat&colorA=222222&logo=nextdotjs&logoColor=white" alt="Next.js"></a>
  <a href="deploy/compose.yaml"><img src="https://img.shields.io/badge/Docker-2496ED?style=flat&colorA=222222&logo=docker&logoColor=white" alt="Docker"></a>
</p>

<p align="center">
  <a href="#install">Install</a> · <a href="#what-it-does">What it does</a> · <a href="#go-live">Go live</a>
</p>

Schedule your posts, reply to comments and track performance across all your brands in one dashboard.

In **Overview**, ask Glacier “What's going out tomorrow?” or “Which accounts did best this month?” The chat shows scheduled videos and compares views and engagement across brands.

[![Glacier Overview chat showing tomorrow's Crux Lab video and a table of account performance](docs/dashboard.png)](https://dashboard.glaciersocials.com)

## Install

You need [Docker](https://docs.docker.com/get-docker/) and a machine with about 8 GB of memory.

```sh
git clone https://github.com/Abhishek-More/glacier && cd glacier && ./deploy/setup.sh
```

The script asks a few questions, generates the passwords, then builds and starts everything. Leave the domain blank to try it on `http://localhost:3000`.

> [!NOTE]
> You'll see the demo until Google sign-in is set up. [Go live](#go-live) covers that and the other keys.

## What it does

### Schedule and publish posts

Upload your own video in **Compose**, choose your channels and tailor the caption for each platform. Save a draft, publish now or schedule it for later. Glacier publishes to YouTube Shorts, Instagram Reels and Facebook Reels through a self-hosted [Postiz](https://github.com/gitroomhq/postiz-app) instance.

You can also attach a video in **Overview** or ask Glacier to reschedule a post. The chat shows you the proposed change and waits for confirmation.

### Track each channel

Check **Publishing** to see which posts are scheduled, which went live and which need attention. If a post goes live on Instagram but fails on Facebook, you can retry just the Facebook post.

### Reply to comments

Review comments across accounts in one inbox. Reply yourself, edit a suggested response or turn on automatic replies. Glacier holds suspicious comments for review.

![The comments inbox, with a viewer's question open and a reply box](docs/comments.webp)

### Compare performance and costs

Compare views, followers and engagement by brand, channel and video. A separate page tracks what each provider charges.

![Analytics: total views, daily views by brand and growth](docs/analytics.webp)

## Go live

| What you need | Used for |
|---|---|
| A domain, with `glacier.` and `postiz.` pointing at the machine and ports 80 and 443 open | HTTPS, which Meta needs to fetch your videos |
| Google OAuth client | Signing in and YouTube |
| Meta app | Facebook and Instagram |
| OpenAI API key | Comment replies and the Overview chat |
| Resend API key | Email alerts when a post fails or a channel disconnects |

The setup script prints the redirect addresses to paste into Google and Meta. You can skip any key and add it to `deploy/.env` later. Then:

1. Sign in and connect your accounts in **Channels**.
2. Open **Compose**, upload a video and select the channels you want to post to.
3. Add your captions and choose **Save as draft**, **Schedule** or **Publish now**.

### Update or stop

- **Update or change a setting:** run `git pull`, edit `deploy/.env` if needed, then run `./deploy/setup.sh` again.
- **Stop:** run `docker compose down` in `deploy/`. Your data is kept.

> [!IMPORTANT]
> Back up `deploy/.env`. The database and connected accounts depend on the secrets in it.

## License

[MIT](LICENSE).
