<p align="center">
  <a href="https://dashboard.glaciersocials.com"><img src="docs/banner.webp" alt="Glacier: social media manager"></a>
</p>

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
  <a href="https://docs.glaciersocials.com">Docs</a> · <a href="#install">Install</a> · <a href="#what-it-does">What it does</a> · <a href="#go-live">Go live</a>
</p>

Schedule your posts, reply to comments and track performance across all your brands in one dashboard.

In **Overview**, ask Glacier “What's going out tomorrow?” or “Which channels did best this month?” The chat shows scheduled videos and compares views and engagement across brands.

[![Glacier Overview chat showing tomorrow's Crux Lab video and a table of channel performance](docs/dashboard.png)](https://dashboard.glaciersocials.com)

<table>
  <tr>
    <td><a href="https://dashboard.glaciersocials.com/videos/b341be60-5a72-4b61-8080-897e52d1726f"><img src="docs/dyno-launch-direction.gif" alt="A climber jumps for a hold and drifts away from the wall"></a></td>
    <td><a href="https://dashboard.glaciersocials.com/videos/6d09f6d4-053a-4999-864d-bdaf9a6556a3"><img src="docs/bat-hang-mechanics.gif" alt="A climber hangs upside down from both feet"></a></td>
    <td><a href="https://dashboard.glaciersocials.com/videos/8f1a0668-0ef4-45cf-886d-b0809c066d98"><img src="docs/around-the-post.gif" alt="A pickleball player hits the ball around the net post"></a></td>
    <td><a href="https://dashboard.glaciersocials.com/videos/29e2d91e-11e0-4251-8816-17f5ec372059"><img src="docs/partner-kitchen-fault.gif" alt="A pickleball player lunges for a ball beside his partner"></a></td>
  </tr>
</table>

## Install

You need [Docker](https://docs.docker.com/get-docker/) and a machine with at least 4 GB of memory (8 GB recommended) and 20 GB of free disk space.

```sh
git clone https://github.com/Abhishek-More/glacier && cd glacier && ./deploy/setup.sh
```

The script asks a few questions, generates the passwords, then builds and starts everything. Leave the domain blank to try it on `http://localhost:3000`.

> [!NOTE]
> You'll see the demo until Google sign-in is set up. [Go live](#go-live) covers that and the other keys.

## What it does

### Schedule and publish posts

Upload your own video in **Compose**, choose a brand and tailor the caption for each platform. Pick a cover, save a draft, publish now or schedule it for the brand's next free time. Glacier publishes to YouTube Shorts, Instagram Reels and Facebook Reels itself, with no other service in between.

You can also attach a video in **Overview** or ask Glacier to reschedule a post. The chat shows you the proposed change and waits for confirmation.

### Track each channel

Check **Publishing** to see which posts are scheduled, which went live and which need attention. If a post goes live on Instagram but fails on Facebook, you can retry just the Facebook post.

### Reply to comments

Review comments across all your brands in one inbox. Reply yourself, edit a suggested response or turn on automatic replies. Glacier holds suspicious comments for review.

![The comments inbox, with a viewer's question open and a reply box](docs/comments.webp)

### Compare performance

Compare views, followers and engagement by brand and video, on YouTube or on Facebook and Instagram, including videos you posted without Glacier. See where viewers stop watching, then export it all as a spreadsheet or PDF.

![Analytics: total views, daily views by brand and growth](docs/analytics.webp)

## Go live

| What you need | Used for |
|---|---|
| A domain, with `glacier.` pointing at the machine and ports 80 and 443 open | HTTPS, which Google and Meta need for sign-in |
| Google OAuth client | Signing in and YouTube |
| Meta app | Facebook, and Instagram accounts linked to a Facebook Page |
| OpenAI API key | Loading and answering comments, the Overview chat, and **Rewrite** in Compose |
| Resend API key | Email alerts when a post fails or a channel disconnects |

The setup script prints the redirect addresses to paste into Google and Meta. You can skip any key and add it to `deploy/.env` later. Then:

1. Sign in, open **Brands** and press **New brand**. Then connect its YouTube, Instagram and Facebook, with up to one channel on each.
2. Open **Compose**, upload a video and choose the brand you want to post to.
3. Add your captions and choose **Save as draft**, **Schedule** or **Publish now**.

Comments turn on by themselves within about 15 minutes of connecting a brand's first channel. Glacier doesn't reply by itself unless you turn on **Automatic replies**. To turn comments off, open the brand in **Brands** and, under **Comments**, set **Sending** to **Off**. That covers all of the brand's channels.

Comments work for YouTube, Facebook and Instagram accounts linked to a Facebook Page.

### Invite other people

To work on the same brands together, add teammates in **Settings → Team**. They can be editors, contributors whose posts need approval, or viewers.

To give someone a workspace of their own, add their Google account in **Settings → People**. They get their own brands, channels, posts and analytics.

To connect Facebook or Instagram, each person makes their own free Meta app, and Glacier walks them through it. Meta asks them for a privacy policy and a data deletion page, so first set `PRIVACY_URL` and `DATA_DELETION_URL` in `deploy/.env` to your own. Meta lets an app work for its owner without business verification or App Review, so you don't need either. YouTube needs no setup from them.

### Use it from Claude, ChatGPT or another AI app

Your AI app can do almost everything the dashboard does: upload and schedule videos, edit and approve posts, answer comments, write reply sets, manage brands and tags, and read your numbers. Connecting channels, your team and the time zone stay in the dashboard. It can show you each change before running it, or you can [let it work by itself](https://docs.glaciersocials.com/use/chat-and-ai-apps#let-claude-work-by-itself).

Once Google sign-in is set up, open **Overview** and press the overlapping logos at the top:

- **Claude on the web, desktop or phone:** press **Open Claude**, then **Add**, **Connect** and **Allow**. This needs a real domain.
- **Claude Code**, which also works on `http://localhost:3000`: copy the command and run it, then type `/mcp` in Claude Code to sign in.
- **ChatGPT:** follow the steps in the window to add Glacier as a plugin, then press **Allow**. This needs a real domain, and [OpenAI only promises it](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) on Business, Enterprise and Edu plans.
- **Other apps:** paste the address into any app that supports remote MCP servers with OAuth, then press **Allow**. Glacier can't check who made these, so only allow one you just started connecting yourself.

**Disconnect** in the same window ends an app's access right away.

> [!WARNING]
> These apps read comments written by strangers, and your approval is what stops one from talking them into a change. In Claude, only use Auto mode, or set `confirm_change` to always allow, if you want it to work by itself. In ChatGPT, set Glacier's permission to **Allow read-only tools**, because it may otherwise make some changes without asking.

### Keep the timer running

Scheduled posts, comments, email alerts and analytics all run because a timer calls Glacier every minute. `setup.sh` starts one for you, so there's nothing to do on your own machine.

On Vercel you add it yourself. Set `CRON_SECRET` on the dashboard first (`openssl rand -hex 32`), then:

- **Vercel Pro:** add [cron jobs](https://vercel.com/docs/schedules/cron-jobs) for `/cron/publish` (`* * * * *`), `/cron/comments` (`*/15 * * * *`), `/cron/analytics` (`5-59/10 * * * *`) and `/cron/costs` (`17 * * * *`).
- **Vercel Hobby:** its cron only runs once a day, so use a free Cloudflare Worker. Put your dashboard's address in `apps/timer/wrangler.jsonc`, then run `npx wrangler deploy` and `npx wrangler secret put CRON_SECRET` in that folder.

**Settings → System health** shows when the timer last ran. If it was down, posts more than an hour late are marked as failed, so you can pick a new time.

### Update or stop

- **Update or change a setting:** run `git pull`, edit `deploy/.env` if needed, then run `./deploy/setup.sh` again.
- **Stop:** run `docker compose down` in `deploy/`. Your data is kept.

> [!IMPORTANT]
> Back up `deploy/.env`. The database and connected channels depend on the secrets in it.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers running Glacier from source and what to check before a pull request. Report security problems [privately](SECURITY.md).

## License

[MIT](LICENSE).
