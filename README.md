# Beyond

**The open-source, self-hosted alternative to Chatbase.** AI customer-support agents that answer _and_ get things done, with a helpdesk built in.

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-5b2bff)](LICENSE) [![Node 22.11+](https://img.shields.io/badge/node-22.11%2B-339933)](https://nodejs.org) [![Contributions welcome](https://img.shields.io/badge/contributions-welcome-0a7d4f)](CONTRIBUTING.md)

[![Beyond's inbox beside the chat a customer sees: a teammate promises a refund by tomorrow at 5 pm, and Beyond sets the deadline](public/site/film/poster.webp)](public/site/film/beyond.mp4)

*Click the picture to watch the film.*

* **Runs on your own server.** Conversations are stored in your database, and only go to the AI provider and services you connect.
* **Free to try.** Works with Gemini's free tier, or with Claude. No key? It still runs in demo mode.
* **Does the work, not just the talking.** Refunds, bookings, order lookups and your own APIs, with confirmation for risky steps.
* **Keeps your promises.** "I'll refund you by tomorrow" gets an owner and a deadline, and is tracked until it is done.

[Get started in 10 minutes](#1-quick-start-10-minutes) · [Features](#7-features) · [Contribute](CONTRIBUTING.md) · [Report a security problem](SECURITY.md)

<details>
<summary><b>More screenshots</b></summary>

| Inbox | Procedures |
|---|---|
| ![Inbox with conversations from every channel](public/site/img/inbox-900.webp) | ![Step-by-step procedures for an agent](public/site/img/procedures-900.webp) |
| **Actions** | **Analytics** |
| ![Actions an agent can take](public/site/img/actions-900.webp) | ![Support analytics](public/site/img/analytics-900.webp) |

</details>

Train an agent on your own content, give it step-by-step procedures and real actions (refunds, bookings, order lookups, API calls), put it on your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email and phone, let your team take over in a built-in helpdesk, and have every promise made to a customer tracked until it is kept.

Built with **Next.js 16, TypeScript, Tailwind CSS and Postgres (Supabase)**, ready to deploy on **Vercel**. Works with **Google Gemini (free tier)** or **Anthropic Claude**. Local development needs no database server: an embedded Postgres (PGlite) is created for you.

---

## Contents
1. [Quick start (10 minutes)](#1-quick-start-10-minutes)
2. [Get an AI key](#2-get-an-ai-key)
3. [First steps in the dashboard](#3-first-steps-in-the-dashboard)
4. [Put it online](#4-put-it-online)
5. [Connect channels](#5-connect-channels)
6. [Configuration reference](#6-configuration-reference)
7. [Features](#7-features)
8. [Project structure](#8-project-structure)
9. [Running the tests](#9-running-the-tests)
10. [Troubleshooting](#10-troubleshooting)
11. [Working on this with Claude Code](#11-working-on-this-with-claude-code)
12. [Contributing and license](#12-contributing-and-license)

---

## 1. Quick start (10 minutes)

### Requirements
| Tool | Version | Check with |
|---|---|---|
| [Node.js](https://nodejs.org) | **22.11 or newer** (22 LTS or 24 LTS recommended) | `node -v` |
| [Git](https://git-scm.com) | any | `git --version` |

> On Windows you can install Node with `winget install OpenJS.NodeJS.LTS`.

### Install and run
```bash
git clone https://github.com/Lakshya2468/parley.git
cd parley
npm install
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
```

Open `.env` and paste **one** AI key (see [section 2](#2-get-an-ai-key)):
```ini
GEMINI_API_KEY=your-key-here
```

Running it for yourself? Add this too. Without it, new workspaces get the Free plan's limits (100 AI replies a month, one agent of your own and one team member):
```ini
BEYOND_METERED=0
```

Start it:
```bash
npm run dev
```

Open **http://localhost:4321/app** → you'll be asked to **create the owner account and workspace** (first visit only). A demo agent, "Beyond Guide", is created for you.

> **No key?** Beyond still runs in *demo mode*: answers quote the closest passage from your knowledge instead of writing a reply. Everything else works.

Without `DATABASE_URL`, data is stored in an embedded Postgres under `./data/pglite`, and migrations run on start. For a production build on your machine: `npm run build && npm start`.

---

## 2. Get an AI key

Pick one (you can add both later and choose per agent):

| Provider | Cost | Get a key | `.env` line |
|---|---|---|---|
| **Google Gemini** | Free tier (rate-limited) | https://aistudio.google.com/apikey | `GEMINI_API_KEY=...` |
| **Anthropic Claude** | Paid (prepaid credits) | https://console.anthropic.com/settings/keys | `ANTHROPIC_API_KEY=sk-ant-...` |

Notes:
* Gemini uses `gemini-4-hydrogen` and automatically falls back to `gemini-3.5-flash-lite` when Google is busy. Free-tier conversations may be used by Google to improve its products, so use a paid key for real customer data.
* Claude uses `claude-opus-5-5` by default.
* Restart the server after changing `.env` (on Vercel: redeploy after changing environment variables).

---

## 3. First steps in the dashboard

1. **Agents → Knowledge**: add your content (paste text, upload PDF/Word files, crawl your website, import Notion, or write Q&A pairs).
2. **Playground**: chat with the agent; the "Last answer, explained" card shows which knowledge and actions were used.
3. **Procedures**: start from a template (refunds, identity check, subscription change, password reset).
4. **Actions**: turn on human handoff, lead capture, booking, or connect your own API, Shopify, Stripe, HubSpot.
5. **Appearance**: name, colours, avatar, welcome message, suggested questions.
6. **Channels → Website**: copy the script tag into your site:
   ```html
   <script src="https://YOUR-BEYOND-HOST/embed.js" data-agent="agt_xxxxxxxx" defer></script>
   ```
7. **Tests**: add a few test questions and run them before going live.
8. **Settings → Members**: invite teammates (Owner, Admin, Builder, Support agent, Viewer, or custom roles).

---

## 4. Put it online

Locally the dashboard works fine, but **website visitors, WhatsApp, Slack, phone calls, etc. need a public HTTPS address.**

### Option A: Vercel + Supabase (recommended)
1. **Supabase**: create a project. In *Connect*, copy two connection strings:
   * the **transaction pooler** (port `6543`) → `DATABASE_URL` (used by the app)
   * the **session pooler or direct connection** (port `5432`) → `DATABASE_MIGRATION_URL` (used for migrations)
2. **Vercel**: import the repository. The framework is detected as Next.js; `vercel.json` sets the build command to `npm run vercel-build`, which applies database migrations and then builds.
3. Add the environment variables in *Vercel → Project → Settings → Environment Variables*: `DATABASE_URL`, `DATABASE_MIGRATION_URL`, one AI key (`GEMINI_API_KEY` or `ANTHROPIC_API_KEY`) and `CRON_SECRET` (any long random string). `PUBLIC_URL` defaults to your production domain; set it if you use a custom domain.
4. Deploy, then open `https://<your-domain>/app` to create the owner account.

Scheduled jobs (email polling, promise reminders, retention, audits, knowledge refresh) run through Vercel Cron (`vercel.json` → `/api/cron/*`), protected by `CRON_SECRET`. Some run every 5 minutes, which needs a Vercel plan that allows it (Hobby allows daily jobs only). Long tasks such as website crawls keep running after the response through Next's `after()`.

### Option B: your own server (VPS, Render, Railway, Fly.io)
```bash
git clone https://github.com/Lakshya2468/parley.git && cd parley && npm ci
cp .env.example .env    # set DATABASE_URL (any Postgres 15+), an AI key, PUBLIC_URL, TRUST_PROXY=1
npm run db:migrate && npm run build
npm start               # listens on :4321; run it under pm2 or systemd
```
Put it behind HTTPS with [Caddy](https://caddyserver.com) (`reverse_proxy 127.0.0.1:4321`). On a long-running server the email poller and hourly jobs run in-process, so cron is optional.

Without `DATABASE_URL` the embedded database is used: fine for one server with a persistent disk (set `BEYOND_DATA_DIR`), but use Postgres for anything you can't afford to lose.

### Required for production
| Variable | Why |
|---|---|
| `DATABASE_URL` | Postgres (Supabase transaction pooler on Vercel) |
| `PUBLIC_URL=https://support.yourcompany.com` | Webhooks, Twilio signature checks, invite links, SSO, outbound calls (automatic on Vercel's production domain) |
| `CRON_SECRET` | Enables the scheduled-job endpoints |
| `BEYOND_ENCRYPTION_KEY` | Encrypts connected accounts and channel tokens in the database |
| `SMTP_URL` | Password resets, invites and promise reminders by email |
| `TRUST_PROXY=1` | Real visitor IPs for rate limiting behind your own proxy (automatic on Vercel) |

---

## 5. Connect channels

**Integrations** in the sidebar shows everything you can connect. With the app settings below in place, WhatsApp, Instagram, Messenger, Slack and Google Calendar connect with one click: sign in, pick the account, done. *Test connection* checks it and says how to fix what is wrong.

| One-click sign-in | Create an app at | Variables |
|---|---|---|
| Google Calendar and Meet | [Google Cloud](https://console.cloud.google.com/apis/credentials) (enable the Calendar API) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| WhatsApp, Instagram, Messenger | [Meta for Developers](https://developers.facebook.com/apps) | `META_APP_ID`, `META_APP_SECRET`, `META_VERIFY_TOKEN` |
| Slack | [Slack API](https://api.slack.com/apps) | `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET` |

The redirect and webhook addresses to paste into each app are shown under *Integrations → Set up*. Google asks for app verification, and Meta for app review, before people outside your own test accounts can connect.

To use your own tokens instead, open **Agent → Channels**. Each card has step-by-step instructions and shows the exact webhook URL to paste. Summary:

| Channel | You need | Notes |
|---|---|---|
| Website | nothing | Script tag, inline iframe or share link. Optional: allowed domains, verified users (`Beyond.identify`) |
| **Telegram** | a bot token from [@BotFather](https://t.me/BotFather) | Easiest to try. Beyond registers the webhook itself (needs `PUBLIC_URL`) |
| Slack | Slack app (bot token + signing secret) | Answers DMs and @mentions in threads |
| WhatsApp | Meta app with WhatsApp (phone number ID, token, app secret) | Paste the callback URL + verify token shown in Beyond |
| Messenger / Instagram | Meta app + Page token + app secret | Same webhook flow as WhatsApp |
| Email | IMAP/SMTP mailbox (Gmail: app password) or an inbound-parse webhook | Skips auto-replies and newsletters; replies in-thread |
| Phone & SMS | Twilio number (Account SID, auth token) | Inbound calls with transfer to a person, outbound calls, voicemail, SMS |
| API / MCP | an API key (Settings → API & MCP) | REST `/api/v1/*`, MCP at `/mcp` for Claude/ChatGPT |

Helpdesks for handoff tickets (Actions → Hand off to a human): Zendesk, Freshdesk, HubSpot, Salesforce, Intercom, Zoho Desk, Gorgias, Help Scout, Odoo.

---

## 6. Configuration reference

All settings live in `.env` (see `.env.example` for the full commented list).

| Variable | Default | Purpose |
|---|---|---|
| `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` | none | AI provider key (one is enough) |
| `BEYOND_PROVIDER` | auto | Force `gemini` or `claude` when both keys are set |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `BEYOND_MODEL` | see `.env.example` | Model choice |
| `DATABASE_URL` | none | Postgres connection string. Empty: embedded PGlite under `BEYOND_DATA_DIR` |
| `DATABASE_MIGRATION_URL` | `DATABASE_URL` | Direct/session connection used by `npm run db:migrate` |
| `BEYOND_AUTO_MIGRATE` | off | Also run migrations when a production server boots |
| `PUBLIC_URL` | Vercel production domain | Public HTTPS address (needed for channels) |
| `TRUST_PROXY` | off | Set `1` behind your own reverse proxy |
| `CRON_SECRET` | none | Protects `/api/cron/*` |
| `BEYOND_DATA_DIR` | `./data` | Where the embedded database lives |
| `BEYOND_SIGNUPS` | off | Let anyone sign up at `/signup` (hosted SaaS) |
| `BEYOND_METERED` | on | Enforce plan message-credit limits (`0` = unlimited) |
| `BEYOND_SELF_HOSTED` | off | Allow plan changes and credits without Stripe in production |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_<PLAN>`, `STRIPE_CREDIT_PRICE_PER_1000` | none | Optional paid plans, top-ups, auto-recharge |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | none | Optional single sign-on (Okta, Entra ID, Google Workspace…) |
| `BEYOND_ENCRYPTION_KEY` | none | Encrypts stored credentials. Don't change it once set |
| `GOOGLE_CLIENT_*`, `META_APP_*`, `META_VERIFY_TOKEN`, `SLACK_*` | none | One-click integrations (see section 5) |
| `SMTP_URL`, or `SMTP_HOST`/`PORT`/`USER`/`PASS`, and `SMTP_FROM` | none | Beyond's own email |
| `BEYOND_CONTACT_EMAIL` | owner's email, not shown | Address on the contact page; also told about new contact form messages |
| `BEYOND_DEMO_AGENT` | the first account's agent | Agent in the landing-page demo bubble. Contact form messages go to its workspace |

---

## 7. Features

| Area | What you get |
|---|---|
| **Knowledge** | Text, files (PDF, Word, Markdown, CSV, JSON, HTML), single pages, whole-site crawl (sitemap or links, include/exclude, scheduled refresh), Notion, Q&A pairs. Answers cite sources. |
| **Procedures** | Plain-language playbooks with conditions, required steps and limits, plus 4 templates. |
| **Actions** | Human handoff, lead capture, booking (Google Calendar with Meet links, real Calendly slots, or any link), Slack alerts, custom API calls, Shopify, Stripe, HubSpot. Risky actions ask the customer to confirm first. |
| **Promises** | When the AI or a teammate tells a customer something will be done by a certain time, Beyond records it with an owner and deadline, reminds the owner by email or Slack, closes it when it is done, flags what is late, and shows the customer a "due by" note. Optional automatic update to the customer when a deadline slips (off by default). |
| **Rich replies** | Buttons, cards, product lists, forms, status trackers in the chat. |
| **Helpdesk** | Inbox, live takeover, routing rules, teams, macros, tags, custom statuses, notes, AI-drafted replies, CSAT, business hours, external helpdesk tickets. |
| **Channels** | Website, Slack, WhatsApp, Messenger, Instagram, Telegram, email, phone (inbound + outbound), SMS, REST API, MCP. |
| **Quality** | Test questions + simulated customers graded by an AI judge, answer traces, version history with rollback. |
| **Analytics** | Volume, AI resolution rate, handoffs, response times, CSAT, AI-labelled topics & sentiment, knowledge gaps. |
| **Backstage** | AI analyst: ask about your customers in plain English; it proposes fixes you test and approve. Daily audits. |
| **Platform** | Workspaces, roles & permissions, invites, SSO, audit log, API keys, signed webhooks, plans/credits with auto-recharge, white-label, PII redaction, data retention, embed-domain allowlist, rate limits. |

---

## 8. Project structure

```
beyond/
├── src/
│   ├── app/                    Next.js App Router
│   │   ├── (site)/             Marketing pages, login, setup, signup, invites (server-rendered)
│   │   ├── (dashboard)/app/    Dashboard: home, inbox, promises, leads, analytics, integrations, backstage, settings, agents/[id]/[tab]
│   │   ├── (widget)/widget/    The chat widget page (loaded in an iframe by embed.js)
│   │   ├── api/[...path]       All JSON APIs (dashboard, public widget, REST v1) · api/cron/[job]
│   │   ├── channels/[...path]  Channel webhooks (Slack, Meta, Telegram, Twilio, email)
│   │   └── mcp · webhooks/stripe · auth/sso · sitemap.xml · robots.txt · llms.txt
│   ├── proxy.ts                Widget CSP frame-ancestors from each agent's allowed domains
│   ├── server/                 Backend (server-only)
│   │   ├── dispatch.ts         Router: auth, CSRF, workspace resolution, error handling
│   │   ├── engine.ts           One conversation turn (shared by every channel)
│   │   ├── ai/                 gemini.ts · claude.ts agent loops (streaming + tool calls) · index.ts
│   │   ├── actions.ts          Actions/tools the AI can call + rich UI blocks
│   │   ├── helpdesk.ts         Messages, handoff, routing, schedules, leads, CSAT
│   │   ├── promises.ts         Finding, reminding and closing promises
│   │   ├── integrations/       google · calendar · meta-connect · 9 external helpdesks
│   │   ├── channels/           slack · meta · telegram · twilio · email
│   │   ├── knowledge.ts · retrieval.ts · quality.ts · analytics.ts · backstage.ts · jobs.ts · mcp.ts
│   │   ├── auth.ts · platform.ts (audit, webhooks, billing, safeFetch) · limits.ts (rate limits)
│   │   ├── db/                 Drizzle schema + client (Postgres or PGlite) · repo.ts: queries
│   │   └── routes/             auth · dashboard · public · v1
│   ├── components/             dashboard/* and widget/* (React client components)
│   ├── site/                   Marketing page content and chrome
│   └── styles/                 Tailwind entry points + the design system (tokens, components)
├── drizzle/                    SQL migrations (npm run db:generate after changing the schema)
├── public/                     embed.js, favicon, static site images
├── scripts/demo/              The sample shop, and the scripts that capture the site's screenshots and film
└── tests/                      Vitest: end-to-end tests with mocked third-party APIs
```

---

## 9. Running the tests

```bash
npm test          # Vitest: end-to-end + unit tests (one to two minutes)
npm run typecheck
npm run lint
```

`npm test` starts **mocked** Slack/Meta/Telegram/Twilio/Calendly/Stripe/helpdesk APIs on port 4398 and a throwaway Beyond server on port 4397 (its own temporary database and `.next-test` build folder, demo mode), so no real accounts or keys are needed and your `data/` folder is never touched.

| File | Covers |
|---|---|
| `tests/channels.e2e.test.ts` | Slack, WhatsApp, Messenger, Telegram, voice (incl. transfer), SMS, email, human replies, signed webhooks |
| `tests/extras.e2e.test.ts` | 9 helpdesk integrations, outbound calls, top-ups, auto-recharge, storage |
| `tests/platform.e2e.test.ts` | Promises, one-click connections, password reset, permissions |
| `tests/launch.e2e.test.ts` | Embedding on other sites, free plan limits, the contact form, bad input |
| `tests/engine.int.test.ts` | Confirmed actions, Google Calendar booking, follow-up questions |
| `tests/promises.unit.test.ts` | Finding promises, deadlines, time zones, meeting slots |
| `tests/extras.unit.test.ts` | Calendly slots, Stripe-charged auto-recharge |
| `tests/ai.unit.test.ts` | Backup AI model, and recovery after a rejected key |
| `tests/site.unit.test.ts` | Whose agent the public website uses |

### The sample shop, screenshots and film
`npx tsx scripts/demo/server.ts` runs Beyond on port 4401 with an invented shop and a sandbox in place of Google, Meta and Slack. It never touches `data/`. The site's images and film are captured from it, so you can make them again after changing the design or adding an AI key:

```bash
npm i --no-save puppeteer-core sharp @ffmpeg-installer/ffmpeg
npm run build && npx tsx scripts/demo/server.ts --prod     # leave this running
NODE_OPTIONS=--conditions=react-server npx tsx scripts/demo/shots.ts
NODE_OPTIONS=--conditions=react-server npx tsx scripts/demo/film.ts
NODE_OPTIONS=--conditions=react-server npx tsx scripts/demo/film-cut.ts
```

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| Install or build errors | Update Node to 22.11+ (`node -v`), then `rm -rf node_modules && npm install` |
| "Demo mode" in the dashboard | No valid AI key in `.env`, or you didn't restart after editing it |
| Replies are slow or "a lot of questions right now" | Gemini free tier is busy; it falls back automatically. Use a paid key for production |
| Port 4321 already in use | Run `npx next dev -p 4322` |
| `DATABASE_URL is not set` during a Vercel build | Add your Supabase connection strings in the Vercel project settings |
| Channel webhooks never arrive | `PUBLIC_URL` must be a public **HTTPS** address the platform can reach |
| Widget doesn't show on my site | Check *Channels → Website → Security → Allowed domains* and the browser console |
| Forgot the password | Use *Forgot password* on the sign-in page (needs `SMTP_URL`). Without email, ask another owner to invite you again, or (local embedded database only) stop the server, delete `data/` (removes all data) and set up again |

---

## 11. Working on this with Claude Code

This repo includes a **`CLAUDE.md`** that explains the architecture, conventions and how to run and test things, so Claude can start working immediately.

1. Install [Claude Code](https://claude.com/claude-code) (or use the Claude desktop app's Code tab).
2. Clone the repo and open the folder in Claude Code.
3. Ask, for example:
   * *"Read CLAUDE.md and README.md, then set this project up and run it for me."*
   * *"Add a Discord channel following the pattern in src/server/channels/telegram.ts."*
   * *"Deploy this to Vercel with Supabase using section 4 of the README."*

Claude will need *you* to paste API keys into `.env` yourself. Never paste keys into chat or commit them.

---

## 12. Contributing and license

Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

Beyond is licensed under the [GNU Affero General Public License v3.0](LICENSE). You can use it, change it and host it, including for your business. If you change it and let other people use your version over a network, you must offer them its source code under the same license.

Chatbase and the other products named here are trademarks of their owners, and Beyond isn't affiliated with them.

---

### Before going to production
* Use Postgres (`DATABASE_URL`) and turn on Supabase's daily backups / point-in-time recovery.
* State that must hold across instances (sessions, rate limits, webhook de-duplication, live events) lives in Postgres, so Beyond scales horizontally on Vercel.
* Row Level Security is enabled on every table with no policies: Supabase's anon/authenticated keys can't read anything; the app connects as the table owner.
* Each channel needs its own provider account (Meta app review for WhatsApp/Messenger/Instagram, a Slack app, a Twilio number, a mailbox).
* Compliance certifications (SOC 2, HIPAA…) belong to your organisation and hosting, not to this code.
