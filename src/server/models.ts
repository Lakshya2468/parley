// Domain objects, defaults, version snapshots.
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db, T, type Agent, type Conversation, type Workspace, type AgentRow } from "./repo";
import { newId, now, randomHex } from "./util";
import type { Appearance, Security, Schedule, AgentSnapshot } from "./types";

export const DEFAULT_APPEARANCE: Appearance = {
  displayName: "Assistant",
  accent: "#5B2BFF",
  theme: "light",
  position: "right",
  welcome: "Hi there! Ask me anything.",
  placeholder: "Type your question…",
  starters: [],
  avatar: "spark",
  bubbleLabel: "",
  language: "auto",
  voiceInput: true,
  showSources: true,
  collectFeedback: true,
};

export const DEFAULT_SECURITY: Omit<Security, "identitySecret"> = {
  allowedDomains: [],      // empty = embeddable anywhere
  rateLimitPerMinute: 20,  // per visitor
  requireIdentity: false,
};

/** Names of the sample agent every workspace starts with (the second is from before the rename). */
export const GUIDE_NAMES = ["Beyond Guide", "Parley Guide"];

export function newAgent(workspaceId: string, { name, instructions }: { name?: string; instructions?: string } = {}): AgentRow {
  const t = now();
  const nm = String(name || "").trim();
  return {
    id: newId("agt"),
    workspaceId,
    name: (nm || "Untitled agent").slice(0, 80),
    instructions:
      instructions ||
      "You are a friendly, concise support agent. Answer using the knowledge provided. If the answer isn't in the knowledge, say you're not sure and offer to connect the visitor with a human.",
    provider: "auto",
    model: "",
    effort: "low",
    strictKnowledge: true,
    status: "live",
    appearance: { ...DEFAULT_APPEARANCE, displayName: nm.slice(0, 80) || "Assistant" },
    security: { ...DEFAULT_SECURITY, identitySecret: randomHex(24) },
    procedures: [],
    actions: [
      { id: newId("act"), type: "escalate", enabled: true, config: { target: "inbox" } },
      { id: newId("act"), type: "collect_lead", enabled: false, config: { fields: ["name", "email"], when: "The visitor shows buying interest or asks for a demo, quote or callback." } },
    ],
    channels: {},
    tests: [],
    knowledgeVersion: 0,
    createdAt: t,
    updatedAt: t,
  };
}

export const DEFAULT_SCHEDULE: Schedule = {
  enabled: false,
  timezone: "UTC",
  days: { mon: [["09:00", "17:00"]], tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]], thu: [["09:00", "17:00"]], fri: [["09:00", "17:00"]], sat: [], sun: [] },
};

export function newWorkspace(name?: string): Workspace {
  const t = now();
  return {
    id: newId("wsp"),
    name: (String(name || "").trim() || "My workspace").slice(0, 80),
    plan: "free",
    creditsUsed: 0,
    creditsExtra: 0,
    creditsPeriodStart: t,
    billing: {},
    stripeCustomer: null,
    whiteLabel: false,
    branding: { name: "", url: "" },
    schedule: structuredClone(DEFAULT_SCHEDULE),
    teams: [],
    rules: [],
    macros: [
      { id: newId("mac"), title: "Thanks for waiting", body: "Thanks for your patience! I'm looking into this now and will get back to you shortly." },
      { id: newId("mac"), title: "Resolved?", body: "Is there anything else I can help you with today?" },
    ],
    tags: ["billing", "bug", "feature request", "urgent"],
    promiseSettings: { enabled: true, remindMinutes: 60, updateCustomer: false, showCustomer: true },
    statuses: ["open", "pending", "resolved", "closed"],
    customRoles: [],
    privacy: { retentionDays: 0, redactPII: false },
    sso: { enabled: false, allowedDomain: "", defaultRole: "member" },
    notifications: { email: "", slackWebhook: "" },
    auditsEnabled: true,
    lastAuditAt: null,
    createdAt: t,
  };
}

