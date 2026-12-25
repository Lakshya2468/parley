# CLAUDE.md: guide for AI coding agents working on Beyond

Beyond is a customer-support AI platform (a Chatbase-style product): agents with knowledge, procedures and actions, deployed to web/WhatsApp/Messenger/Instagram/Slack/Telegram/email/phone, with a built-in helpdesk. Read `README.md` for the user-facing overview. Stack: **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4 + Drizzle ORM on Postgres (Supabase)**, deployed on Vercel. Also read `AGENTS.md`: this Next.js version differs from older training data; its docs are in `node_modules/next/dist/docs/`.

## Setup & run
* Node.js **22.11+**. `npm install`, then `cp .env.example .env`. The **user** must paste their own `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` into `.env`. Never ask them to paste keys into chat, and never commit `.env`.
* `npm run dev` → http://localhost:4321 (dashboard at `/app`; the first visit creates the owner account). Without `DATABASE_URL` an embedded Postgres (PGlite) is created under `./data/pglite` and migrated on start.
* Without an AI key the app runs in **demo mode** (retrieval-only answers); everything else works. That's useful for fast testing.
* Production: `npm run build && npm start`; on Vercel the build command is `npm run vercel-build` (migrations, then build).

## Architecture (where things live)
* **Routing.** All JSON APIs go through one catch-all, `src/app/api/[...path]/route.ts`, into `src/server/dispatch.ts` (a small router from `src/server/http.ts`: `createRouter`, `json()`, `text()`, `sse()`, `fail(status,msg)` throws `HttpError`). Channel webhooks: `src/app/channels/[...path]`. Also `mcp`, `webhooks/stripe`, `auth/sso`, `api/cron/[job]`.
* **Dispatch** handles auth (session cookie or API key), **CSRF** (dashboard writes need header `x-requested-with: beyond`), workspace resolution (`x-workspace-id` header, or `?ws=` for SSE), and errors. Route handlers live in `src/server/routes/`:
  * `auth.ts`.
  * `dashboard.ts`: always check permissions with `need(ctx, "perm")`, `agentFor` or `convFor`, and `audit()` every mutation.
  * `public.ts` (widget): conversation access needs `conversationId` + `token`.
  * `v1.ts`: REST, API-key auth.
  * `connect.ts`: integrations hub and one-click connections. OAuth callbacks land on `src/app/auth/connect/[...path]`.
* `src/proxy.ts`: widget CSP `frame-ancestors` from the agent's allowed domains.
* **Data**:
  * `src/server/db/schema.ts` holds the Drizzle tables (snake_case columns, JSONB for nested config); `db/index.ts` gives `getDb()`, `db()` and the Postgres/PGlite switch.
  * `src/server/repo.ts` holds the queries: `getAgent`, `patchAgent`, `getConv`, `patchConv`, `insertConv`, `insertLead`, … The `patch*` helpers write only the changed fields and update the in-memory object.
  * After changing the schema: `npm run db:generate` (writes `drizzle/*.sql`), and commit the migration.
* Ids are `prefix_hex` (`agt` agents, `cnv` conversations, `wsp` workspaces, …).
* `src/server/models.ts`: defaults (`newAgent`, `newWorkspace`, `newConversation`), agent version snapshots, `workspaceView`, `publicAgent`.
* `src/server/engine.ts`: **one conversation turn, used by every channel**. In order:
  1. forms and confirmations
  2. the user message
  3. the human-owned check
  4. credits
  5. retrieval
  6. the system prompt (instructions + procedures + channel style)
  7. the AI agent loop with tools
  8. the assistant message, with its `trace`

  `reply()` collects a full answer for non-streaming channels.
* `src/server/ai/`:
  * `gemini.ts`: Google Interactions API via `@google/genai`, with a model fallback chain.
  * `claude.ts`: Anthropic Messages API, a streaming manual tool loop, default `claude-opus-5-5`.
  * `index.ts`: provider selection, `run`, `complete`, `completeJson`, and `AiError` kinds (unavailable, auth, busy, error).
* `src/server/actions.ts`: `buildTools(agent, channel)` returns tools `{name, description, parameters, run, confirm?}`. `makeExecutor` handles **confirm-gated** actions: it stores `conv.pending` and shows a confirm UI block. `show_ui` renders rich blocks on web.
* `src/server/helpdesk.ts`:
  * messages (`addMessage`), status changes, escalation and handoff, routing rules, business hours and presence, leads, CSAT.
  * `channels/deliver.ts` sends human replies back out on each channel.
  * `integrations/helpdesks.ts` creates external tickets (9 providers).
