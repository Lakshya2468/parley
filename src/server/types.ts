// Domain types shared by the server (and, where noted, the browser).

export type Appearance = {
  displayName: string; accent: string; theme: "light" | "dark" | "auto" | string; position: "right" | "left" | string;
  welcome: string; placeholder: string; starters: string[]; avatar: string; bubbleLabel: string; language: string;
  voiceInput: boolean; showSources: boolean; collectFeedback: boolean;
};
export type Security = { allowedDomains: string[]; rateLimitPerMinute: number; identitySecret: string; requireIdentity: boolean };
export type Procedure = { id: string; name: string; trigger: string; steps: string; enabled: boolean };
export type AgentAction = { id: string; type: string; enabled: boolean; config: Record<string, any> };
export type AgentChannels = Record<string, Record<string, any>>;
export type AgentTest = { id: string; kind: "qa" | "simulation"; name: string; question: string; persona: string; goal: string; expected: string; maxTurns: number; opening?: string };
export type AgentSnapshot = {
  name: string; instructions: string; provider: string; model: string; effort: string; strictKnowledge: boolean;
  appearance: Appearance; procedures: Procedure[]; actions: AgentAction[]; security: Security;
};

export type Branding = { name: string; url: string };
export type Schedule = { enabled: boolean; timezone: string; days: Record<string, [string, string][]> };
export type Team = { id: string; name: string; memberIds: string[]; rr?: number };
export type RoutingRule = {
  id: string; name: string; enabled: boolean; event: "created" | "escalated";
  match: { agentId?: string; channel?: string; keyword?: string; tag?: string };
  then: { assignTo?: string; teamId?: string; addTag?: string; priority?: string };
};
export type Macro = { id: string; title: string; body: string };
export type CustomRole = { id: string; name: string; permissions: string[] };
export type Privacy = { retentionDays: number; redactPII: boolean };
export type SsoSettings = { enabled: boolean; allowedDomain: string; defaultRole: string };
export type Notifications = { email: string; slackWebhook: string };
export type AutoRecharge = { enabled: boolean; threshold: number; credits: number; maxPerMonth: number };
export type RechargeEntry = { id: string; at: string; credits: number; amountCents: number; reason: string; ok: boolean; error?: string; note?: string; stripeId?: string };
export type Billing = { autoRecharge?: AutoRecharge; recharges?: RechargeEntry[] };

export type Contact = { name?: string; email?: string; phone?: string; userId?: string; verified?: boolean; emailVerified?: boolean; metadata?: Record<string, unknown>; [k: string]: unknown };
export type Handoff = { reason?: string; summary?: string; by?: string; at: string; returnedAt?: string; external?: { target: string; ok: boolean; id?: unknown; url?: string | null; error?: string; at: string } };
export type Csat = { score: number; comment: string; at: string };
export type Note = { id: string; content: string; by: string; author: string; at: string };
export type PendingMap = Record<string, { tool: string; args: Record<string, unknown>; at: string }>;
export type ConvMeta = Record<string, any>;
/** How the workspace keeps its promises (see promises.ts). */
export type PromiseSettings = { enabled: boolean; remindMinutes: number; updateCustomer: boolean; showCustomer: boolean };
export type Asset = { kind: "whatsapp" | "messenger" | "instagram"; id: string; name: string; detail?: string; token?: string; wabaId?: string; pageId?: string };
export type Insights = { topic: string; sentiment: string; at: string };

export type UiBlock = {
  type: string; id?: string; formType?: string; title?: string; text?: string; image?: string; url?: string;
  buttons?: { label: string; url?: string }[];
  items?: { title: string; subtitle?: string; price?: string; image?: string; url?: string }[];
  fields?: { name: string; label: string; type: string; options?: string[]; required?: boolean }[];
  steps?: { label: string; done: boolean }[];
  submitLabel?: string;
};
export type MessageSource = { title: string; url: string | null; type: string };
export type ToolTrace = { tool: string; args: unknown; result: string; ms: number; test?: boolean };
export type MessageTrace = {
  provider?: string; model?: string; ms?: number; hits?: { title: string; score: number }[]; tools?: ToolTrace[];
  confirmed?: unknown; limit?: boolean; error?: string; delivery?: { ok: boolean; error?: string }; promise?: boolean;
};
export type Author = { name?: string };
export type CrawlPage = { url: string; title: string; text: string };

export type TestTurn = { role: "user" | "agent"; text: string; tools?: ToolTrace[] };
export type TestResult = { testId: string; name: string; pass: boolean; reason: string; turns: TestTurn[]; error?: boolean };
export type SuggestionPayload = { question?: string; answer?: string; instructions?: string; name?: string; trigger?: string; steps?: string };
export type SuggestionTest = { before: { passed: number; total: number }; after: { passed: number; total: number }; at: string; results: { name: string; pass: boolean; reason: string }[] };