/** The workspace as the dashboard sees it (internal billing fields removed). */
export function workspaceView(ws: Workspace) {
  const { creditsUsed: _u, creditsExtra: _e, creditsPeriodStart: _p, billing: _b, stripeCustomer, ...rest } = ws;
  return { ...rest, hasStripeCustomer: !!stripeCustomer };
}

export function newConversation(agent: Agent, channel: string, extra: Partial<Conversation> = {}): Conversation {
  const t = now();
  return {
    id: newId("cnv"),
    agentId: agent.id,
    workspaceId: agent.workspaceId,
    channel,              // web | playground | api | slack | whatsapp | messenger | instagram | telegram | email | voice | sms | test
    status: "bot",        // bot | open | pending | resolved | closed
    assigneeId: null,
    teamId: null,
    priority: "normal",
    tags: [],
    contact: {},          // { name, email, phone, userId, verified }
    externalId: null,     // thread id on the channel (slack thread, whatsapp number, email thread)
    token: randomHex(16), // lets the visitor's widget read live updates
    handoff: null,
    csat: null,
    notes: [],
    pending: {},          // actions waiting for visitor confirmation
    meta: {},
    insights: null,
    unread: 0,
    title: "",
    preview: "",
    messageCount: 0,
    hasUserMessage: false,
    firstResponseAt: null,
    resolvedAt: null,
    createdAt: t,
    updatedAt: t,
    messages: [],
    ...extra,
  };
}

// ---------- versions ----------
const VERSIONED = ["name", "instructions", "provider", "model", "effort", "strictKnowledge", "appearance", "procedures", "actions", "security"] as const;
const MAX_VERSIONS = 40;

export async function snapshotAgent(agent: Agent, note: string | undefined, userId: string | null | undefined) {
  if (agent._virtual) return;
  const snapshot = Object.fromEntries(VERSIONED.map((k) => [k, structuredClone(agent[k])])) as AgentSnapshot;
  const sourceIds = (await db().select({ id: T.sources.id }).from(T.sources).where(eq(T.sources.agentId, agent.id))).map((s) => s.id);
  await db().insert(T.agentVersions).values({ id: newId("ver"), agentId: agent.id, at: now(), by: userId || null, note: (note || "Update").slice(0, 200), snapshot, sourceIds });
  const keep = (await db().select({ id: T.agentVersions.id }).from(T.agentVersions).where(eq(T.agentVersions.agentId, agent.id)).orderBy(desc(T.agentVersions.at)).limit(MAX_VERSIONS)).map((v) => v.id);
  if (keep.length >= MAX_VERSIONS) await db().delete(T.agentVersions).where(and(eq(T.agentVersions.agentId, agent.id), notInArray(T.agentVersions.id, keep)));
}

export async function versionsOf(agentId: string) {
  return db().select({ id: T.agentVersions.id, at: T.agentVersions.at, by: T.agentVersions.by, note: T.agentVersions.note, sourceIds: T.agentVersions.sourceIds })
    .from(T.agentVersions).where(eq(T.agentVersions.agentId, agentId)).orderBy(T.agentVersions.at);
}

export async function getVersion(agentId: string, versionId: string) {
  return (await db().select().from(T.agentVersions).where(and(eq(T.agentVersions.agentId, agentId), eq(T.agentVersions.id, versionId))))[0] ?? null;
}

/** The fields a restore writes back. */
export function restorePatch(snapshot: AgentSnapshot): Partial<Agent> {
  const s = structuredClone(snapshot);
  return Object.fromEntries(VERSIONED.filter((k) => k in s).map((k) => [k, s[k]])) as Partial<Agent>;
}

// Public projection for the widget: nothing secret.
export function publicAgent(agent: Agent, workspace: Workspace | null) {
  return {
    id: agent.id,
    appearance: agent.appearance,
    whiteLabel: !!workspace?.whiteLabel,
    branding: workspace?.whiteLabel ? workspace.branding : null,
    requireIdentity: agent.security.requireIdentity,
    status: agent.status,
  };
}
