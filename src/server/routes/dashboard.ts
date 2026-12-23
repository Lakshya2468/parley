// Dashboard API (session-authenticated, permission-checked, audited).
import crypto from "node:crypto";
import { and, count, desc, eq, gt, ilike, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import * as A from "../auth";
import * as RT from "../realtime";
import * as AI from "../ai";
import { json, fail, sse, text, type Router, type Ctx } from "../http";
import { newAgent, snapshotAgent, versionsOf, getVersion, restorePatch, workspaceView, DEFAULT_APPEARANCE } from "../models";
import { audit, planAllows, sampleLocked, SAMPLE_LOCKED, PLANS, WEBHOOK_EVENTS, creditStatus, recharge, maybeRecharge, creditPrice, stripeApi, stripeEnabled, freeBillingAllowed } from "../platform";
import { addSource, extractFile, fetchPage, crawl, importNotion, refreshSource } from "../knowledge";
import { ACTION_TYPES } from "../actions";
import { PROCEDURE_TEMPLATES } from "../templates";
import { summary, staffReply, setStatus, handBackToAi, addMessage, createExternalTicket, forgetPrivacy } from "../helpdesk";
import { metrics, gaps, classify } from "../analytics";
import { runSuite, testSuggestion, applySuggestion } from "../quality";
import * as Backstage from "../backstage";
import { connect as telegramConnect } from "../channels/telegram";
import { placeCall } from "../channels/twilio";
import { callHttpAction } from "../actions";
import { HELPDESK_TARGETS } from "../integrations/helpdesks";
import { rateLimit } from "../limits";
import { background } from "../background";
import { forgetIndex } from "../retrieval";
import { seedAgent, baseUrl } from "./auth";
import {
  db, T, getAgent, getConv, patchAgent, patchConv, patchWorkspace, insertAgent, withSources, patchSource, bumpKnowledge, leadsOf, membersOf,
  type Agent, type Conversation, type SourceRow, type Workspace, type User,
} from "../repo";
import { SECRET_KEYS } from "../seal";
import { newId, now, errMsg, randomHex } from "../util";
import type { AgentAction } from "../types";

type Authed = Ctx & { workspace: Workspace; user: User };
const maskActions = (list: AgentAction[]) => list.map((x) => ({ ...x, config: maskConfig(x.config) }));
/** Mask secrets one level deep plus custom request headers, which often carry an API key. */
const maskConfig = (c: Record<string, any> = {}) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k,
  k === "headers" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([h, x]) => [h, SECRET_KEYS.test(h) || /^(authorization|cookie)$/i.test(h) ? mask(x) : x]))
    : SECRET_KEYS.test(k) && typeof v === "string" ? mask(v) : v]));
const mask = (v: unknown) => (typeof v === "string" && v.length > 4 ? "••••" + v.slice(-4) : v ? "••••" : v);
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);

function need(ctx: Ctx, perm?: string): asserts ctx is Authed {
  A.requireUser(ctx, perm);
}
async function agentFor(ctx: Ctx, id: string, perm = "agents.view") {
  need(ctx, perm);
  const a = await getAgent(id);
  if (!a || a.workspaceId !== ctx.workspace!.id) fail(404, "Agent not found");
  if (perm.endsWith(".manage") && !["GET", "HEAD", "DELETE"].includes(ctx.req.method) && (await sampleLocked(ctx.workspace!, a))) fail(402, SAMPLE_LOCKED);
  return a;
}
async function convFor(ctx: Ctx, id: string, perm = "inbox.view", messages = true) {
  need(ctx, perm);
  const c = await getConv(id, { messages });
  if (!c || c.workspaceId !== ctx.workspace!.id) fail(404, "Conversation not found");
  return c;
}
async function sourceFor(a: Agent, sid: string) {
  const [s] = await db().select().from(T.sources).where(and(eq(T.sources.id, sid), eq(T.sources.agentId, a.id)));
  if (!s) fail(404, "Source not found");
  return s;
}

// Agent as the dashboard sees it: secrets masked, heavy fields trimmed.
async function agentView(a: Agent, ctx: Ctx) {
  const channels = Object.fromEntries(Object.entries(a.channels || {}).map(([k, v]) => [k, Object.fromEntries(Object.entries(v || {}).map(([kk, vv]) => [kk, SECRET_KEYS.test(kk) && !/verifyToken|inboundToken/.test(kk) ? mask(vv) : vv]))]));
  const actions = maskActions(a.actions);
  const sources = (await withSources(a)).sources.map(({ content, pages, ...s }) => ({ ...s, pageCount: pages?.length, preview: (s.answer || content || pages?.[0]?.text || "").slice(0, 160) }));
  return {
    ...a, channels, actions, sources,
    security: { ...a.security, identitySecret: A.can(ctx, "settings.manage") ? a.security.identitySecret : mask(a.security.identitySecret) },
    versions: await versionsOf(a.id),
    status: a.status, ai: AI.status(a),
  };
}

// Keep stored secrets when the dashboard sends back a masked value.
function mergeSecrets(prev: Record<string, any> = {}, next: Record<string, any> = {}) {
  const out = { ...next };
  for (const [k, v] of Object.entries(next)) {
    if (typeof v === "string" && v.startsWith("••••")) out[k] = prev[k];
    else if (k === "headers" && v && typeof v === "object") out[k] = mergeSecrets(prev[k], v);
  }
  return out;
}

// ---------- background job progress (shared across instances) ----------
async function setJob(id: string, workspaceId: string, status: string, data: Record<string, unknown> = {}) {
  const row = { id, workspaceId, status, data, updatedAt: now() };
  await db().insert(T.jobs).values(row).onConflictDoUpdate({ target: T.jobs.id, set: { status, data, updatedAt: row.updatedAt } });
  await RT.toWorkspace(workspaceId, "job", { jobId: id, status, ...data });
}

const sourcesUrl = () => `${baseUrl()}/app/settings/billing`;

