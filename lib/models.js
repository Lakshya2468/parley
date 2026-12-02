// Domain objects, defaults and migrations.
import crypto from "node:crypto";
import * as S from "./store.js";

export const DEFAULT_APPEARANCE = {
  displayName: "Assistant",
  accent: "#FF5B37",
  theme: "light",
  position: "right",
  welcome: "Hi there! 👋 Ask me anything.",
  placeholder: "Type your question…",
  starters: [],
  avatar: "spark",
  bubbleLabel: "",
  language: "auto",
  voiceInput: true,
  showSources: true,
  collectFeedback: true,
};

export const DEFAULT_SECURITY = {
  allowedDomains: [],      // empty = embeddable anywhere
  rateLimitPerMinute: 20,  // per visitor
  identitySecret: null,    // HMAC secret for Parley.identify()
  requireIdentity: false,
};

export function newAgent(workspaceId, { name, instructions } = {}) {
  const t = S.now();
  return {
    id: S.newId("agt"),
    workspaceId,
    name: (name || "Untitled agent").slice(0, 80),
    instructions:
      instructions ||
      "You are a friendly, concise support agent. Answer using the knowledge provided. If the answer isn't in the knowledge, say you're not sure and offer to connect the visitor with a human.",
    provider: "auto",
    model: "",
    effort: "low",
    strictKnowledge: true,
    status: "live",
    appearance: { ...DEFAULT_APPEARANCE, displayName: name || "Assistant" },
    security: { ...DEFAULT_SECURITY, identitySecret: crypto.randomBytes(24).toString("hex") },
    sources: [],
    procedures: [],
    actions: [
      { id: S.newId("act"), type: "escalate", enabled: true, config: { target: "inbox" } },
      { id: S.newId("act"), type: "collect_lead", enabled: false, config: { fields: ["name", "email"], when: "The visitor shows buying interest or asks for a demo, quote or callback." } },
    ],
    channels: {},
    tests: [],
    versions: [],
    createdAt: t,
    updatedAt: t,
  };
}

// Bring older records up to date (safe to run on every boot).
export function migrateAgent(a) {
  a.appearance = { ...DEFAULT_APPEARANCE, ...(a.appearance || {}) };
  a.security = { ...DEFAULT_SECURITY, ...(a.security || {}) };
  a.security.identitySecret ||= crypto.randomBytes(24).toString("hex");
  a.provider ??= "auto";
  a.model ??= "";
  a.status ??= "live";
  a.procedures ??= [];
  a.actions ??= [{ id: S.newId("act"), type: "escalate", enabled: true, config: { target: "inbox" } }];
  a.channels ??= {};
  a.tests ??= [];
  a.versions ??= [];
  a.sources ??= [];
  return a;
}

export const DEFAULT_SCHEDULE = {
  enabled: false,
  timezone: "UTC",
  days: { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [], sun: [] },
};

export function newWorkspace(name) {
  return {
    id: S.newId("wsp"),
    name: (name || "My workspace").slice(0, 80),
    plan: "free",
    credits: { used: 0, periodStart: S.now(), extra: 0 },
    whiteLabel: false,
    branding: { name: "", url: "" },
    schedule: structuredClone(DEFAULT_SCHEDULE),
    teams: [],
    rules: [],
    macros: [
      { id: S.newId("mac"), title: "Thanks for waiting", body: "Thanks for your patience! I'm looking into this now and will get back to you shortly." },
      { id: S.newId("mac"), title: "Resolved?", body: "Is there anything else I can help you with today?" },
    ],
    tags: ["billing", "bug", "feature request", "urgent"],
    statuses: ["open", "pending", "resolved", "closed"],
    customRoles: [],
    privacy: { retentionDays: 0, redactPII: false },
    sso: { enabled: false, allowedDomain: "", defaultRole: "member" },
    notifications: { email: "", slackWebhook: "" },
    createdAt: S.now(),
  };
}

export function migrateWorkspace(w) {
  const d = newWorkspace(w.name);
  for (const k of Object.keys(d)) if (w[k] === undefined) w[k] = d[k];
  return w;
}

export function newConversation(agent, channel, extra = {}) {
  return {
    id: S.newId("cnv"),
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    channel,              // web | playground | api | slack | whatsapp | messenger | instagram | telegram | email | voice | test
    status: "bot",        // bot | open | pending | resolved | closed
    assigneeId: null,
    teamId: null,
    priority: "normal",
    tags: [],
    contact: {},          // { name, email, phone, userId, verified }
    externalId: null,     // thread id on the channel (slack thread, whatsapp number, email thread)
    token: crypto.randomBytes(16).toString("hex"), // lets the visitor's widget read live updates
    handoff: null,
    csat: null,
    notes: [],
    pending: {},          // actions waiting for visitor confirmation
    messages: [],
    unread: 0,
    createdAt: S.now(),
    updatedAt: S.now(),
    ...extra,
  };
}

export function migrateConversation(c, agent) {
  c.workspaceId ??= agent?.workspaceId ?? null;
  c.channel = c.channel === "widget" ? "web" : c.channel;
  c.status ??= "bot";
  c.tags ??= [];
  c.contact ??= {};
  c.notes ??= [];
  c.pending ??= {};
  c.token ??= crypto.randomBytes(16).toString("hex");
  c.priority ??= "normal";
  c.unread ??= 0;
  return c;
}

export function migrateAll() {
  for (const w of S.all("workspaces")) migrateWorkspace(w);
  for (const a of S.all("agents")) migrateAgent(a);
  for (const c of S.all("conversations")) migrateConversation(c, S.get("agents", c.agentId));
  S.touch();
}

// Snapshot the editable config of an agent so changes can be rolled back.
const VERSIONED = ["name", "instructions", "provider", "model", "effort", "strictKnowledge", "appearance", "procedures", "actions", "security"];
export function snapshotAgent(agent, note, userId) {
  const snap = Object.fromEntries(VERSIONED.map((k) => [k, structuredClone(agent[k])]));
  agent.versions.push({ id: S.newId("ver"), at: S.now(), by: userId || null, note: note || "Update", snapshot: snap, sourceIds: agent.sources.map((s) => s.id) });
  if (agent.versions.length > 40) agent.versions = agent.versions.slice(-40);
}
export function restoreAgent(agent, versionId) {
  const v = agent.versions.find((x) => x.id === versionId);
  if (!v) return false;
  Object.assign(agent, structuredClone(v.snapshot));
  return true;
}

// Public projection for the widget: nothing secret.
export function publicAgent(agent, workspace) {
  return {
    id: agent.id,
    appearance: agent.appearance,
    whiteLabel: !!workspace?.whiteLabel,
    branding: workspace?.whiteLabel ? workspace.branding : null,
    requireIdentity: agent.security.requireIdentity,
    status: agent.status,
  };
}
