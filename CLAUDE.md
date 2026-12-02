# CLAUDE.md: guide for AI coding agents working on Parley

Parley is a self-hosted customer-support AI platform (a Chatbase-style product): agents with knowledge, procedures and actions, deployed to web/WhatsApp/Messenger/Instagram/Slack/Telegram/email/phone, with a built-in helpdesk. Read `README.md` for the user-facing overview.

## Setup & run
* Node.js **22.9+** is required (uses built-in `node:sqlite` and `node --env-file-if-exists`). Check `node -v` first.
* `npm install`, then `cp .env.example .env`. The **user** must paste their own `GEMINI_API_KEY` or `ANTHROPIC_API_KEY` into `.env`. Never ask them to paste keys into chat, and never commit `.env`.
* `npm start` → http://localhost:4321 (dashboard at `/app`; the first visit creates the owner account). `npm run dev` restarts on change.
* Without an AI key the app runs in **demo mode** (retrieval-only answers); everything else works. That's useful for fast testing.

## Architecture (where things live)
* `server.js`: http server, router mounting, security headers, **CSRF** (dashboard writes require header `x-requested-with: parley`), workspace resolution (`x-workspace-id` header or `?ws=` for SSE), widget CSP `frame-ancestors` from the agent's allowed domains.
* `lib/http.js`: tiny router (`createRouter`), `readJson`/`readRaw`, cookies, `json()`/`text()`/`sse()`, `fail(status,msg)` throws `HttpError`, `rateLimit()`.
* `lib/store.js`: in-memory collections persisted to **SQLite** (`data/parley.db`, table `docs(col,id,data)`) or JSON (`PARLEY_STORE=json`). API: `all/find/one/get/insert/update/remove/cap/touch`. **After mutating a document in place, call `S.touch(doc)`** (cheap: writes only that record) or `S.touch()` (full diff, slower). Ids are `prefix_hex` and the prefix maps to the collection (`agt` agents, `cnv` conversations, `wsp` workspaces, …).
* `lib/models.js`: defaults + migrations (`newAgent`, `newWorkspace`, `newConversation`, `migrate*`), agent version snapshots.
* `lib/engine.js`: **one conversation turn, used by every channel**: forms/confirmations → user message → human-owned check → credits → retrieval → system prompt (instructions + procedures + channel style) → AI agent loop with tools → assistant message with `trace`. `reply()` collects a full answer for non-streaming channels.
* `lib/ai/`: `gemini.js` (Google Interactions API via `@google/genai`: `interactions.create`, steps `user_input`/`model_output`/`thought`/`function_call`/`function_result`, model fallback chain with first-output deadline), `claude.js` (Anthropic Messages API streaming manual tool loop, default `claude-opus-5-5`, server-side refusal fallback), `index.js` (provider selection, `run`, `complete`, `completeJson`, `AiError` kinds: unavailable/auth/busy/error).
* `lib/actions.js`: `buildTools(agent, channel)` returns tools `{name, description, parameters, run, confirm?}`; `makeExecutor` handles **confirm-gated** actions (stores `conv.pending`, shows a confirm UI block). `show_ui` renders rich blocks on web.
* `lib/helpdesk.js`: messages (`addMessage`), status changes, escalation/handoff, routing rules, business hours/presence, leads, CSAT, `registerDelivery(channel, fn)` for human replies; `lib/integrations/helpdesks.js`: external ticket creation (9 providers).
* `lib/channels/*`: each exports `mount(router)`, verifies the platform's signature, uses `findOrStart` + `engine.reply`, and registers delivery for human replies.
* `lib/knowledge.js` (importers, crawler, Notion, PDF/DOCX) · `lib/retrieval.js` (chunking, cached BM25 `search`).
* `lib/quality.js` (tests, simulations, AI judge, suggestions) · `lib/analytics.js` · `lib/backstage.js` (operator AI with tools) · `lib/jobs.js` (email polling, retention, audits, refresh) · `lib/mcp.js` (MCP server, JSON-RPC over HTTP) · `lib/platform.js` (audit log, webhooks, plans/credits/auto-recharge, `safeFetch` SSRF guard, PII redaction) · `lib/auth.js` (scrypt passwords, sessions, roles/permissions, API keys, OIDC).
* `routes/`: `auth.js`, `dashboard.js` (session + permission-checked: always call `A.require(ctx, "perm")`, and `audit()` mutations), `public.js` (widget; conversation access needs `conversationId` + `token`), `v1.js` (REST, API-key auth).
* `public/`: vanilla JS, no build. Dashboard = `app.html` + `js/app/*.js` (ES modules; `core.js` has `api()`, `modal()`, `toast()`, form helpers). Widget = `widget.html` + `js/widget.js`; loader = `embed.js`. Shared CSS tokens in `css/base.css`.

## Conventions
* Plain ES modules, no TypeScript, no framework, no bundler. Keep dependencies minimal.
* Outbound HTTP to user-supplied URLs must go through `safeFetch` (blocks private networks unless `PARLEY_ALLOW_PRIVATE_URLS=1`).
* Secrets in agent action/channel configs are masked as `••••xxxx` by the dashboard API and merged back on save (`mergeSecrets`). Keep that pattern for new secret fields (key names matching `/token|secret|pass|key|webhookUrl/i` are masked).
* New channel: copy `lib/channels/telegram.js`, mount it in `server.js`, add a card to `CHANNELS` in `public/js/app/agent.js`, and allow its name in `PUT /api/agents/:id/channels/:name`.
* New action type: add to `ACTION_TYPES` and the `switch` in `buildTools` (`lib/actions.js`), plus field labels in `ACTION_FIELDS` (`public/js/app/agent.js`).
* UI copy: short, plain, sentence case.

## Testing
* Syntax check everything: `for f in server.js lib/*.js lib/*/*.js routes/*.js public/js/app/*.js public/js/*.js; do node --check $f; done`
* Integration tests use mocked third-party APIs (instructions at the top of each file): `node tests/mock-platforms.cjs` (port 4398) + a throwaway server on port 4399 with its own `PARLEY_DATA_DIR`, then `tests/channels.e2e.mjs`, `tests/extras.e2e.mjs`, `tests/extras.unit.mjs`. Base-URL overrides used by tests: `SLACK_API_BASE`, `META_GRAPH_BASE`, `TELEGRAM_API_BASE`, `TWILIO_API_BASE`, `CALENDLY_API_BASE`, `STRIPE_API_BASE`, `PARLEY_TEST_API_BASE` (helpdesks).
* Never run tests against the real `data/` folder.

## Known limits
* Single-server design (in-memory data + SQLite). Multi-server needs a shared DB in `lib/store.js`.
* Third-party integrations are tested against mocks; first real use of each provider should be verified with real credentials.
