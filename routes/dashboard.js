// Dashboard API (session-authenticated, permission-checked, audited).
import crypto from "node:crypto";
import * as S from "../lib/store.js";
import * as A from "../lib/auth.js";
import * as RT from "../lib/realtime.js";
import * as AI from "../lib/ai/index.js";
import { readJson, json, fail, sse, text } from "../lib/http.js";
import { newAgent, snapshotAgent, restoreAgent, DEFAULT_APPEARANCE } from "../lib/models.js";
import { audit, planAllows, PLANS, WEBHOOK_EVENTS, creditStatus, recharge, maybeRecharge, creditPrice } from "../lib/platform.js";
import { addSource, extractFile, fetchPage, crawl, importNotion } from "../lib/knowledge.js";
import { refreshSource } from "../lib/jobs.js";
import { ACTION_TYPES } from "../lib/actions.js";
import { PROCEDURE_TEMPLATES } from "../lib/templates.js";
import { summary, staffReply, setStatus, handBackToAi, addMessage } from "../lib/helpdesk.js";
import { metrics, gaps, classify } from "../lib/analytics.js";
import { runSuite, testSuggestion, applySuggestion } from "../lib/quality.js";
import * as Backstage from "../lib/backstage.js";
import { connect as telegramConnect } from "../lib/channels/telegram.js";
import { placeCall } from "../lib/channels/twilio.js";
import { createExternalTicket } from "../lib/helpdesk.js";
import { HELPDESK_TARGETS } from "../lib/integrations/helpdesks.js";
import { rateLimit } from "../lib/http.js";
import { seedAgent, baseUrl } from "./auth.js";

const SECRET_KEYS = /token|secret|pass|key|webhookUrl/i;
const mask = (v) => (typeof v === "string" && v.length > 4 ? "••••" + v.slice(-4) : v ? "••••" : v);

function agentFor(ctx, id, perm = "agents.view") {
  A.require(ctx, perm);
  const a = S.get("agents", id);
  if (!a || a.workspaceId !== ctx.workspace.id) fail(404, "Agent not found");
  return a;
}
function convFor(ctx, id, perm = "inbox.view") {
  A.require(ctx, perm);
  const c = S.get("conversations", id);
  if (!c || c.workspaceId !== ctx.workspace.id) fail(404, "Conversation not found");
  return c;
}

// Agent as the dashboard sees it: secrets masked, heavy fields trimmed.
function agentView(a, ctx) {
  const channels = Object.fromEntries(Object.entries(a.channels).map(([k, v]) => [k, Object.fromEntries(Object.entries(v || {}).map(([kk, vv]) => [kk, SECRET_KEYS.test(kk) && !/verifyToken|inboundToken/.test(kk) ? mask(vv) : vv]))]));
  const actions = a.actions.map((x) => ({ ...x, config: Object.fromEntries(Object.entries(x.config || {}).map(([k, v]) => [k, SECRET_KEYS.test(k) && typeof v === "string" ? mask(v) : v])) }));
  return {
    ...a, channels, actions,
    sources: a.sources.map(({ content, pages, ...s }) => ({ ...s, pageCount: pages?.length, preview: (s.answer || content || pages?.[0]?.text || "").slice(0, 160) })),
    security: { ...a.security, identitySecret: ctx && A.can(ctx, "settings.manage") ? a.security.identitySecret : mask(a.security.identitySecret) },
    versions: a.versions.map(({ snapshot, ...v }) => v),
    status: a.status, ai: AI.status(a),
  };
}

// Keep stored secrets when the dashboard sends back a masked value.
function mergeSecrets(prev = {}, next = {}) {
  const out = { ...next };
  for (const [k, v] of Object.entries(next)) if (typeof v === "string" && v.startsWith("••••")) out[k] = prev[k];
  return out;
}

const jobs = new Map(); // background job progress for the dashboard

