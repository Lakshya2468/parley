# Parley

**AI customer-support agents that answer _and_ get things done.** Train an agent on your own content, give it step-by-step procedures and real actions (refunds, bookings, order lookups, API calls), put it on your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email and phone, and let your team take over in a built-in helpdesk.

Self-hosted. Works with **Google Gemini (free tier)** or **Anthropic Claude**. No database server needed.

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

---

## 1. Quick start (10 minutes)

### Requirements
| Tool | Version | Check with |
|---|---|---|
| [Node.js](https://nodejs.org) | **22.9 or newer** (22 LTS or 24 LTS recommended) | `node -v` |
| [Git](https://git-scm.com) | any | `git --version` |

> Parley uses Node's built-in SQLite (`node:sqlite`) and `--env-file-if-exists`, so older Node versions won't work.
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

Start it:
```bash
npm start
```

You should see:
```
  Parley is running → http://127.0.0.1:4321
  Dashboard        → http://127.0.0.1:4321/app  (first visit: create the owner account)
  Answers          → Gemini (gemini-4-hydrogen)
```

Open **http://localhost:4321/app** → you'll be asked to **create the owner account and workspace** (first visit only). A demo agent, "Parley Guide", is created for you.

> **No key?** Parley still runs in *demo mode*: answers quote the closest passage from your knowledge instead of writing a reply. Everything else works.

For development with auto-restart: `npm run dev`.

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
* Restart Parley after changing `.env`.

---

## 3. First steps in the dashboard

1. **Agents → Knowledge**: add your content (paste text, upload PDF/Word files, crawl your website, import Notion, or write Q&A pairs).
2. **Playground**: chat with the agent; the "Last answer, explained" card shows which knowledge and actions were used.
3. **Procedures**: start from a template (refunds, identity check, subscription change, password reset).
4. **Actions**: turn on human handoff, lead capture, booking, or connect your own API, Shopify, Stripe, HubSpot.
5. **Appearance**: name, colours, avatar, welcome message, suggested questions.
6. **Channels → Website**: copy the script tag into your site:
   ```html
   <script src="https://YOUR-PARLEY-HOST/embed.js" data-agent="agt_xxxxxxxx" defer></script>
   ```
7. **Tests**: add a few test questions and run them before going live.
8. **Settings → Members**: invite teammates (Owner, Admin, Builder, Support agent, Viewer, or custom roles).

---

## 4. Put it online

Locally the dashboard works fine, but **website visitors, WhatsApp, Slack, phone calls, etc. need a public HTTPS address.**

### Option A: any Linux server / VPS (recommended)
```bash
# on the server (Ubuntu example)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt-get install -y nodejs git
git clone https://github.com/Lakshya2468/parley.git && cd parley && npm install --omit=dev
cp .env.example .env && nano .env      # set GEMINI_API_KEY, PUBLIC_URL, HOST=0.0.0.0, TRUST_PROXY=1
npm start                              # or run under pm2 / systemd (below)
```
Put it behind HTTPS with [Caddy](https://caddyserver.com) (automatic certificates):
```
# /etc/caddy/Caddyfile
support.yourcompany.com {
    reverse_proxy 127.0.0.1:4321
}
```
Keep it running with **pm2**: `npm i -g pm2 && pm2 start "npm start" --name parley && pm2 save && pm2 startup`.

### Option B: Render / Railway / Fly.io
* Start command: `npm start` · Node 22+
* Environment variables: same as `.env` (at least `GEMINI_API_KEY`, `PUBLIC_URL`, `HOST=0.0.0.0`, `TRUST_PROXY=1`)
* **Attach a persistent disk** and set `PARLEY_DATA_DIR` to it (e.g. `/data`). Otherwise your data is lost on every deploy.

### Required for production
| Variable | Why |
|---|---|
| `PUBLIC_URL=https://support.yourcompany.com` | Webhooks, Twilio signature checks, invite links, SSO, outbound calls |
| `HOST=0.0.0.0` | Listen on all interfaces (default is 127.0.0.1) |
| `TRUST_PROXY=1` | Real visitor IPs for rate limiting behind a proxy |

Back up `data/parley.db` regularly (it's a single SQLite file).

---

## 5. Connect channels

Open **Agent → Channels**. Each card has step-by-step instructions and shows the exact webhook URL to paste. Summary:

| Channel | You need | Notes |
|---|---|---|
| Website | nothing | Script tag, inline iframe or share link. Optional: allowed domains, verified users (`Parley.identify`) |
| **Telegram** | a bot token from [@BotFather](https://t.me/BotFather) | Easiest to try. Parley registers the webhook itself (needs `PUBLIC_URL`) |
| Slack | Slack app (bot token + signing secret) | Answers DMs and @mentions in threads |
| WhatsApp | Meta app with WhatsApp (phone number ID, token, app secret) | Paste the callback URL + verify token shown in Parley |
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
| `PARLEY_PROVIDER` | auto | Force `gemini` or `claude` when both keys are set |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS`, `PARLEY_MODEL` | see `.env.example` | Model choice |
| `PORT` / `HOST` | `4321` / `127.0.0.1` | Where the server listens |
| `PUBLIC_URL` | none | Public HTTPS address (needed for channels) |
| `TRUST_PROXY` | off | Set `1` behind a reverse proxy |
| `PARLEY_DATA_DIR` | `./data` | Where `parley.db` lives |
| `PARLEY_STORE` | `sqlite` | `sqlite` or `json` |
| `PARLEY_METERED` | off | Enforce plan message-credit limits |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_<PLAN>`, `STRIPE_CREDIT_PRICE_PER_1000` | none | Optional paid plans, top-ups, auto-recharge |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | none | Optional single sign-on (Okta, Entra ID, Google Workspace…) |
| `PARLEY_DEMO_AGENT` | first agent | Agent shown in the landing-page demo bubble |

---

## 7. Features

| Area | What you get |
|---|---|
| **Knowledge** | Text, files (PDF, Word, Markdown, CSV, JSON, HTML), single pages, whole-site crawl (sitemap or links, include/exclude, scheduled refresh), Notion, Q&A pairs. Answers cite sources. |
| **Procedures** | Plain-language playbooks with conditions, required steps and limits, plus 4 templates. |
| **Actions** | Human handoff, lead capture, booking (real Calendly slots or any link), Slack alerts, custom API calls, Shopify, Stripe, HubSpot. Risky actions ask the customer to confirm first. |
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
parley/
├── server.js               HTTP server: routing, security headers, CSRF, workspaces, widget CSP
├── lib/
│   ├── engine.js           One conversation turn (shared by every channel)
│   ├── ai/                 gemini.js · claude.js agent loops (streaming + tool calls) · index.js provider switch
│   ├── actions.js          Actions/tools the AI can call + rich UI blocks
│   ├── helpdesk.js         Messages, handoff, routing, schedules, leads, CSAT
│   ├── integrations/       helpdesks.js: Zendesk, Freshdesk, HubSpot, Salesforce, Intercom, Zoho, Gorgias, Help Scout, Odoo
│   ├── channels/           slack · meta (WhatsApp/Messenger/Instagram) · telegram · twilio (voice/SMS) · email
│   ├── knowledge.js        Importers + website crawler · retrieval.js: chunking + BM25 search
│   ├── quality.js          Tests, simulations, AI judge, suggestions · analytics.js · backstage.js
│   ├── auth.js             Users, sessions, roles, API keys, SSO · platform.js: audit, webhooks, billing, safe fetch
│   ├── store.js            Storage (SQLite by default) · models.js: defaults & migrations · jobs.js: background jobs
│   └── mcp.js              MCP server
├── routes/                 auth.js · dashboard.js · public.js (widget) · v1.js (REST API)
├── public/                 index.html (landing) · app.html + js/app/* (dashboard) · widget.html + js/widget.js · embed.js
└── tests/                  End-to-end tests with mocked third-party APIs
```

No build step and no framework: plain Node.js ES modules on the server and vanilla JS in the browser. Dependencies: `@anthropic-ai/sdk`, `@google/genai`, `unpdf`, `mammoth`, `imapflow`, `nodemailer`, `mailparser`.

---

## 9. Running the tests

The tests run against a local server with **mocked** Slack/Meta/Telegram/Twilio/Calendly/Stripe/helpdesk APIs, so no real accounts are needed. Exact commands are at the top of each file:

| File | Covers |
|---|---|
| `tests/channels.e2e.mjs` | Slack, WhatsApp, Messenger, Telegram, voice, SMS, email, webhooks, human replies (needs an AI key) |
| `tests/extras.e2e.mjs` | 9 helpdesk integrations, outbound calls, top-ups, auto-recharge, SQLite (demo mode, fast) |
| `tests/extras.unit.mjs` | Calendly slots, Stripe auto-recharge |

Always start: `node tests/mock-platforms.cjs` (listens on :4398), then a test server on :4399 with its own temporary `PARLEY_DATA_DIR`.

---

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `Unknown option --env-file-if-exists` / `node:sqlite` not found | Update Node to 22.9+ (`node -v`) |
| "Demo mode" in the dashboard | No valid AI key in `.env`, or you didn't restart after editing it |
| Replies are slow or "a lot of questions right now" | Gemini free tier is busy; it falls back automatically. Use a paid key for production |
| Port 4321 already in use | Set `PORT=4322` in `.env` |
| Channel webhooks never arrive | `PUBLIC_URL` must be a public **HTTPS** address the platform can reach |
| Widget doesn't show on my site | Check *Channels → Website → Security → Allowed domains* and the browser console |
| Forgot the owner password | Stop Parley, delete `data/` (removes all data) and set up again, or ask another owner to invite you |
| `ExperimentalWarning: SQLite` in logs | Harmless; Node marks built-in SQLite as experimental |

---

## 11. Working on this with Claude Code

This repo includes a **`CLAUDE.md`** that explains the architecture, conventions and how to run and test things, so Claude can start working immediately.

1. Install [Claude Code](https://claude.com/claude-code) (or use the Claude desktop app's Code tab).
2. Clone the repo and open the folder in Claude Code.
3. Ask, for example:
   * *"Read CLAUDE.md and README.md, then set this project up and run it for me."*
   * *"Add a Discord channel following the pattern in lib/channels/telegram.js."*
   * *"Deploy this to a VPS with Caddy and pm2 using section 4 of the README."*

Claude will need *you* to paste API keys into `.env` yourself. Never paste keys into chat or commit them.

---

### Before going to production
* Run behind HTTPS with `PUBLIC_URL`, `HOST=0.0.0.0`, `TRUST_PROXY=1`, and back up `data/parley.db`.
* SQLite + in-memory data suits **one server**. Several servers behind a load balancer would need a shared database (e.g. Postgres) in `lib/store.js`.
* Each channel needs its own provider account (Meta app review for WhatsApp/Messenger/Instagram, a Slack app, a Twilio number, a mailbox).
* Compliance certifications (SOC 2, HIPAA…) belong to your organisation and hosting, not to this code.