export function mount(r: Router) {
  // ---------- live events ----------
  r.get("/api/events", async (ctx) => {
    need(ctx);
    const ws = ctx.workspace, user = ctx.user;
    await RT.heartbeat(ws.id, user.id);
    const after = Number(ctx.req.headers.get("last-event-id") || 0) || null;
    return sse(async (_send, signal, write) => {
      await RT.follow([`ws:${ws.id}`], write, signal, { after, onTick: () => RT.heartbeat(ws.id, user.id) });
    }, ctx.req);
  });

  r.get("/api/catalog", (ctx) => {
    need(ctx);
    return json({ helpdeskTargets: HELPDESK_TARGETS, actionTypes: ACTION_TYPES, procedureTemplates: PROCEDURE_TEMPLATES, webhookEvents: WEBHOOK_EVENTS, plans: PLANS, defaultAppearance: DEFAULT_APPEARANCE });
  });

  // ---------- agents ----------
  r.get("/api/agents", async (ctx) => {
    need(ctx, "agents.view");
    const ws = ctx.workspace;
    const list = await db().select().from(T.agents).where(eq(T.agents.workspaceId, ws.id)).orderBy(T.agents.createdAt);
    const srcCounts = await db().select({ id: T.sources.agentId, n: count() }).from(T.sources).where(eq(T.sources.workspaceId, ws.id)).groupBy(T.sources.agentId);
    const convCounts = await db().select({ id: T.conversations.agentId, n: count() }).from(T.conversations)
      .where(and(eq(T.conversations.workspaceId, ws.id), gt(T.conversations.messageCount, 0), ne(T.conversations.channel, "test"))).groupBy(T.conversations.agentId);
    const sc = new Map(srcCounts.map((x) => [x.id, Number(x.n)])), cc = new Map(convCounts.map((x) => [x.id, Number(x.n)]));
    return json(list.map((a) => ({ id: a.id, name: a.name, accent: a.appearance.accent, status: a.status, sourceCount: sc.get(a.id) || 0, conversationCount: cc.get(a.id) || 0, updatedAt: a.updatedAt })));
  });
  r.post("/api/agents", async (ctx) => {
    need(ctx, "agents.manage");
    if (!(await planAllows(ctx.workspace, "agent"))) fail(402, "Your plan's agent limit is reached. Upgrade under Settings → Billing.");
    const b = await ctx.body();
    const a = b.template === "guide" ? await seedAgent(ctx.workspace) : await insertAgent(newAgent(ctx.workspace.id, { name: str(b.name, 80), instructions: b.instructions ? str(b.instructions, 50_000) : undefined }));
    await audit(ctx, "agent.create", a.id);
    return json(await agentView(a, ctx));
  });
  r.get("/api/agents/:id", async (ctx) => json(await agentView(await agentFor(ctx, ctx.params.id), ctx)));
  r.put("/api/agents/:id", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    const user = ctx.user!;
    const b = await ctx.body();
    const versioned = ["instructions", "procedures", "actions", "appearance", "strictKnowledge", "provider", "model", "effort"].filter((k) => k in b);
    if (versioned.length) await snapshotAgent(a, b.versionNote || `Edited ${versioned.join(", ")}`, user.id);
    const patch: Partial<Agent> = {};
    if ("name" in b) patch.name = str(b.name, 80).trim() || a.name;
    if ("instructions" in b) patch.instructions = str(b.instructions, 50_000);
    if ("provider" in b) patch.provider = ["auto", "gemini", "claude"].includes(b.provider) ? b.provider : "auto";
    if ("model" in b) patch.model = str(b.model, 100);
    if ("effort" in b) patch.effort = ["low", "medium", "high", "xhigh", "max"].includes(b.effort) ? b.effort : "low";
    if ("strictKnowledge" in b) patch.strictKnowledge = !!b.strictKnowledge;
    if ("status" in b) patch.status = b.status === "paused" ? "paused" : "live";
    if (b.appearance && typeof b.appearance === "object") patch.appearance = { ...a.appearance, ...b.appearance };
    if (b.security && typeof b.security === "object") {
      const { identitySecret: _i, ...sec } = b.security;
      patch.security = {
        ...a.security, ...sec,
        rateLimitPerMinute: Math.max(1, Math.min(1000, Number(sec.rateLimitPerMinute ?? a.security.rateLimitPerMinute) || 20)),
        requireIdentity: "requireIdentity" in sec ? !!sec.requireIdentity : a.security.requireIdentity,
        allowedDomains: (Array.isArray(sec.allowedDomains) ? sec.allowedDomains : a.security.allowedDomains || []).map((d: unknown) => String(d).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean).slice(0, 50),
        identitySecret: a.security.identitySecret,
      };
    }
    if (Array.isArray(b.procedures)) patch.procedures = b.procedures.slice(0, 100).map((p: any) => ({ id: p.id || newId("prc"), name: str(p.name || "Procedure", 80), trigger: str(p.trigger, 2000), steps: str(p.steps, 20_000), enabled: p.enabled !== false }));
    if (Array.isArray(b.actions)) patch.actions = b.actions.slice(0, 50).map((x: any): AgentAction => {
      const prev = a.actions.find((p) => p.id === x.id);
      if (!ACTION_TYPES[x.type]) fail(400, `Unknown action type ${x.type}`);
      return { id: x.id || newId("act"), type: x.type, enabled: x.enabled !== false, config: mergeSecrets(prev?.config, x.config || {}) };
    });
    if (Array.isArray(b.tests)) patch.tests = b.tests.slice(0, 200).map((t: any) => ({ id: t.id || newId("tst"), kind: t.kind === "simulation" ? "simulation" : "qa", name: str(t.name, 200), question: str(t.question, 4000), persona: str(t.persona, 4000), goal: str(t.goal, 4000), expected: str(t.expected, 4000), maxTurns: Math.max(1, Math.min(Number(t.maxTurns) || 4, 8)) }));
    patch.updatedAt = now();
    await patchAgent(a, patch);
    await audit(ctx, "agent.update", a.id, { fields: Object.keys(b) });
    return json(await agentView(a, ctx));
  });
  r.post("/api/agents/:id/rotate-secret", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "settings.manage");
    await patchAgent(a, { security: { ...a.security, identitySecret: crypto.randomBytes(24).toString("hex") } });
    await audit(ctx, "agent.rotate_secret", a.id);
    return json({ identitySecret: a.security.identitySecret });
  });
  r.delete("/api/agents/:id", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    await db().delete(T.agents).where(eq(T.agents.id, a.id)); // sources, versions, conversations, runs cascade
    forgetIndex(a.id);
    await audit(ctx, "agent.delete", a.id, { name: a.name });
    return json({ ok: true });
  });
  r.post("/api/agents/:id/duplicate", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    if (!(await planAllows(ctx.workspace!, "agent"))) fail(402, "Your plan's agent limit is reached.");
    const { sources: _s, _virtual: _v, ...row } = structuredClone(a);
    const copy = await insertAgent({ ...row, id: newId("agt"), name: `${a.name} (copy)`.slice(0, 80), channels: {}, knowledgeVersion: 0, createdAt: now(), updatedAt: now(), security: { ...a.security, identitySecret: randomHex(24) } });
    for (const s of await db().select().from(T.sources).where(eq(T.sources.agentId, a.id))) {
      await db().insert(T.sources).values({ ...s, id: newId("src"), agentId: copy.id });
    }
    await audit(ctx, "agent.duplicate", copy.id, { from: a.id });
    return json(await agentView(copy, ctx));
  });

  // ---------- versions ----------
  r.get("/api/agents/:id/versions/:vid", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id);
    const v = await getVersion(a.id, ctx.params.vid);
    if (!v) fail(404, "Version not found");
    return json({ ...v, snapshot: { ...v.snapshot, actions: maskActions(v.snapshot.actions || []), security: v.snapshot.security && { ...v.snapshot.security, identitySecret: mask(v.snapshot.security.identitySecret) } } });
  });
  r.post("/api/agents/:id/versions/:vid/restore", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    const v = await getVersion(a.id, ctx.params.vid);
    if (!v) fail(404, "Version not found");
    await snapshotAgent(a, "Before rollback", ctx.user!.id);
    const patch = restorePatch(v.snapshot);
    // Never bring back an old identity secret (it may have been rotated after a leak).
    if (patch.security) patch.security = { ...patch.security, identitySecret: a.security.identitySecret };
    await patchAgent(a, { ...patch, updatedAt: now() });
    await audit(ctx, "agent.rollback", a.id, { version: ctx.params.vid });
    return json(await agentView(a, ctx));
  });

  // ---------- knowledge ----------
  r.post("/api/agents/:id/sources", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "knowledge.manage");
    const ws = ctx.workspace!;
    const b = await ctx.body();
    let s: SourceRow;
    if (b.type === "qa") {
      const q = String(b.question || "").trim(), ans = String(b.answer || "").trim();
      if (!q || !ans) fail(400, "Question and answer are both required.");
      s = await addSource(a, { type: "qa", title: q.slice(0, 140), question: q.slice(0, 4000), answer: ans.slice(0, 50_000) });
    } else if (b.type === "text") {
      if (!String(b.content || "").trim()) fail(400, "Content is empty.");
      s = await addSource(a, { type: "text", title: str(b.title || "Pasted text", 140), content: str(b.content, 2_000_000) });
    } else if (b.type === "file") {
      const name = str(b.name || "file.txt", 200);
      let content = "";
      try { content = await extractFile(name, b.encoding === "base64" ? Buffer.from(String(b.data || ""), "base64") : Buffer.from(String(b.data || ""), "utf8")); }
      catch (e) { fail(422, `Couldn't read ${name}: ${errMsg(e)}`); }
      if (!content || content.length < 10) fail(422, `${name} has no readable text (scanned PDFs need OCR first).`);
      s = await addSource(a, { type: "file", title: name.slice(0, 140), content });
    } else if (b.type === "url") {
      let p: { title: string; text: string } | undefined;
      try { p = await fetchPage(String(b.url || "")); } catch (e) { fail(422, `Couldn't read that page: ${errMsg(e)}`); }
      if (p!.text.length < 40) fail(422, "That page had almost no readable text (it may need JavaScript to render).");
      s = await addSource(a, { type: "url", url: String(b.url), title: p!.title.slice(0, 140) || String(b.url).slice(0, 140), content: p!.text, refresh: ["daily", "weekly"].includes(b.refresh) ? b.refresh : "never", refreshedAt: now() });
    } else if (b.type === "crawl" || b.type === "notion") {
      if (b.type === "crawl") { try { new URL(String(b.url)); } catch { fail(400, "Enter a valid URL."); } }
      if (b.type === "notion" && !String(b.token || "").trim()) fail(400, "Paste your Notion integration token.");
      if (!(await rateLimit(`crawl:${ws.id}`, 5))) fail(429, "Too many imports at once. Wait a minute.");
      const jobId = newId("job");
      await setJob(jobId, ws.id, "running", { done: 0, total: 0, agentId: a.id });
      background(async () => {
        let lastWrite = 0;
        try {
          const pages = b.type === "crawl"
            ? await crawl(String(b.url), { maxPages: Math.min(Number(b.maxPages) || 30, 200), include: b.include, exclude: b.exclude, onProgress: async (p) => { if (Date.now() - lastWrite > 1500) { lastWrite = Date.now(); await setJob(jobId, ws.id, "running", { ...p, agentId: a.id }); } } })
            : await importNotion(String(b.token), { max: Math.min(Number(b.maxPages) || 50, 200) });
          if (!pages.length) throw new Error("No readable pages found.");
          const chars = pages.reduce((n, p) => n + p.text.length, 0);
          const src = await addSource(a, b.type === "crawl"
            ? { type: "crawl", url: String(b.url), title: `${new URL(String(b.url)).host} (${pages.length} pages)`, pages, chars, include: b.include || null, exclude: b.exclude || null, maxPages: Math.min(Number(b.maxPages) || 30, 200), refresh: ["daily", "weekly"].includes(b.refresh) ? b.refresh : "never", refreshedAt: now() }
            : { type: "crawl", url: "https://www.notion.so", title: `Notion (${pages.length} pages)`, pages, chars, notion: true });
          await audit(ctx, "source.create", src.id, { type: b.type, pages: pages.length });
          await setJob(jobId, ws.id, "done", { sourceId: src.id, pages: pages.length, agentId: a.id });
        } catch (e) {
          await setJob(jobId, ws.id, "error", { error: errMsg(e), agentId: a.id });
        }
      }, "knowledge import");
      return json({ jobId }, 202);
    } else fail(400, "Unknown source type.");
    await audit(ctx, "source.create", s.id, { type: b.type });
    return json(s);
  });
  r.get("/api/jobs/:id", async (ctx) => {
    need(ctx);
    const [j] = await db().select().from(T.jobs).where(and(eq(T.jobs.id, ctx.params.id), eq(T.jobs.workspaceId, ctx.workspace.id)));
    return json(j ? { status: j.status, ...j.data } : { status: "unknown" });
  });
  r.put("/api/agents/:id/sources/:sid", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "knowledge.manage");
    const s = await sourceFor(a, ctx.params.sid);
    const b = await ctx.body();
    const p: Partial<SourceRow> = {};
    if (s.type === "qa") {
      if (b.question) { p.question = str(b.question, 4000); p.title = p.question.slice(0, 140); }
      if (b.answer) p.answer = str(b.answer, 50_000);
      p.chars = (p.question ?? s.question ?? "").length + (p.answer ?? s.answer ?? "").length;
    }
    if (s.type === "text" && b.content) { p.content = str(b.content, 2_000_000); p.chars = p.content.length; }
    if (b.title && s.type !== "qa") p.title = str(b.title, 140);
    if ("enabled" in b) p.enabled = !!b.enabled;
    if (b.refresh) p.refresh = ["daily", "weekly", "never"].includes(b.refresh) ? b.refresh : "never";
    p.updatedAt = now();
    await patchSource(s, p);
    await bumpKnowledge(a);
    await audit(ctx, "source.update", s.id);
    return json({ ok: true });
  });
  r.post("/api/agents/:id/sources/:sid/refresh", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "knowledge.manage");
    const s = await sourceFor(a, ctx.params.sid);
    if (!["url", "crawl"].includes(s.type) || s.notion) fail(400, "Only web sources can be refreshed.");
    try { await refreshSource(a, s); } catch (e) { fail(422, errMsg(e)); }
    return json({ ok: true, chars: s.chars });
  });
  r.get("/api/agents/:id/sources/:sid", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id);
    const s = await sourceFor(a, ctx.params.sid);
    return json({ ...s, content: (s.content || "").slice(0, 20000), pages: s.pages?.map((p) => ({ url: p.url, title: p.title, chars: p.text.length })) });
  });
  r.delete("/api/agents/:id/sources/:sid", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "knowledge.manage");
    await db().delete(T.sources).where(and(eq(T.sources.id, ctx.params.sid), eq(T.sources.agentId, a.id)));
    await bumpKnowledge(a);
    await audit(ctx, "source.delete", ctx.params.sid);
    return json({ ok: true });
  });

  // ---------- channels ----------
  r.put("/api/agents/:id/channels/:name", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "settings.manage");
    const name = ctx.params.name;
    if (!["slack", "whatsapp", "messenger", "instagram", "telegram", "email", "voice", "website"].includes(name)) fail(400, "Unknown channel");
    const b = await ctx.body();
    if (!b || typeof b !== "object" || Array.isArray(b)) fail(400, "Invalid settings.");
    const prev = a.channels[name] || {};
    const next = mergeSecrets(prev, b);
    // Only a completed sign-in can claim a shared account; typing someone's page id here must not.
    for (const k of ["managed", "connectionId", "teamId", "pageId", "igId", "account", "secret"]) delete next[k];
    if (prev.managed) for (const k of ["phoneNumberId", "accessToken", "botToken"]) delete next[k];
    if (["whatsapp", "messenger", "instagram"].includes(name)) next.verifyToken ||= prev.verifyToken || crypto.randomBytes(12).toString("hex");
    if (name === "email") next.inboundToken ||= prev.inboundToken || crypto.randomBytes(16).toString("hex");
    await patchAgent(a, { channels: { ...a.channels, [name]: { ...prev, ...next } }, updatedAt: now() });
    await audit(ctx, "channel.update", a.id, { channel: name, enabled: next.enabled });
    let extra = {};
    if (name === "telegram" && next.enabled && a.channels.telegram.botToken) {
      try { extra = await telegramConnect(a); } catch (e) { fail(422, `Telegram: ${errMsg(e)}`); }
    }
    return json({ ...(await agentView(a, ctx)).channels[name], ...extra });
  });

  // Try a custom API action with sample values and see exactly what the agent would get back.
  r.post("/api/agents/:id/actions/test", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    if (!(await rateLimit(`acttest:${a.id}`, 20))) fail(429, "Too many tests. Wait a minute.");
    const b = await ctx.body();
    if (b.type !== "custom_http") fail(400, "Only custom API actions can be tested here.");
    const saved = a.actions.find((x) => x.id === b.id)?.config || {};
    const t0 = Date.now();
    try { return json({ ok: true, result: await callHttpAction(mergeSecrets(saved, b.config || {}), b.args && typeof b.args === "object" ? b.args : {}), ms: Date.now() - t0 }); }
    catch (e) { return json({ ok: false, error: errMsg(e).slice(0, 500), ms: Date.now() - t0 }); }
  });

  // ---------- outbound calls ----------
  r.post("/api/agents/:id/calls", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "inbox.reply");
    if (!(await rateLimit(`calls:${ctx.workspace!.id}`, 10))) fail(429, "Too many calls. Wait a minute.");
    const b = await ctx.body();
    try {
      const r2 = await placeCall(a, { to: b.to, purpose: b.purpose, name: b.name });
      await audit(ctx, "call.place", r2.conversationId, { to: b.to });
      return json(r2);
    } catch (e) { fail(400, errMsg(e)); }
  });

  // ---------- tests ----------
  r.post("/api/agents/:id/tests/run", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id, "agents.manage");
    const ws = ctx.workspace!;
    if (!AI.status(a).live) fail(400, "Tests need an AI provider. Add a Gemini or Claude key first.");
    if (!a.tests.length) fail(400, "Add a test first.");
    if (!(await rateLimit(`tests:${a.id}`, 3))) fail(429, "A test run is already going. Wait a minute.");
    const b = await ctx.body();
    const jobId = newId("job");
    await setJob(jobId, ws.id, "running", { done: 0, total: a.tests.length, agentId: a.id });
    background(async () => {
      try {
        const run = await runSuite(a, { label: str(b.label || "Manual run", 200), testIds: Array.isArray(b.testIds) ? b.testIds : undefined, onProgress: (p) => setJob(jobId, ws.id, "running", { ...p, agentId: a.id }) });
        await setJob(jobId, ws.id, "done", { runId: run.id, passed: run.passed, total: run.total, agentId: a.id });
      } catch (e) { await setJob(jobId, ws.id, "error", { error: errMsg(e), agentId: a.id }); }
    }, "test run");
    return json({ jobId }, 202);
  });
  r.get("/api/agents/:id/test-runs", async (ctx) => {
    const a = await agentFor(ctx, ctx.params.id);
    return json(await db().select().from(T.testRuns).where(eq(T.testRuns.agentId, a.id)).orderBy(desc(T.testRuns.at)).limit(20));
  });

  // ---------- inbox ----------
  r.get("/api/conversations", async (ctx) => {
    need(ctx, "inbox.view");
    const q = ctx.query;
    const C = T.conversations;
    const where: (SQL | undefined)[] = [eq(C.workspaceId, ctx.workspace.id), gt(C.messageCount, 0), ne(C.channel, "test")];
    const status = q.get("status"), agentId = q.get("agentId"), channel = q.get("channel"), tag = q.get("tag"), assignee = q.get("assignee"), search = (q.get("q") || "").trim();
    if (status) where.push(status === "active" ? inArray(C.status, ["open", "pending"]) : eq(C.status, status));
    if (agentId) where.push(eq(C.agentId, agentId));
    if (channel) where.push(eq(C.channel, channel));
    if (tag) where.push(sql`${C.tags} @> ${JSON.stringify([tag])}::jsonb`);
    if (assignee) where.push(assignee === "me" ? eq(C.assigneeId, ctx.user.id) : assignee === "unassigned" ? isNull(C.assigneeId) : eq(C.assigneeId, assignee));
    if (search) {
      const like = `%${search.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
      where.push(or(
        ilike(sql`${C.contact}::text`, like),
        ilike(C.title, like),
        sql`exists (select 1 from ${T.messages} m where m.conversation_id = ${C.id} and m.content ilike ${like})`,
      ));
    }
    const rows = await db().select().from(C).where(and(...where)).orderBy(desc(C.updatedAt)).limit(Math.max(1, Math.min(Number(q.get("limit") || 200), 500)));
    return json(rows.map((c) => summary({ ...c, messages: [] })));
  });
  r.get("/api/conversations/:id", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id);
    return json({ ...summary(c), messages: c.messages, notes: c.notes, insights: c.insights, meta: c.meta, pending: c.pending });
  });
  r.put("/api/conversations/:id", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply", false);
    const ws = ctx.workspace!;
    const b = await ctx.body();
    if (b.status && b.status !== c.status) {
      if (!ws.statuses.includes(b.status) && b.status !== "bot") fail(400, "Unknown status");
      if (b.status === "bot") await handBackToAi(c); else await setStatus(c, b.status, ctx.user!.id);
    }
    const p: Partial<Conversation> = {};
    if ("assigneeId" in b) p.assigneeId = b.assigneeId ? str(b.assigneeId, 64) : null;
    if ("teamId" in b) p.teamId = b.teamId ? str(b.teamId, 64) : null;
    if ("priority" in b) p.priority = ["low", "normal", "high", "urgent"].includes(b.priority) ? b.priority : "normal";
    if (Array.isArray(b.tags)) p.tags = [...new Set<string>(b.tags.map((t: unknown) => str(t, 40).trim()).filter(Boolean))].slice(0, 30);
    if (b.contact && typeof b.contact === "object") {
      // Teammates can correct details, but only the website's signature can verify someone.
      const edits = Object.fromEntries(Object.entries(b.contact).filter(([k]) => !["verified", "emailVerified", "userId", "metadata"].includes(k)).map(([k, v]) => [k.slice(0, 40), typeof v === "string" ? v.slice(0, 500) : v]));
      p.contact = { ...c.contact, ...edits, ...("email" in edits && edits.email !== c.contact.email ? { emailVerified: false } : {}) };
    }
    p.updatedAt = now();
    await patchConv(c, p);
    await RT.toWorkspace(c.workspaceId, "conversation", summary(c));
    await audit(ctx, "conversation.update", c.id, b);
    return json(summary(c));
  });
  r.post("/api/conversations/:id/reply", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply");
    const b = await ctx.body();
    const content = String(b.content || "").trim();
    if (!content) fail(400, "Reply is empty.");
    const m = await staffReply(c, ctx.user!, content.slice(0, 8000));
    if (b.resolve) await setStatus(c, "resolved", ctx.user!.id);
    return json(m);
  });
  r.post("/api/conversations/:id/notes", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply", false);
    const b = await ctx.body();
    const content = String(b.content || "").trim();
    if (!content) fail(400, "Note is empty.");
    const n = { id: newId("note"), content: content.slice(0, 4000), by: ctx.user!.id, author: ctx.user!.name, at: now() };
    await patchConv(c, { notes: [...c.notes, n].slice(-200) });
    await RT.toWorkspace(c.workspaceId, "note", { conversationId: c.id, note: n });
    return json(n);
  });
  r.post("/api/conversations/:id/takeover", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply");
    await patchConv(c, { assigneeId: ctx.user!.id, handoff: c.handoff || { reason: "Manual takeover", summary: "", by: "staff", at: now() } });
    await setStatus(c, "open", ctx.user!.id);
    await addMessage(c, { role: "system", content: `${ctx.user!.name} joined the conversation.` });
    await audit(ctx, "conversation.takeover", c.id);
    return json(summary(c));
  });
  r.post("/api/conversations/:id/handback", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply");
    await handBackToAi(c);
    await audit(ctx, "conversation.handback", c.id);
    return json(summary(c));
  });
  // Send a conversation to the agent's external helpdesk (Zendesk, Salesforce, …) on demand.
  r.post("/api/conversations/:id/external-ticket", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply");
    const act = (await getAgent(c.agentId))?.actions.find((x) => x.type === "escalate" && x.config?.target && x.config.target !== "inbox");
    if (!act) fail(400, "Set a helpdesk under Actions → Hand off to a human first.");
    if (!c.handoff) await patchConv(c, { handoff: { reason: "Sent to helpdesk by a teammate", summary: "", by: "staff", at: now() } });
    const ext = await createExternalTicket(act.config.target, act.config, c, c.handoff?.summary);
    await audit(ctx, "conversation.external_ticket", c.id, { target: act.config.target, ok: ext.ok });
    if (!ext.ok) fail(502, `${HELPDESK_TARGETS[act.config.target]?.label || act.config.target}: ${ext.error}`);
    return json(ext);
  });
  r.post("/api/conversations/:id/read", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.view", false);
    if (c.unread) await patchConv(c, { unread: 0 });
    return json({ ok: true });
  });
  r.post("/api/conversations/:id/assist", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "inbox.reply");
    if (!(await rateLimit(`assist:${ctx.user!.id}`, 20))) fail(429, "Too many requests. Wait a moment.");
    const b = await ctx.body();
    const agent = await getAgent(c.agentId);
    const transcript = c.messages.map((m) => `${m.role === "user" ? "Customer" : m.role === "human" ? `Teammate (${m.author?.name || ""})` : m.role === "assistant" ? "AI" : "System"}: ${m.content}`).join("\n").slice(-12000);
    const prompts: Record<string, string> = {
      draft: "Draft the teammate's next reply to the customer. Friendly, specific, concise. Use facts from the transcript and these agent instructions only; mark anything you're unsure of in [brackets]. Return only the reply text.",
      summary: "Summarise this conversation for a teammate in 3 bullet points: the issue, what's been tried, what's needed next.",
      improve: `Rewrite this reply to be clearer, warmer and concise, keeping its meaning. Return only the rewritten reply: """${str(b.text, 4000)}"""`,
    };
    try {
      const out = await AI.complete({ agent, system: `You help support teammates. Agent instructions for context:\n${agent?.instructions || ""}`, prompt: `${prompts[b.kind] || prompts.draft}\n\nTranscript:\n${transcript}` });
      return json({ text: out.trim() });
    } catch (e) { fail(503, `AI assist unavailable: ${errMsg(e)}`); }
  });
  r.delete("/api/conversations/:id", async (ctx) => {
    const c = await convFor(ctx, ctx.params.id, "settings.manage", false);
    await db().delete(T.conversations).where(eq(T.conversations.id, c.id));
    await audit(ctx, "conversation.delete", c.id);
    return json({ ok: true });
  });

  // ---------- leads ----------
  r.get("/api/leads", async (ctx) => {
    need(ctx, "leads.view");
    const list = await leadsOf(ctx.workspace.id, ctx.query.get("agentId"));
    if (ctx.query.get("format") === "csv") {
      const cols = ["createdAt", "name", "email", "phone", "company", "notes", "channel", "source", "agentId", "conversationId"];
      // Prefix formula characters so spreadsheets don't execute them.
      const cell = (v: unknown) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
      const csv = [cols.join(","), ...list.map((l) => cols.map((c) => cell(l[c])).join(","))].join("\n");
      await audit(ctx, "leads.export");
      return text(csv, 200, "text/csv; charset=utf-8", { "content-disposition": "attachment; filename=beyond-leads.csv" });
    }
    return json(list);
  });
  r.delete("/api/leads/:id", async (ctx) => {
    need(ctx, "leads.view");
    if (!A.can(ctx, "inbox.reply") && !A.can(ctx, "settings.manage")) fail(403, "You don't have permission to delete leads.");
    await db().delete(T.leads).where(and(eq(T.leads.id, ctx.params.id), eq(T.leads.workspaceId, ctx.workspace.id)));
    await audit(ctx, "lead.delete", ctx.params.id);
    return json({ ok: true });
  });

  // ---------- analytics ----------
  r.get("/api/analytics", async (ctx) => {
    need(ctx, "analytics.view");
    return json(await metrics(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Math.max(1, Math.min(Number(ctx.query.get("days") || 30), 365)) }));
  });
  r.get("/api/analytics/gaps", async (ctx) => {
    need(ctx, "analytics.view");
    return json(await gaps(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Math.max(1, Math.min(Number(ctx.query.get("days") || 30), 365)) }));
  });
  r.post("/api/analytics/classify", async (ctx) => {
    need(ctx, "analytics.view");
    if (!AI.status(null).live) fail(400, "Topic analysis needs an AI provider.");
    if (!(await rateLimit(`classify:${ctx.workspace.id}`, 3))) fail(429, "Topic analysis is already running. Wait a minute.");
    return json(await classify(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined }));
  });

  // ---------- Backstage ----------
  r.post("/api/backstage/chat", async (ctx) => {
    need(ctx, "analytics.view");
    if (!AI.status(null).live) fail(400, "Backstage needs an AI provider. Add a Gemini or Claude key.");
    if (!(await rateLimit(`backstage:${ctx.user.id}`, 20))) fail(429, "Too many requests. Wait a moment.");
    const ws = ctx.workspace;
    const b = await ctx.body();
    const messages = (Array.isArray(b.messages) ? b.messages : []).filter((m: any) => ["user", "assistant"].includes(m?.role) && m.content).slice(-20).map((m: any) => ({ role: m.role, content: String(m.content).slice(0, 8000) }));
    if (!messages.length) fail(400, "Ask something first.");
    return sse(async (send) => {
      try {
        await Backstage.chat({ ws, messages, onText: (d) => send("delta", { text: d }), onTool: (name) => send("tool", { name }) });
        send("done", {});
      } catch (e) { send("error", { message: errMsg(e) }); }
    }, ctx.req);
  });
  r.post("/api/backstage/audit", async (ctx) => {
    need(ctx, "agents.manage");
    if (!AI.status(null).live) fail(400, "Audits need an AI provider.");
    if (!(await rateLimit(`audit:${ctx.workspace.id}`, 2))) fail(429, "An audit is already running. Wait a minute.");
    return json({ suggestions: await Backstage.audit(ctx.workspace) });
  });
  r.get("/api/suggestions", async (ctx) => {
    need(ctx, "agents.view");
    const status = ctx.query.get("status");
    return json(await db().select().from(T.suggestions).where(and(eq(T.suggestions.workspaceId, ctx.workspace.id), status ? eq(T.suggestions.status, status) : undefined)).orderBy(desc(T.suggestions.createdAt)).limit(200));
  });
  const suggestion = async (ctx: Ctx) => {
    need(ctx, "agents.manage");
    const [s] = await db().select().from(T.suggestions).where(and(eq(T.suggestions.id, ctx.params.id), eq(T.suggestions.workspaceId, ctx.workspace.id)));
    if (!s) fail(404, "Suggestion not found");
    return { s, agent: await agentFor(ctx, s.agentId, "agents.manage") };
  };
  r.post("/api/suggestions/:id/test", async (ctx) => {
    const { s, agent } = await suggestion(ctx);
    if (!agent.tests.length) fail(400, "This agent has no tests yet. Add some under Tests first.");
    if (!AI.status(agent).live) fail(400, "Testing needs an AI provider.");
    return json(await testSuggestion(agent, s));
  });
  r.post("/api/suggestions/:id/apply", async (ctx) => {
    const { s, agent } = await suggestion(ctx);
    if (s.status !== "pending") fail(400, "Already handled.");
    try { await applySuggestion(agent, s, ctx.user!.id); } catch (e) { fail(400, errMsg(e)); }
    await audit(ctx, "suggestion.apply", s.id, { agentId: agent.id });
    return json(s);
  });
  r.post("/api/suggestions/:id/reject", async (ctx) => {
    const { s } = await suggestion(ctx);
    Object.assign(s, { status: "rejected", rejectedAt: now() });
    await db().update(T.suggestions).set({ status: s.status, rejectedAt: s.rejectedAt }).where(eq(T.suggestions.id, s.id));
    return json(s);
  });

  // ---------- workspace settings ----------
  r.put("/api/workspace", async (ctx) => {
    need(ctx, "settings.manage");
    const b = await ctx.body();
    const ws = ctx.workspace;
    const p: Partial<Workspace> = {};
    if (b.name && String(b.name).trim()) p.name = str(b.name, 80).trim();
    if ("whiteLabel" in b) {
      if (b.whiteLabel && !(await planAllows(ws, "whiteLabel"))) fail(402, "Removing Beyond branding needs the Standard plan or higher.");
      p.whiteLabel = !!b.whiteLabel;
    }
    for (const k of ["branding", "schedule", "privacy", "notifications", "sso"] as const) if (b[k] && typeof b[k] === "object") (p as any)[k] = { ...ws[k], ...b[k] };
    if (p.privacy) p.privacy = { retentionDays: Math.max(0, Math.min(3650, Math.round(Number(p.privacy.retentionDays) || 0))), redactPII: !!p.privacy.redactPII };
    if (p.sso) p.sso = { enabled: !!p.sso.enabled, allowedDomain: str(p.sso.allowedDomain, 200).trim().toLowerCase().replace(/^@/, ""), defaultRole: A.BUILTIN_ROLES[p.sso.defaultRole] && p.sso.defaultRole !== "owner" ? p.sso.defaultRole : "member" };
    if (Array.isArray(b.tags)) p.tags = b.tags.map((t: unknown) => str(t, 40).trim()).filter(Boolean).slice(0, 100);
    if (Array.isArray(b.statuses)) p.statuses = [...new Set(["open", "pending", "resolved", "closed", ...b.statuses.map((s: unknown) => str(s, 30).trim().toLowerCase()).filter(Boolean)])].slice(0, 30);
    if (Array.isArray(b.macros)) p.macros = b.macros.slice(0, 200).map((m: any) => ({ id: m.id || newId("mac"), title: str(m.title || "Macro", 80), body: str(m.body, 4000) }));
    if (Array.isArray(b.teams)) {
      const memberIds = new Set((await membersOf(ws.id)).map((m) => m.userId));
      p.teams = b.teams.slice(0, 50).map((t: any) => ({ id: t.id || newId("tea"), name: str(t.name || "Team", 60), memberIds: (Array.isArray(t.memberIds) ? t.memberIds : []).filter((id: string) => memberIds.has(id)), rr: ws.teams.find((x) => x.id === t.id)?.rr }));
    }
    if (Array.isArray(b.rules)) p.rules = b.rules.slice(0, 100).map((x: any) => ({ id: x.id || newId("rul"), name: str(x.name || "Rule", 80), enabled: x.enabled !== false, event: x.event === "created" ? "created" : "escalated", match: x.match && typeof x.match === "object" ? x.match : {}, then: x.then && typeof x.then === "object" ? x.then : {} }));
    if (Array.isArray(b.customRoles)) {
      if (!A.can(ctx, "members.manage")) fail(403, "You don't have permission to do that (Invite and manage members).");
      p.customRoles = b.customRoles.slice(0, 50).map((x: any) => {
        const id = String(x.id || newId("rol"));
        if (A.BUILTIN_ROLES[id]) fail(400, "That role id is reserved.");
        const had = new Set(ws.customRoles.find((r) => r.id === id)?.permissions || []);
        const permissions = (Array.isArray(x.permissions) ? x.permissions : []).filter((perm: string) => A.PERMISSIONS[perm]);
        const extra = permissions.find((perm: string) => !had.has(perm) && !A.can(ctx, perm));
        if (extra) fail(403, `You can't give a role a permission you don't have (${A.PERMISSIONS[extra]}).`);
        return { id, name: str(x.name || "Role", 40), permissions };
      });
    }
    if ("auditsEnabled" in b) p.auditsEnabled = !!b.auditsEnabled;
    if (b.promiseSettings && typeof b.promiseSettings === "object") {
      const s = { ...ws.promiseSettings, ...b.promiseSettings };
      p.promiseSettings = { enabled: !!s.enabled, updateCustomer: !!s.updateCustomer, showCustomer: !!s.showCustomer, remindMinutes: Math.max(5, Math.min(1440, Math.round(Number(s.remindMinutes) || 60))) };
    }
    await patchWorkspace(ws, p);
    if (p.privacy) forgetPrivacy(ws.id);
    await audit(ctx, "workspace.update", ws.id, { fields: Object.keys(b) });
    return json({ ...workspaceView(ws), credits: await creditStatus(ws) });
  });
  r.delete("/api/workspace", async (ctx) => {
    need(ctx);
    if (ctx.member?.role !== "owner") fail(403, "Only owners can delete a workspace.");
    const id = ctx.workspace.id;
    // Most tables cascade from workspaces; clean up the ones that don't.
    for (const t of [T.sources, T.messages, T.testRuns, T.usage, T.webhookDeliveries, T.jobs] as const) await db().delete(t).where(eq((t as any).workspaceId, id));
    await db().delete(T.workspaces).where(eq(T.workspaces.id, id));
    return json({ ok: true });
  });

  r.get("/api/workspace/members", async (ctx) => {
    need(ctx, "inbox.view");
    const online = new Set(await RT.onlineUsers(ctx.workspace.id));
    const rows = await db().select({ m: T.members, u: T.users }).from(T.members).innerJoin(T.users, eq(T.users.id, T.members.userId)).where(eq(T.members.workspaceId, ctx.workspace.id)).orderBy(T.members.createdAt);
    const members = rows.map(({ m, u }) => ({ ...m, user: A.publicUser(u), online: online.has(m.userId) }));
    const invites = A.can(ctx, "members.manage")
      ? (await db().select().from(T.invites).where(and(eq(T.invites.workspaceId, ctx.workspace.id), gt(T.invites.expiresAt, now())))).map(({ tokenHash: _t, ...i }) => i)
      : [];
    return json({ members, invites });
  });
  r.put("/api/workspace/members/:id", async (ctx) => {
    need(ctx, "members.manage");
    const [m] = await db().select().from(T.members).where(and(eq(T.members.id, ctx.params.id), eq(T.members.workspaceId, ctx.workspace.id)));
    if (!m) fail(404, "Member not found");
    const b = await ctx.body();
    if (!A.BUILTIN_ROLES[b.role] && !ctx.workspace.customRoles.some((x) => x.id === b.role)) fail(400, "Unknown role");
    if ((m.role === "owner" || b.role === "owner") && ctx.member?.role !== "owner") fail(403, "Only owners can change owner roles.");
    if (!A.canGrant(ctx, b.role)) fail(403, "You can't give someone a role with more access than your own.");
    if (m.role === "owner" && b.role !== "owner") {
      const [{ n }] = await db().select({ n: count() }).from(T.members).where(and(eq(T.members.workspaceId, ctx.workspace.id), eq(T.members.role, "owner")));
      if (Number(n) <= 1) fail(400, "A workspace needs at least one owner.");
    }
    await db().update(T.members).set({ role: b.role }).where(eq(T.members.id, m.id));
    m.role = b.role;
    await audit(ctx, "member.role", m.userId, { role: b.role });
    return json(m);
  });
  r.delete("/api/workspace/members/:id", async (ctx) => {
    need(ctx, "members.manage");
    const [m] = await db().select().from(T.members).where(and(eq(T.members.id, ctx.params.id), eq(T.members.workspaceId, ctx.workspace.id)));
    if (!m) fail(404, "Member not found");
    if (m.role === "owner") {
      if (ctx.member?.role !== "owner") fail(403, "Only owners can remove owners.");
      const [{ n }] = await db().select({ n: count() }).from(T.members).where(and(eq(T.members.workspaceId, ctx.workspace.id), eq(T.members.role, "owner")));
      if (Number(n) <= 1) fail(400, "You can't remove the last owner.");
    }
    await db().delete(T.members).where(eq(T.members.id, m.id));
    await audit(ctx, "member.remove", m.userId);
    return json({ ok: true });
  });
  r.delete("/api/workspace/invites/:id", async (ctx) => {
    need(ctx, "members.manage");
    await db().delete(T.invites).where(and(eq(T.invites.id, ctx.params.id), eq(T.invites.workspaceId, ctx.workspace.id)));
    return json({ ok: true });
  });

  // API keys
  r.get("/api/workspace/keys", async (ctx) => {
    need(ctx, "api.manage");
    return json((await db().select().from(T.apiKeys).where(eq(T.apiKeys.workspaceId, ctx.workspace.id)).orderBy(T.apiKeys.createdAt)).map(({ hash: _h, ...k }) => k));
  });
  r.post("/api/workspace/keys", async (ctx) => {
    need(ctx, "api.manage");
    const b = await ctx.body();
    const { key, raw } = await A.createApiKey(ctx.workspace.id, b.name, ctx.user.id);
    await audit(ctx, "apikey.create", key.id, { name: key.name });
    return json({ id: key.id, name: key.name, key: raw });
  });
  r.delete("/api/workspace/keys/:id", async (ctx) => {
    need(ctx, "api.manage");
    await db().delete(T.apiKeys).where(and(eq(T.apiKeys.id, ctx.params.id), eq(T.apiKeys.workspaceId, ctx.workspace.id)));
    await audit(ctx, "apikey.revoke", ctx.params.id);
    return json({ ok: true });
  });

  // Webhooks
  r.get("/api/workspace/webhooks", async (ctx) => {
    need(ctx, "api.manage");
    const hooks = await db().select().from(T.webhooks).where(eq(T.webhooks.workspaceId, ctx.workspace.id)).orderBy(T.webhooks.createdAt);
    const deliveries = await db().select().from(T.webhookDeliveries).where(eq(T.webhookDeliveries.workspaceId, ctx.workspace.id)).orderBy(desc(T.webhookDeliveries.at)).limit(50);
    return json({ hooks, deliveries });
  });
  r.post("/api/workspace/webhooks", async (ctx) => {
    need(ctx, "api.manage");
    const b = await ctx.body();
    try { const u = new URL(String(b.url)); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { fail(400, "Enter a valid http(s) URL."); }
    const events = (Array.isArray(b.events) && b.events.length ? b.events : ["*"]).filter((e: string) => e === "*" || WEBHOOK_EVENTS[e]);
    const h = { id: newId("whk"), workspaceId: ctx.workspace.id, url: str(b.url, 2000), events: events.length ? events : ["*"], secret: "whsec_" + crypto.randomBytes(20).toString("hex"), enabled: true, createdAt: now() };
    await db().insert(T.webhooks).values(h);
    await audit(ctx, "webhook.create", h.id, { url: h.url });
    return json(h);
  });
  r.put("/api/workspace/webhooks/:id", async (ctx) => {
    need(ctx, "api.manage");
    const [h] = await db().select().from(T.webhooks).where(and(eq(T.webhooks.id, ctx.params.id), eq(T.webhooks.workspaceId, ctx.workspace.id)));
    if (!h) fail(404, "Webhook not found");
    const b = await ctx.body();
    const p: Partial<typeof h> = {};
    if ("enabled" in b) p.enabled = !!b.enabled;
    if (Array.isArray(b.events)) p.events = b.events.filter((e: string) => e === "*" || WEBHOOK_EVENTS[e]);
    if (Object.keys(p).length) await db().update(T.webhooks).set(p).where(eq(T.webhooks.id, h.id));
    return json({ ...h, ...p });
  });
  r.delete("/api/workspace/webhooks/:id", async (ctx) => {
    need(ctx, "api.manage");
    await db().delete(T.webhooks).where(and(eq(T.webhooks.id, ctx.params.id), eq(T.webhooks.workspaceId, ctx.workspace.id)));
    await audit(ctx, "webhook.delete", ctx.params.id);
    return json({ ok: true });
  });

  // Audit log
  r.get("/api/workspace/audit", async (ctx) => {
    need(ctx, "audit.view");
    const rows = await db().select({ a: T.auditLogs, email: T.users.email }).from(T.auditLogs).leftJoin(T.users, eq(T.users.id, T.auditLogs.userId))
      .where(eq(T.auditLogs.workspaceId, ctx.workspace.id)).orderBy(desc(T.auditLogs.at)).limit(300);
    return json(rows.map(({ a, email }) => ({ ...a, user: email || (a.apiKeyId ? "API key" : null) })));
  });

  // ---------- billing ----------
  r.post("/api/workspace/billing/plan", async (ctx) => {
    need(ctx, "billing.manage");
    const b = await ctx.body();
    const plan = String(b.plan || "");
    if (!PLANS[plan]) fail(400, "Unknown plan");
    const ws = ctx.workspace;
    const price = process.env[`STRIPE_PRICE_${plan.toUpperCase()}`];
    if (stripeEnabled() && plan !== "free") {
      if (!price) fail(400, "This plan isn't available for purchase yet.");
      // Already subscribed: change that subscription instead of starting (and charging for) a second one.
      if (ws.plan !== "free" && ws.stripeCustomer) {
        try {
          const d = await stripeApi("billing_portal/sessions", { customer: ws.stripeCustomer, return_url: sourcesUrl() });
          return json({ checkoutUrl: d.url });
        } catch (e) { fail(502, errMsg(e)); }
      }
      try {
        const d = await stripeApi("checkout/sessions", {
          mode: "subscription", "line_items[0][price]": price, "line_items[0][quantity]": "1",
          success_url: `${sourcesUrl()}?paid=1`, cancel_url: sourcesUrl(), client_reference_id: ws.id,
          "metadata[workspaceId]": ws.id, "metadata[plan]": plan, "subscription_data[metadata][workspaceId]": ws.id,
          ...(ws.stripeCustomer ? { customer: ws.stripeCustomer } : { customer_email: ctx.user.email }),
        });
        return json({ checkoutUrl: d.url });
      } catch (e) { fail(502, errMsg(e)); }
    }
    if (stripeEnabled() && plan === "free" && ws.plan !== "free") fail(400, "Cancel your subscription from the Stripe billing portal to move to the free plan.");
    if (!stripeEnabled() && !freeBillingAllowed() && plan !== "free") fail(400, "Billing isn't set up on this server yet.");
    await patchWorkspace(ws, { plan });
    await audit(ctx, "billing.plan", plan);
    return json({ plan, credits: await creditStatus(ws) });
  });
  r.post("/api/workspace/billing/portal", async (ctx) => {
    need(ctx, "billing.manage");
    if (!stripeEnabled() || !ctx.workspace.stripeCustomer) fail(400, "No billing account yet.");
    try {
      const d = await stripeApi("billing_portal/sessions", { customer: ctx.workspace.stripeCustomer!, return_url: sourcesUrl() });
      return json({ url: d.url });
    } catch (e) { fail(502, errMsg(e)); }
  });
  r.put("/api/workspace/billing/auto-recharge", async (ctx) => {
    need(ctx, "billing.manage");
    const b = await ctx.body();
    const ws = ctx.workspace;
    const autoRecharge = {
      enabled: !!b.enabled, threshold: Math.max(0, Math.round(Number(b.threshold) || 0)),
      credits: Math.max(100, Math.min(1_000_000, Math.round(Number(b.credits) || 1000))), maxPerMonth: Math.max(1, Math.min(50, Math.round(Number(b.maxPerMonth) || 3))),
    };
    await db().update(T.workspaces).set({ billing: sql`jsonb_set(${T.workspaces.billing}, '{autoRecharge}', ${JSON.stringify(autoRecharge)}::jsonb)` }).where(eq(T.workspaces.id, ws.id));
    ws.billing = { ...ws.billing, autoRecharge };
    await audit(ctx, "billing.auto_recharge", null, autoRecharge);
    background(maybeRecharge(ws), "auto-recharge");
    return json(await creditStatus(ws));
  });
  // One-off top-up: Stripe Checkout when configured, otherwise added directly (self-hosted).
  r.post("/api/workspace/billing/topup", async (ctx) => {
    need(ctx, "billing.manage");
    const b = await ctx.body();
    const ws = ctx.workspace;
    const credits = Math.max(100, Math.min(1_000_000, Math.round(Number(b.credits) || 0)));
    if (stripeEnabled()) {
      try {
        const d = await stripeApi("checkout/sessions", {
          mode: "payment", "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": String(creditPrice(credits)),
          "line_items[0][price_data][product_data][name]": `${credits.toLocaleString("en-US")} Beyond message credits`,
          "payment_intent_data[setup_future_usage]": "off_session",
          ...(ws.stripeCustomer ? { customer: ws.stripeCustomer } : { customer_creation: "always", customer_email: ctx.user.email }),
          success_url: sourcesUrl(), cancel_url: sourcesUrl(),
          "metadata[workspaceId]": ws.id, "metadata[topupCredits]": String(credits),
        });
        return json({ checkoutUrl: d.url });
      } catch (e) { fail(502, errMsg(e)); }
    }
    if (!freeBillingAllowed()) fail(400, "Billing isn't set up on this server yet.");
    const entry = await recharge(ws, credits, "manual");
    return json({ entry, credits: await creditStatus(ws) });
  });
  r.post("/api/workspace/billing/credits", async (ctx) => {
    need(ctx, "billing.manage");
    const b = await ctx.body();
    if (stripeEnabled()) fail(400, "Extra credits are purchased through Stripe on this server.");
    if (!freeBillingAllowed()) fail(400, "Billing isn't set up on this server yet.");
    const extra = Math.max(0, Math.min(100_000_000, Math.round(Number(b.extra) || 0)));
    await patchWorkspace(ctx.workspace, { creditsExtra: extra });
    await audit(ctx, "billing.credits", String(extra));
    return json(await creditStatus(ctx.workspace));
  });
}

// Stripe → plan changes after checkout.
export function mountStripe(r: Router) {
  r.post("/webhooks/stripe", async (ctx) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) fail(404, "Stripe not configured");
    const raw = (await ctx.raw()).toString("utf8");
    const parts: Record<string, string> = {};
    for (const kv of String(ctx.req.headers.get("stripe-signature") || "").split(",")) {
      const i = kv.indexOf("=");
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (k === "v1" && parts.v1) continue; // keep the first v1
      parts[k] = v;
    }
    const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
    if (!parts.v1 || parts.v1.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected)) || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) fail(400, "Bad signature");
    const ev = JSON.parse(raw);
    const limits = await import("../limits");
    if (!(await limits.firstTime(`stripe:${ev.id}`))) return json({ received: true, duplicate: true });
    try { await stripeEvent(ev); }
    catch (e) { await limits.forget(`stripe:${ev.id}`); throw e; } // let Stripe's retry through
    return json({ received: true });
  });
}

const planForPrice = (priceId: unknown) => Object.keys(PLANS).find((p) => priceId && process.env[`STRIPE_PRICE_${p.toUpperCase()}`] === priceId);

async function stripeEvent(ev: any) {
    if (ev.type === "checkout.session.completed" || ev.type === "checkout.session.async_payment_succeeded") {
      if (ev.data.object.payment_status === "unpaid") return; // bank debits: wait until the money arrives
      const o = ev.data.object;
      const { workspaceId, plan, topupCredits } = o.metadata || {};
      const [ws] = workspaceId ? await db().select().from(T.workspaces).where(eq(T.workspaces.id, workspaceId)) : [];
      if (ws) {
        if (o.customer && ws.stripeCustomer !== o.customer) await patchWorkspace(ws, { stripeCustomer: o.customer });
        if (PLANS[plan]) { await patchWorkspace(ws, { plan }); await audit({ workspace: ws }, "billing.plan", plan, { via: "stripe" }); }
        if (topupCredits && !(ws.billing.recharges || []).some((x) => x.stripeId === o.id)) {
          const n = Number(topupCredits) || 0;
          const entry = { id: newId("rch"), at: now(), credits: n, amountCents: o.amount_total, reason: "purchase", ok: true, stripeId: o.id };
          await db().update(T.workspaces).set({
            creditsExtra: sql`${T.workspaces.creditsExtra} + ${n}`,
            billing: sql`jsonb_set(${T.workspaces.billing}, '{recharges}', (coalesce(${T.workspaces.billing}->'recharges', '[]'::jsonb) || ${JSON.stringify([entry])}::jsonb))`,
          }).where(eq(T.workspaces.id, ws.id));
          await audit({ workspace: ws }, "billing.recharge", String(n), { via: "stripe checkout" });
        }
      }
    }
    if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted") {
      const sub = ev.data.object;
      const [ws] = await db().select().from(T.workspaces).where(eq(T.workspaces.stripeCustomer, String(sub.customer)));
      if (!ws) return;
      const ended = ev.type === "customer.subscription.deleted" || ["canceled", "unpaid", "incomplete_expired"].includes(sub.status);
      const plan = ended ? "free" : ["active", "trialing"].includes(sub.status) ? planForPrice(sub.items?.data?.[0]?.price?.id) : null;
      if (plan && plan !== ws.plan) { await patchWorkspace(ws, { plan }); await audit({ workspace: ws }, "billing.plan", plan, { via: "stripe" }); }
    }
}