* `src/server/promises.ts`: commitments made to customers. `findPromises` works on rules (no AI); with a key, AI also reads looser wording. Reminders and overdue handling run in the `promises` job.
* `src/server/integrations/{google,calendar,meta-connect}.ts`: OAuth connections and Google Calendar booking. Tokens are encrypted by `seal.ts` (`BEYOND_ENCRYPTION_KEY`). `channels/check.ts` is "Test connection". `mail.ts` sends Beyond's own email.
* `src/server/channels/*`: each verifies the platform's signature, uses `findOrStart` + `engine.reply`, and delivers human replies.
* **Serverless state** lives in Postgres, so it holds across instances:
  * `realtime.ts`: live events. Writers append to `events`; SSE readers poll it.
  * `limits.ts`: `rateLimit`, `releaseLimit` and webhook de-duplication with `firstTime`.
  * `background.ts`: `background(task)` uses Next's `after()` to run work after the response.
* Jobs (`jobs.ts`) run from `api/cron/[job]` on Vercel, and in-process from `src/instrumentation.ts` on a long-running server.
* Other modules:
  * `knowledge.ts`: importers, crawler, Notion, PDF/DOCX. `retrieval.ts`: chunking and cached BM25 `search`.
  * `quality.ts`: tests, simulations, AI judge, suggestions. Also `analytics.ts` and `backstage.ts` (the operator AI with tools).
  * `mcp.ts`: the MCP server, JSON-RPC over HTTP.
  * `platform.ts`: audit log, outgoing webhooks, plans, credits and auto-recharge, the `safeFetch` SSRF guard, PII redaction.
  * `auth.ts`: scrypt passwords, sessions, roles and permissions, API keys, OIDC.
* **Frontend.** There are three route groups, each its own root layout and CSS bundle: `(site)`, `(dashboard)` and `(widget)`.
  * Dashboard pages are thin server `page.tsx` files that render client components from `src/components/dashboard/`:
    * `core.ts`: `api()`, `stream()`, `connectLive()`/`onLive()`, `watchJob()`, formatters.
    * `ui.tsx`: `toast()`, `modal()`, `confirmDialog()`, form fields, icons.
    * `context.tsx`: `useDash()` and `useLoad()`.
    * `shell.tsx`: sidebar and navigation.
    * `agent/*`: one file per agent tab.
  * Widget: `src/components/widget/chat.tsx`. Loader: `public/embed.js`.
* **Styles.**
  * `src/styles/{site,app,widget}/` hold the design system (tokens and component classes) in `@layer components`.
  * Tailwind utilities sit on top, with no preflight. Use the existing component classes (`btn`, `card`, `field`, `pill`, …) and Tailwind for one-off spacing and layout.

## Conventions
* TypeScript everywhere; server code imports `server-only`. Keep dependencies minimal.
* Outbound HTTP to user-supplied URLs must go through `safeFetch` (blocks private networks unless `BEYOND_ALLOW_PRIVATE_URLS=1`).
* Secrets in agent action/channel configs are masked as `••••xxxx` by the dashboard API and merged back on save (`mergeSecrets`). Keep that pattern for new secret fields (key names matching `/token|secret|pass|key|webhookUrl/i` are masked).
* **New channel:**
  1. Copy `src/server/channels/telegram.ts` and mount it in `dispatch.ts`.
  2. Add a card to `CHANNELS` in `src/components/dashboard/agent/channels.tsx`.
  3. Allow its name in `PUT /api/agents/:id/channels/:name`.
* **New action type:**
  1. Add it to `ACTION_TYPES` and to the `switch` in `buildTools` (`src/server/actions.ts`).
  2. Add field labels to `ACTION_FIELDS` in `src/components/dashboard/agent/actions.tsx`.
* UI copy: short, plain, sentence case.

## Testing
* `npm run typecheck`, `npm run lint`, `npm run build`.
* `npm test`, which takes one to two minutes. Vitest's global setup (`tests/support/global-setup.ts`) starts:
  * mock third-party APIs on port 4398
  * a throwaway `next dev` on port 4397, with a temporary `BEYOND_DATA_DIR`, the `.next-test` build folder, demo mode and the mock base URLs
* `scripts/demo/`: a sample shop on port 4401 (`server.ts`, seeded by `seed.ts`) and the capture scripts for the site's images (`shots.ts` → `public/site/img`, sizes in `src/site/shots.json`) and film (`film.ts`, `film-cut.ts` → `public/site/film`). Site images must be real captures, never mockups.
* Base-URL overrides the tests use: `GOOGLE_API_BASE`, `GOOGLE_OAUTH_BASE`, `SLACK_API_BASE`, `META_GRAPH_BASE`, `TELEGRAM_API_BASE`, `TWILIO_API_BASE`, `CALENDLY_API_BASE`, `STRIPE_API_BASE`, `BEYOND_TEST_API_BASE` (helpdesks).
* Never run tests against the real `data/` folder.

## Known limits
* Third-party integrations are tested against mocks; first real use of each provider should be verified with real credentials.
* Live updates poll Postgres about once a second per open dashboard or widget stream; fine at small and medium scale. Swap `realtime.ts` for Supabase Realtime or Redis if needed.