export function mount(r) {
  // ---------- live events ----------
  r.get("/api/events", (ctx) => {
    A.require(ctx);
    const send = sse(ctx.res, ctx.req);
    RT.subscribe(`ws:${ctx.workspace.id}`, send, ctx.req);
    RT.markOnline(ctx.workspace.id, ctx.user.id, ctx.req);
  });

  r.get("/api/catalog", (ctx) => json(ctx.res, 200, { helpdeskTargets: HELPDESK_TARGETS, actionTypes: ACTION_TYPES, procedureTemplates: PROCEDURE_TEMPLATES, webhookEvents: WEBHOOK_EVENTS, plans: PLANS, defaultAppearance: DEFAULT_APPEARANCE }));

  // ---------- agents ----------
  r.get("/api/agents", (ctx) => {
    A.require(ctx, "agents.view");
    return json(ctx.res, 200, S.find("agents", (a) => a.workspaceId === ctx.workspace.id).map((a) => ({
      id: a.id, name: a.name, accent: a.appearance.accent, status: a.status, sourceCount: a.sources.length,
      conversationCount: S.find("conversations", (c) => c.agentId === a.id && c.messages.length && c.channel !== "test").length, updatedAt: a.updatedAt,
    })));
  });
  r.post("/api/agents", async (ctx) => {
    A.require(ctx, "agents.manage");
    if (!planAllows(ctx.workspace, "agent")) fail(402, "Your plan's agent limit is reached. Upgrade under Settings → Billing.");
    const b = await readJson(ctx.req);
    const a = b.template === "guide" ? seedAgent(ctx.workspace) : S.insert("agents", newAgent(ctx.workspace.id, b));
    audit(ctx, "agent.create", a.id);
    return json(ctx.res, 200, agentView(a, ctx));
  });
  r.get("/api/agents/:id", (ctx) => json(ctx.res, 200, agentView(agentFor(ctx, ctx.params.id), ctx)));
  r.put("/api/agents/:id", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "agents.manage");
    const b = await readJson(ctx.req);
    const versioned = ["instructions", "procedures", "actions", "appearance", "strictKnowledge", "provider", "model", "effort"].filter((k) => k in b);
    if (versioned.length) snapshotAgent(a, b.versionNote || `Edited ${versioned.join(", ")}`, ctx.user.id);
    for (const k of ["name", "instructions", "provider", "model", "effort", "strictKnowledge", "status"]) if (k in b) a[k] = b[k];
    if (b.appearance) a.appearance = { ...a.appearance, ...b.appearance };
    if (b.security) {
      const { identitySecret, ...sec } = b.security;
      a.security = { ...a.security, ...sec, allowedDomains: (sec.allowedDomains || a.security.allowedDomains || []).map((d) => String(d).trim().toLowerCase()).filter(Boolean) };
    }
    if (b.procedures) a.procedures = b.procedures.map((p) => ({ id: p.id || S.newId("prc"), name: String(p.name || "Procedure").slice(0, 80), trigger: String(p.trigger || ""), steps: String(p.steps || ""), enabled: p.enabled !== false }));
    if (b.actions) a.actions = b.actions.map((x) => {
      const prev = a.actions.find((p) => p.id === x.id);
      if (!ACTION_TYPES[x.type]) fail(400, `Unknown action type ${x.type}`);
      return { id: x.id || S.newId("act"), type: x.type, enabled: x.enabled !== false, config: mergeSecrets(prev?.config, x.config || {}) };
    });
    if (b.tests) a.tests = b.tests.map((t) => ({ id: t.id || S.newId("tst"), kind: t.kind === "simulation" ? "simulation" : "qa", name: t.name || "", question: t.question || "", persona: t.persona || "", goal: t.goal || "", expected: t.expected || "", maxTurns: Math.min(Number(t.maxTurns) || 4, 8) }));
    a.updatedAt = S.now();
    S.touch();
    audit(ctx, "agent.update", a.id, { fields: Object.keys(b) });
    return json(ctx.res, 200, agentView(a, ctx));
  });
  r.post("/api/agents/:id/rotate-secret", (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "settings.manage");
    a.security.identitySecret = crypto.randomBytes(24).toString("hex");
    S.touch(); audit(ctx, "agent.rotate_secret", a.id);
    return json(ctx.res, 200, { identitySecret: a.security.identitySecret });
  });
  r.delete("/api/agents/:id", (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "agents.manage");
    S.remove("agents", (x) => x.id === a.id);
    S.remove("conversations", (c) => c.agentId === a.id);
    audit(ctx, "agent.delete", a.id, { name: a.name });
    return json(ctx.res, 200, { ok: true });
  });
  r.post("/api/agents/:id/duplicate", (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "agents.manage");
    if (!planAllows(ctx.workspace, "agent")) fail(402, "Your plan's agent limit is reached.");
    const copy = structuredClone(a);
    Object.assign(copy, { id: S.newId("agt"), name: `${a.name} (copy)`, channels: {}, versions: [], createdAt: S.now(), updatedAt: S.now() });
    copy.security.identitySecret = crypto.randomBytes(24).toString("hex");
    S.insert("agents", copy);
    audit(ctx, "agent.duplicate", copy.id, { from: a.id });
    return json(ctx.res, 200, agentView(copy, ctx));
  });

  // ---------- versions ----------
  r.get("/api/agents/:id/versions/:vid", (ctx) => {
    const a = agentFor(ctx, ctx.params.id);
    const v = a.versions.find((x) => x.id === ctx.params.vid) || fail(404, "Version not found");
    return json(ctx.res, 200, v);
  });
  r.post("/api/agents/:id/versions/:vid/restore", (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "agents.manage");
    snapshotAgent(a, "Before rollback", ctx.user.id);
    if (!restoreAgent(a, ctx.params.vid)) fail(404, "Version not found");
    a.updatedAt = S.now(); S.touch();
    audit(ctx, "agent.rollback", a.id, { version: ctx.params.vid });
    return json(ctx.res, 200, agentView(a, ctx));
  });

  // ---------- knowledge ----------
  r.post("/api/agents/:id/sources", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "knowledge.manage");
    const b = await readJson(ctx.req);
    let s;
    if (b.type === "qa") {
      if (!b.question?.trim() || !b.answer?.trim()) fail(400, "Question and answer are both required.");
      s = addSource(a, { type: "qa", title: b.question.trim().slice(0, 140), question: b.question.trim(), answer: b.answer.trim(), chars: b.question.length + b.answer.length });
    } else if (b.type === "text") {
      if (!b.content?.trim()) fail(400, "Content is empty.");
      s = addSource(a, { type: "text", title: (b.title || "Pasted text").slice(0, 140), content: b.content.slice(0, 2_000_000) });
    } else if (b.type === "file") {
      let content;
      try { content = await extractFile(b.name || "file.txt", b.data, b.encoding === "base64"); } catch (e) { fail(422, `Couldn't read ${b.name}: ${e.message}`); }
      if (!content || content.length < 10) fail(422, `${b.name} has no readable text (scanned PDFs need OCR first).`);
      s = addSource(a, { type: "file", title: (b.name || "File").slice(0, 140), content });
    } else if (b.type === "url") {
      let p;
      try { p = await fetchPage(b.url); } catch (e) { fail(422, `Couldn't read that page: ${e.message}`); }
      if (p.text.length < 40) fail(422, "That page had almost no readable text (it may need JavaScript to render).");
      s = addSource(a, { type: "url", url: b.url, title: p.title.slice(0, 140), content: p.text, refresh: b.refresh || "never", refreshedAt: S.now() });
    } else if (b.type === "crawl" || b.type === "notion") {
      const jobId = S.newId("job");
      jobs.set(jobId, { status: "running", done: 0, total: 0 });
      json(ctx.res, 202, { jobId });
      const progress = (p) => { jobs.set(jobId, { status: "running", ...p }); RT.toWorkspace(ctx.workspace.id, "job", { jobId, ...p }); };
      try {
        let pages;
        if (b.type === "crawl") pages = await crawl(b.url, { maxPages: Math.min(Number(b.maxPages) || 30, 200), include: b.include, exclude: b.exclude, onProgress: progress });
        else pages = await importNotion(b.token, { max: Math.min(Number(b.maxPages) || 50, 200) });
        if (!pages.length) throw new Error("No readable pages found.");
        s = addSource(a, b.type === "crawl"
          ? { type: "crawl", url: b.url, title: `${new URL(b.url).host} (${pages.length} pages)`, pages, chars: pages.reduce((n, p) => n + p.text.length, 0), include: b.include, exclude: b.exclude, maxPages: b.maxPages, refresh: b.refresh || "never", refreshedAt: S.now() }
          : { type: "crawl", url: "https://www.notion.so", title: `Notion (${pages.length} pages)`, pages, chars: pages.reduce((n, p) => n + p.text.length, 0), notion: true });
        audit(ctx, "source.create", s.id, { type: b.type, pages: pages.length });
        jobs.set(jobId, { status: "done", sourceId: s.id, pages: pages.length });
        RT.toWorkspace(ctx.workspace.id, "job", { jobId, status: "done", pages: pages.length, agentId: a.id });
      } catch (e) {
        jobs.set(jobId, { status: "error", error: e.message });
        RT.toWorkspace(ctx.workspace.id, "job", { jobId, status: "error", error: e.message });
      }
      return;
    } else fail(400, "Unknown source type.");
    audit(ctx, "source.create", s.id, { type: b.type });
    return json(ctx.res, 200, s);
  });
  r.get("/api/jobs/:id", (ctx) => { A.require(ctx); return json(ctx.res, 200, jobs.get(ctx.params.id) || { status: "unknown" }); });
  r.put("/api/agents/:id/sources/:sid", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "knowledge.manage");
    const s = a.sources.find((x) => x.id === ctx.params.sid) || fail(404, "Source not found");
    const b = await readJson(ctx.req);
    if (s.type === "qa") { if (b.question) { s.question = b.question; s.title = b.question.slice(0, 140); } if (b.answer) s.answer = b.answer; s.chars = s.question.length + s.answer.length; }
    if (s.type === "text" && b.content) { s.content = b.content; s.chars = b.content.length; }
    if (b.title && s.type !== "qa") s.title = b.title.slice(0, 140);
    if ("enabled" in b) s.enabled = !!b.enabled;
    if (b.refresh) s.refresh = b.refresh;
    s.updatedAt = S.now(); S.touch();
    audit(ctx, "source.update", s.id);
    return json(ctx.res, 200, { ok: true });
  });
  r.post("/api/agents/:id/sources/:sid/refresh", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "knowledge.manage");
    const s = a.sources.find((x) => x.id === ctx.params.sid) || fail(404, "Source not found");
    if (!["url", "crawl"].includes(s.type) || s.notion) fail(400, "Only web sources can be refreshed.");
    try { await refreshSource(a, s); } catch (e) { fail(422, e.message); }
    return json(ctx.res, 200, { ok: true, chars: s.chars });
  });
  r.get("/api/agents/:id/sources/:sid", (ctx) => {
    const a = agentFor(ctx, ctx.params.id);
    const s = a.sources.find((x) => x.id === ctx.params.sid) || fail(404, "Source not found");
    return json(ctx.res, 200, { ...s, content: (s.content || "").slice(0, 20000), pages: s.pages?.map((p) => ({ url: p.url, title: p.title, chars: p.text.length })) });
  });
  r.delete("/api/agents/:id/sources/:sid", (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "knowledge.manage");
    a.sources = a.sources.filter((s) => s.id !== ctx.params.sid);
    S.touch(); audit(ctx, "source.delete", ctx.params.sid);
    return json(ctx.res, 200, { ok: true });
  });

  // ---------- channels ----------
  r.put("/api/agents/:id/channels/:name", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "settings.manage");
    const name = ctx.params.name;
    if (!["slack", "whatsapp", "messenger", "instagram", "telegram", "email", "voice", "website"].includes(name)) fail(400, "Unknown channel");
    const b = await readJson(ctx.req);
    const next = mergeSecrets(a.channels[name], b);
    if (["whatsapp", "messenger", "instagram"].includes(name)) next.verifyToken ||= a.channels[name]?.verifyToken || crypto.randomBytes(12).toString("hex");
    if (name === "email") next.inboundToken ||= a.channels.email?.inboundToken || crypto.randomBytes(16).toString("hex");
    a.channels[name] = { ...a.channels[name], ...next };
    S.touch(); audit(ctx, "channel.update", a.id, { channel: name, enabled: next.enabled });
    let extra = {};
    if (name === "telegram" && next.enabled && next.botToken) {
      try { extra = await telegramConnect(a); } catch (e) { fail(422, `Telegram: ${e.message}`); }
    }
    return json(ctx.res, 200, { ...agentView(a, ctx).channels[name], ...extra });
  });

  // ---------- outbound calls ----------
  r.post("/api/agents/:id/calls", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "inbox.reply");
    if (!rateLimit(`calls:${ctx.workspace.id}`, 10)) fail(429, "Too many calls. Wait a minute.");
    const b = await readJson(ctx.req);
    try {
      const r2 = await placeCall(a, { to: b.to, purpose: b.purpose, name: b.name });
      audit(ctx, "call.place", r2.conversationId, { to: b.to });
      return json(ctx.res, 200, r2);
    } catch (e) { fail(400, e.message); }
  });

  // ---------- tests ----------
  r.post("/api/agents/:id/tests/run", async (ctx) => {
    const a = agentFor(ctx, ctx.params.id, "agents.manage");
    if (!AI.status(a).live) fail(400, "Tests need an AI provider. Add a Gemini or Claude key first.");
    const b = await readJson(ctx.req);
    const jobId = S.newId("job");
    json(ctx.res, 202, { jobId });
    try {
      const run = await runSuite(a, { label: b.label || "Manual run", testIds: b.testIds, onProgress: (p) => RT.toWorkspace(ctx.workspace.id, "job", { jobId, status: "running", ...p }) });
      RT.toWorkspace(ctx.workspace.id, "job", { jobId, status: "done", runId: run.id, passed: run.passed, total: run.total, agentId: a.id });
    } catch (e) { RT.toWorkspace(ctx.workspace.id, "job", { jobId, status: "error", error: e.message }); }
  });
  r.get("/api/agents/:id/test-runs", (ctx) => {
    const a = agentFor(ctx, ctx.params.id);
    return json(ctx.res, 200, S.find("testRuns", (x) => x.agentId === a.id).slice(-20).reverse());
  });

  // ---------- inbox ----------
  r.get("/api/conversations", (ctx) => {
    A.require(ctx, "inbox.view");
    const q = ctx.query;
    const status = q.get("status"), agentId = q.get("agentId"), channel = q.get("channel"), tag = q.get("tag"), assignee = q.get("assignee"), search = (q.get("q") || "").toLowerCase();
    const list = S.find("conversations", (c) => c.workspaceId === ctx.workspace.id && c.messages.length && c.channel !== "test"
      && (!status || (status === "active" ? ["open", "pending"].includes(c.status) : c.status === status))
      && (!agentId || c.agentId === agentId) && (!channel || c.channel === channel) && (!tag || c.tags.includes(tag))
      && (!assignee || (assignee === "me" ? c.assigneeId === ctx.user.id : assignee === "unassigned" ? !c.assigneeId : c.assigneeId === assignee))
      && (!search || c.messages.some((m) => m.content?.toLowerCase().includes(search)) || JSON.stringify(c.contact).toLowerCase().includes(search)))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, Number(q.get("limit") || 200));
    return json(ctx.res, 200, list.map(summary));
  });
  r.get("/api/conversations/:id", (ctx) => {
    const c = convFor(ctx, ctx.params.id);
    return json(ctx.res, 200, { ...summary(c), messages: c.messages, notes: c.notes, insights: c.insights, meta: c.meta, pending: c.pending });
  });
  r.put("/api/conversations/:id", async (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    const b = await readJson(ctx.req);
    if (b.status && b.status !== c.status) {
      if (!ctx.workspace.statuses.includes(b.status) && b.status !== "bot") fail(400, "Unknown status");
      setStatus(c, b.status, ctx.user.id);
    }
    for (const k of ["assigneeId", "teamId", "priority"]) if (k in b) c[k] = b[k];
    if (b.tags) c.tags = [...new Set(b.tags.map((t) => String(t).slice(0, 40)))];
    if (b.contact) c.contact = { ...c.contact, ...b.contact };
    c.updatedAt = S.now(); S.touch();
    RT.toWorkspace(c.workspaceId, "conversation", summary(c));
    audit(ctx, "conversation.update", c.id, b);
    return json(ctx.res, 200, summary(c));
  });
  r.post("/api/conversations/:id/reply", async (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    const b = await readJson(ctx.req);
    if (!b.content?.trim()) fail(400, "Reply is empty.");
    const m = await staffReply(c, ctx.user, b.content.trim().slice(0, 8000));
    if (b.resolve) setStatus(c, "resolved", ctx.user.id);
    return json(ctx.res, 200, m);
  });
  r.post("/api/conversations/:id/notes", async (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    const b = await readJson(ctx.req);
    const n = { id: S.newId("note"), content: String(b.content || "").slice(0, 4000), by: ctx.user.id, author: ctx.user.name, at: S.now() };
    c.notes.push(n); S.touch();
    RT.toWorkspace(c.workspaceId, "note", { conversationId: c.id, note: n });
    return json(ctx.res, 200, n);
  });
  r.post("/api/conversations/:id/takeover", (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    c.assigneeId = ctx.user.id;
    c.handoff ||= { reason: "Manual takeover", summary: "", by: "staff", at: S.now() };
    setStatus(c, "open", ctx.user.id);
    addMessage(c, { role: "system", content: `${ctx.user.name} joined the conversation.` });
    audit(ctx, "conversation.takeover", c.id);
    return json(ctx.res, 200, summary(c));
  });
  r.post("/api/conversations/:id/handback", (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    handBackToAi(c);
    audit(ctx, "conversation.handback", c.id);
    return json(ctx.res, 200, summary(c));
  });
  // Send a conversation to the agent's external helpdesk (Zendesk, Salesforce, …) on demand.
  r.post("/api/conversations/:id/external-ticket", async (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    const act = S.get("agents", c.agentId)?.actions.find((x) => x.type === "escalate" && x.config?.target && x.config.target !== "inbox");
    if (!act) fail(400, "Set a helpdesk under Actions → Hand off to a human first.");
    c.handoff ||= { reason: "Sent to helpdesk by a teammate", summary: "", by: "staff", at: S.now() };
    const ext = await createExternalTicket(act.config.target, act.config, c, c.handoff.summary);
    audit(ctx, "conversation.external_ticket", c.id, { target: act.config.target, ok: ext.ok });
    if (!ext.ok) fail(502, `${HELPDESK_TARGETS[act.config.target]?.label || act.config.target}: ${ext.error}`);
    return json(ctx.res, 200, ext);
  });
  r.post("/api/conversations/:id/read", (ctx) => { const c = convFor(ctx, ctx.params.id); c.unread = 0; S.touch(); return json(ctx.res, 200, { ok: true }); });
  r.post("/api/conversations/:id/assist", async (ctx) => {
    const c = convFor(ctx, ctx.params.id, "inbox.reply");
    const b = await readJson(ctx.req);
    const agent = S.get("agents", c.agentId);
    const transcript = c.messages.map((m) => `${m.role === "user" ? "Customer" : m.role === "human" ? `Teammate (${m.author?.name || ""})` : m.role === "assistant" ? "AI" : "System"}: ${m.content}`).join("\n").slice(-12000);
    const kind = b.kind || "draft";
    const prompts = {
      draft: "Draft the teammate's next reply to the customer. Friendly, specific, concise. Use facts from the transcript and these agent instructions only; mark anything you're unsure of in [brackets]. Return only the reply text.",
      summary: "Summarise this conversation for a teammate in 3 bullet points: the issue, what's been tried, what's needed next.",
      improve: `Rewrite this reply to be clearer, warmer and concise, keeping its meaning: """${b.text || ""}"""`,
    };
    try {
      const out = await AI.complete({ agent, system: `You help support teammates. Agent instructions for context:\n${agent?.instructions || ""}`, prompt: `${prompts[kind] || prompts.draft}\n\nTranscript:\n${transcript}` });
      return json(ctx.res, 200, { text: out.trim() });
    } catch (e) { fail(503, `AI assist unavailable: ${e.message}`); }
  });
  r.delete("/api/conversations/:id", (ctx) => {
    const c = convFor(ctx, ctx.params.id, "settings.manage");
    S.remove("conversations", (x) => x.id === c.id);
    audit(ctx, "conversation.delete", c.id);
    return json(ctx.res, 200, { ok: true });
  });

  // ---------- leads ----------
  r.get("/api/leads", (ctx) => {
    A.require(ctx, "leads.view");
    const agentId = ctx.query.get("agentId");
    const list = S.find("leads", (l) => l.workspaceId === ctx.workspace.id && (!agentId || l.agentId === agentId)).slice().reverse();
    if (ctx.query.get("format") === "csv") {
      const cols = ["createdAt", "name", "email", "phone", "company", "notes", "channel", "source", "agentId", "conversationId"];
      const csv = [cols.join(","), ...list.map((l) => cols.map((c) => `"${String(l[c] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
      audit(ctx, "leads.export");
      return text(ctx.res, 200, csv, "text/csv; charset=utf-8", { "content-disposition": "attachment; filename=parley-leads.csv" });
    }
    return json(ctx.res, 200, list);
  });
  r.delete("/api/leads/:id", (ctx) => {
    A.require(ctx, "leads.view");
    S.remove("leads", (l) => l.id === ctx.params.id && l.workspaceId === ctx.workspace.id);
    audit(ctx, "lead.delete", ctx.params.id);
    return json(ctx.res, 200, { ok: true });
  });

  // ---------- analytics ----------
  r.get("/api/analytics", (ctx) => {
    A.require(ctx, "analytics.view");
    return json(ctx.res, 200, metrics(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Math.min(Number(ctx.query.get("days") || 30), 365) }));
  });
  r.get("/api/analytics/gaps", (ctx) => {
    A.require(ctx, "analytics.view");
    return json(ctx.res, 200, gaps(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined, days: Number(ctx.query.get("days") || 30) }));
  });
  r.post("/api/analytics/classify", async (ctx) => {
    A.require(ctx, "analytics.view");
    if (!AI.status(null).live) fail(400, "Topic analysis needs an AI provider.");
    return json(ctx.res, 200, await classify(ctx.workspace.id, { agentId: ctx.query.get("agentId") || undefined }));
  });

  // ---------- Backstage ----------
  r.post("/api/backstage/chat", async (ctx) => {
    A.require(ctx, "analytics.view");
    if (!AI.status(null).live) fail(400, "Backstage needs an AI provider. Add a Gemini or Claude key.");
    const b = await readJson(ctx.req);
    const messages = (b.messages || []).filter((m) => ["user", "assistant"].includes(m.role) && m.content).slice(-20).map((m) => ({ role: m.role, content: String(m.content).slice(0, 8000) }));
    const send = sse(ctx.res, ctx.req);
    try {
      await Backstage.chat({ ws: ctx.workspace, user: ctx.user, messages, onText: (d) => send("delta", { text: d }), onTool: (name) => send("tool", { name }) });
      send("done", {});
    } catch (e) { send("error", { message: e.message }); }
    ctx.res.end();
  });
  r.post("/api/backstage/audit", async (ctx) => {
    A.require(ctx, "agents.manage");
    if (!AI.status(null).live) fail(400, "Audits need an AI provider.");
    return json(ctx.res, 200, { suggestions: await Backstage.audit(ctx.workspace) });
  });
  r.get("/api/suggestions", (ctx) => {
    A.require(ctx, "agents.view");
    const status = ctx.query.get("status");
    return json(ctx.res, 200, S.find("suggestions", (s) => s.workspaceId === ctx.workspace.id && (!status || s.status === status)).slice().reverse());
  });
  const suggestion = (ctx) => {
    A.require(ctx, "agents.manage");
    const s = S.get("suggestions", ctx.params.id);
    if (!s || s.workspaceId !== ctx.workspace.id) fail(404, "Suggestion not found");
    return { s, agent: agentFor(ctx, s.agentId, "agents.manage") };
  };
  r.post("/api/suggestions/:id/test", async (ctx) => {
    const { s, agent } = suggestion(ctx);
    if (!agent.tests.length) fail(400, "This agent has no tests yet. Add some under Tests first.");
    return json(ctx.res, 200, await testSuggestion(agent, s));
  });
  r.post("/api/suggestions/:id/apply", (ctx) => {
    const { s, agent } = suggestion(ctx);
    if (s.status !== "pending") fail(400, "Already handled.");
    applySuggestion(agent, s, ctx.user.id);
    audit(ctx, "suggestion.apply", s.id, { agentId: agent.id });
    return json(ctx.res, 200, s);
  });
  r.post("/api/suggestions/:id/reject", (ctx) => {
    const { s } = suggestion(ctx);
    s.status = "rejected"; s.rejectedAt = S.now(); S.touch();
    return json(ctx.res, 200, s);
  });

  // ---------- workspace settings ----------
  r.put("/api/workspace", async (ctx) => {
    A.require(ctx, "settings.manage");
    const b = await readJson(ctx.req);
    const ws = ctx.workspace;
    if (b.name) ws.name = String(b.name).slice(0, 80);
    if ("whiteLabel" in b) { if (b.whiteLabel && !planAllows(ws, "whiteLabel")) fail(402, "Removing Parley branding needs the Standard plan or higher."); ws.whiteLabel = !!b.whiteLabel; }
    for (const k of ["branding", "schedule", "privacy", "notifications", "sso"]) if (b[k]) ws[k] = { ...ws[k], ...b[k] };
    if (b.tags) ws.tags = b.tags.map((t) => String(t).trim().slice(0, 40)).filter(Boolean);
    if (b.statuses) ws.statuses = [...new Set(["open", "pending", "resolved", "closed", ...b.statuses.map((s) => String(s).trim().toLowerCase().slice(0, 30)).filter(Boolean)])];
    if (b.macros) ws.macros = b.macros.map((m) => ({ id: m.id || S.newId("mac"), title: String(m.title || "Macro").slice(0, 80), body: String(m.body || "").slice(0, 4000) }));
    if (b.teams) ws.teams = b.teams.map((t) => ({ id: t.id || S.newId("tea"), name: String(t.name || "Team").slice(0, 60), memberIds: (t.memberIds || []).filter((id) => A.membership(id, ws.id)) }));
    if (b.rules) ws.rules = b.rules.map((x) => ({ id: x.id || S.newId("rul"), name: String(x.name || "Rule").slice(0, 80), enabled: x.enabled !== false, event: x.event === "created" ? "created" : "escalated", match: x.match || {}, then: x.then || {} }));
    if (b.customRoles) {
      A.require(ctx, "members.manage");
      ws.customRoles = b.customRoles.map((r) => ({ id: r.id || S.newId("rol"), name: String(r.name || "Role").slice(0, 40), permissions: (r.permissions || []).filter((p) => A.PERMISSIONS[p]) }));
    }
    if ("auditsEnabled" in b) ws.auditsEnabled = !!b.auditsEnabled;
    S.touch();
    audit(ctx, "workspace.update", ws.id, { fields: Object.keys(b) });
    return json(ctx.res, 200, { ...ws, credits: creditStatus(ws) });
  });
  r.delete("/api/workspace", (ctx) => {
    A.require(ctx);
    if (ctx.member?.role !== "owner") fail(403, "Only owners can delete a workspace.");
    const id = ctx.workspace.id;
    for (const c of ["agents", "conversations", "leads", "members", "invites", "apiKeys", "webhooks", "suggestions", "testRuns", "usage"]) S.remove(c, (x) => x.workspaceId === id);
    S.remove("workspaces", (w) => w.id === id);
    return json(ctx.res, 200, { ok: true });
  });

  r.get("/api/workspace/members", (ctx) => {
    A.require(ctx, "inbox.view");
    const online = RT.onlineUsers(ctx.workspace.id);
    const members = S.find("members", (m) => m.workspaceId === ctx.workspace.id).map((m) => ({ ...m, user: A.publicUser(S.get("users", m.userId)), online: online.includes(m.userId) }));
    const invites = A.can(ctx, "members.manage") ? S.find("invites", (i) => i.workspaceId === ctx.workspace.id && i.expiresAt > Date.now()).map(({ tokenHash, ...i }) => i) : [];
    return json(ctx.res, 200, { members, invites });
  });
  r.put("/api/workspace/members/:id", async (ctx) => {
    A.require(ctx, "members.manage");
    const m = S.get("members", ctx.params.id);
    if (!m || m.workspaceId !== ctx.workspace.id) fail(404, "Member not found");
    const b = await readJson(ctx.req);
    if (!A.BUILTIN_ROLES[b.role] && !ctx.workspace.customRoles.some((r) => r.id === b.role)) fail(400, "Unknown role");
    if ((m.role === "owner" || b.role === "owner") && ctx.member.role !== "owner") fail(403, "Only owners can change owner roles.");
    if (m.role === "owner" && b.role !== "owner" && S.find("members", (x) => x.workspaceId === ctx.workspace.id && x.role === "owner").length === 1) fail(400, "A workspace needs at least one owner.");
    m.role = b.role; S.touch();
    audit(ctx, "member.role", m.userId, { role: b.role });
    return json(ctx.res, 200, m);
  });
  r.delete("/api/workspace/members/:id", (ctx) => {
    A.require(ctx, "members.manage");
    const m = S.get("members", ctx.params.id);
    if (!m || m.workspaceId !== ctx.workspace.id) fail(404, "Member not found");
    if (m.role === "owner" && S.find("members", (x) => x.workspaceId === ctx.workspace.id && x.role === "owner").length === 1) fail(400, "You can't remove the last owner.");
    S.remove("members", (x) => x.id === m.id);
    audit(ctx, "member.remove", m.userId);
    return json(ctx.res, 200, { ok: true });
  });
  r.delete("/api/workspace/invites/:id", (ctx) => {
    A.require(ctx, "members.manage");
    S.remove("invites", (i) => i.id === ctx.params.id && i.workspaceId === ctx.workspace.id);
    return json(ctx.res, 200, { ok: true });
  });

  // API keys
  r.get("/api/workspace/keys", (ctx) => { A.require(ctx, "api.manage"); return json(ctx.res, 200, S.find("apiKeys", (k) => k.workspaceId === ctx.workspace.id).map(({ hash, ...k }) => k)); });
  r.post("/api/workspace/keys", async (ctx) => {
    A.require(ctx, "api.manage");
    const b = await readJson(ctx.req);
    const { key, raw } = A.createApiKey(ctx.workspace.id, b.name, ctx.user.id);
    audit(ctx, "apikey.create", key.id, { name: key.name });
    return json(ctx.res, 200, { id: key.id, name: key.name, key: raw });
  });
  r.delete("/api/workspace/keys/:id", (ctx) => {
    A.require(ctx, "api.manage");
    S.remove("apiKeys", (k) => k.id === ctx.params.id && k.workspaceId === ctx.workspace.id);
    audit(ctx, "apikey.revoke", ctx.params.id);
    return json(ctx.res, 200, { ok: true });
  });

  // Webhooks
  r.get("/api/workspace/webhooks", (ctx) => {
    A.require(ctx, "api.manage");
    const hooks = S.find("webhooks", (h) => h.workspaceId === ctx.workspace.id);
    const deliveries = S.find("deliveries", (d) => d.workspaceId === ctx.workspace.id).slice(-50).reverse();
    return json(ctx.res, 200, { hooks, deliveries });
  });
  r.post("/api/workspace/webhooks", async (ctx) => {
    A.require(ctx, "api.manage");
    const b = await readJson(ctx.req);
    try { const u = new URL(b.url); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { fail(400, "Enter a valid http(s) URL."); }
    const h = S.insert("webhooks", { id: S.newId("whk"), workspaceId: ctx.workspace.id, url: b.url, events: (b.events?.length ? b.events : ["*"]).filter((e) => e === "*" || WEBHOOK_EVENTS[e]), secret: "whsec_" + crypto.randomBytes(20).toString("hex"), enabled: true, createdAt: S.now() });
    audit(ctx, "webhook.create", h.id, { url: h.url });
    return json(ctx.res, 200, h);
  });
  r.put("/api/workspace/webhooks/:id", async (ctx) => {
    A.require(ctx, "api.manage");
    const h = S.one("webhooks", (x) => x.id === ctx.params.id && x.workspaceId === ctx.workspace.id) || fail(404, "Webhook not found");
    const b = await readJson(ctx.req);
    if ("enabled" in b) h.enabled = !!b.enabled;
    if (b.events) h.events = b.events;
    S.touch();
    return json(ctx.res, 200, h);
  });
  r.delete("/api/workspace/webhooks/:id", (ctx) => {
    A.require(ctx, "api.manage");
    S.remove("webhooks", (h) => h.id === ctx.params.id && h.workspaceId === ctx.workspace.id);
    audit(ctx, "webhook.delete", ctx.params.id);
    return json(ctx.res, 200, { ok: true });
  });

  // Audit log
  r.get("/api/workspace/audit", (ctx) => {
    A.require(ctx, "audit.view");
    const users = Object.fromEntries(S.all("users").map((u) => [u.id, u.email]));
    return json(ctx.res, 200, S.find("audit", (a) => a.workspaceId === ctx.workspace.id).slice(-300).reverse().map((a) => ({ ...a, user: users[a.userId] || (a.apiKeyId ? "API key" : null) })));
  });

  // Billing
  r.post("/api/workspace/billing/plan", async (ctx) => {
    A.require(ctx, "billing.manage");
    const b = await readJson(ctx.req);
    if (!PLANS[b.plan]) fail(400, "Unknown plan");
    const price = process.env[`STRIPE_PRICE_${b.plan.toUpperCase()}`];
    if (process.env.STRIPE_SECRET_KEY && price && b.plan !== "free") {
      const r2 = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST", headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ mode: "subscription", "line_items[0][price]": price, "line_items[0][quantity]": "1", success_url: `${baseUrl(ctx.req)}/app#/settings/billing?paid=1`, cancel_url: `${baseUrl(ctx.req)}/app#/settings/billing`, client_reference_id: ctx.workspace.id, "metadata[workspaceId]": ctx.workspace.id, "metadata[plan]": b.plan, customer_email: ctx.user.email }),
      });
      const d = await r2.json();
      if (!r2.ok) fail(502, d.error?.message || "Stripe error");
      return json(ctx.res, 200, { checkoutUrl: d.url });
    }
    ctx.workspace.plan = b.plan; S.touch();
    audit(ctx, "billing.plan", b.plan);
    return json(ctx.res, 200, { plan: b.plan, credits: creditStatus(ctx.workspace) });
  });
  r.put("/api/workspace/billing/auto-recharge", async (ctx) => {
    A.require(ctx, "billing.manage");
    const b = await readJson(ctx.req);
    ctx.workspace.credits.autoRecharge = {
      enabled: !!b.enabled, threshold: Math.max(0, Math.round(Number(b.threshold) || 0)),
      credits: Math.max(100, Math.round(Number(b.credits) || 1000)), maxPerMonth: Math.max(1, Math.min(50, Math.round(Number(b.maxPerMonth) || 3))),
    };
    S.touch(ctx.workspace);
    audit(ctx, "billing.auto_recharge", null, ctx.workspace.credits.autoRecharge);
    maybeRecharge(ctx.workspace).catch(() => {});
    return json(ctx.res, 200, creditStatus(ctx.workspace));
  });
  // One-off top-up: Stripe Checkout when configured, otherwise added directly (self-hosted).
  r.post("/api/workspace/billing/topup", async (ctx) => {
    A.require(ctx, "billing.manage");
    const b = await readJson(ctx.req);
    const credits = Math.max(100, Math.min(1_000_000, Math.round(Number(b.credits) || 0)));
    if (process.env.STRIPE_SECRET_KEY) {
      const r2 = await fetch(`${process.env.STRIPE_API_BASE || "https://api.stripe.com"}/v1/checkout/sessions`, {
        method: "POST", headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          mode: "payment", "line_items[0][quantity]": "1", "line_items[0][price_data][currency]": "usd", "line_items[0][price_data][unit_amount]": String(creditPrice(credits)),
          "line_items[0][price_data][product_data][name]": `${credits.toLocaleString()} Parley message credits`,
          "payment_intent_data[setup_future_usage]": "off_session",
          ...(ctx.workspace.stripeCustomer ? { customer: ctx.workspace.stripeCustomer } : { customer_creation: "always", customer_email: ctx.user.email }),
          success_url: `${baseUrl(ctx.req)}/app#/settings/billing`, cancel_url: `${baseUrl(ctx.req)}/app#/settings/billing`,
          "metadata[workspaceId]": ctx.workspace.id, "metadata[topupCredits]": String(credits),
        }),
      });
      const d = await r2.json();
      if (!r2.ok) fail(502, d.error?.message || "Stripe error");
      return json(ctx.res, 200, { checkoutUrl: d.url });
    }
    const entry = await recharge(ctx.workspace, credits, "manual");
    return json(ctx.res, 200, { entry, credits: creditStatus(ctx.workspace) });
  });
  r.post("/api/workspace/billing/credits", async (ctx) => {
    A.require(ctx, "billing.manage");
    const b = await readJson(ctx.req);
    if (process.env.STRIPE_SECRET_KEY) fail(400, "Extra credits are purchased through Stripe on this server.");
    ctx.workspace.credits.extra = Math.max(0, Number(b.extra) || 0); S.touch();
    audit(ctx, "billing.credits", String(ctx.workspace.credits.extra));
    return json(ctx.res, 200, creditStatus(ctx.workspace));
  });
}

// Stripe → plan changes after checkout.
export function mountStripe(r) {
  r.post("/webhooks/stripe", async (ctx) => {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) fail(404, "Stripe not configured");
    const raw = (await (await import("../lib/http.js")).readRaw(ctx.req)).toString("utf8");
    const parts = Object.fromEntries(String(ctx.req.headers["stripe-signature"] || "").split(",").map((kv) => kv.split("=")));
    const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${raw}`).digest("hex");
    if (!parts.v1 || parts.v1.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected)) || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) fail(400, "Bad signature");
    const ev = JSON.parse(raw);
    if (ev.type === "checkout.session.completed") {
      const o = ev.data.object;
      const { workspaceId, plan, topupCredits } = o.metadata || {};
      const ws = S.get("workspaces", workspaceId);
      if (ws && o.customer) ws.stripeCustomer = o.customer;
      if (ws && PLANS[plan]) { ws.plan = plan; audit({ workspace: ws }, "billing.plan", plan, { via: "stripe" }); }
      if (ws && topupCredits && !(ws.credits.recharges || []).some((x) => x.stripeId === o.id)) {
        ws.credits.extra = (ws.credits.extra || 0) + Number(topupCredits);
        ws.credits.recharges = [...(ws.credits.recharges || []), { id: S.newId("rch"), at: S.now(), credits: Number(topupCredits), amountCents: o.amount_total, reason: "purchase", ok: true, stripeId: o.id }].slice(-50);
        audit({ workspace: ws }, "billing.recharge", topupCredits, { via: "stripe checkout" });
      }
      if (ws) S.touch(ws);
    }
    if (ev.type === "customer.subscription.deleted") {
      const ws = S.all("workspaces").find((w) => w.stripeCustomer === ev.data.object.customer);
      if (ws) { ws.plan = "free"; S.touch(); audit({ workspace: ws }, "billing.plan", "free", { via: "stripe" }); }
    }
    return json(ctx.res, 200, { received: true });
  });
}
