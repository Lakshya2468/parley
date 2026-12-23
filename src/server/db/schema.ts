// Postgres schema (Supabase in production, PGlite for local development).
// Column names are snake_case in the database (drizzle `casing: "snake_case"`).
import { pgTable, text, integer, boolean, jsonb, bigserial, bigint, index, uniqueIndex, primaryKey, customType } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { sealSecrets, openSecrets } from "../seal";
import type {
  Appearance, Security, Procedure, AgentAction, AgentChannels, AgentTest, AgentSnapshot, Branding, Schedule, Team, RoutingRule, Macro,
  CustomRole, Privacy, SsoSettings, Notifications, Billing, Contact, Handoff, Csat, Note, PendingMap, ConvMeta, Insights, UiBlock, MessageSource,
  MessageTrace, Author, CrawlPage, TestResult, SuggestionPayload, SuggestionTest, PromiseSettings, Asset,
} from "../types";

// timestamptz that always reads back as an ISO-8601 string ("2026-12-03T10:00:00.000Z").
const isoTimestamp = customType<{ data: string; driverData: string | Date }>({
  dataType: () => "timestamp with time zone",
  fromDriver: (v) => (v instanceof Date ? v : new Date(String(v).replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00"))).toISOString(),
  toDriver: (v) => v,
});
const ts = () => isoTimestamp();
/** jsonb whose secret fields (tokens, keys, passwords) are encrypted at rest and decrypted on read. */
const sealedJson = customType<{ data: unknown; driverData: unknown }>({
  dataType: () => "jsonb",
  toDriver: (v) => JSON.stringify(sealSecrets(v)),
  fromDriver: (v) => openSecrets(typeof v === "string" ? JSON.parse(v) : v),
});
const created = () => ts().notNull().default(sql`now()`);

// ---------- accounts ----------
export const users = pgTable("users", {
  id: text().primaryKey(),
  email: text().notNull(),
  name: text().notNull(),
  passwordHash: text(),
  sso: jsonb().$type<{ sub: string } | null>(),
  createdAt: created(),
}, (t) => [uniqueIndex("users_email_idx").on(t.email)]);

export const sessions = pgTable("sessions", {
  id: text().primaryKey(),
  tokenHash: text().notNull(),
  userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
  expiresAt: ts().notNull(),
  createdAt: created(),
}, (t) => [uniqueIndex("sessions_token_idx").on(t.tokenHash), index("sessions_user_idx").on(t.userId)]);

export const workspaces = pgTable("workspaces", {
  id: text().primaryKey(),
  name: text().notNull(),
  plan: text().notNull().default("free"),
  creditsUsed: integer().notNull().default(0),
  creditsExtra: integer().notNull().default(0),
  creditsPeriodStart: ts().notNull().default(sql`now()`),
  billing: jsonb().$type<Billing>().notNull().default({}),
  stripeCustomer: text(),
  whiteLabel: boolean().notNull().default(false),
  branding: jsonb().$type<Branding>().notNull(),
  schedule: jsonb().$type<Schedule>().notNull(),
  teams: jsonb().$type<Team[]>().notNull().default([]),
  rules: jsonb().$type<RoutingRule[]>().notNull().default([]),
  macros: jsonb().$type<Macro[]>().notNull().default([]),
  tags: jsonb().$type<string[]>().notNull().default([]),
  statuses: jsonb().$type<string[]>().notNull().default([]),
  customRoles: jsonb().$type<CustomRole[]>().notNull().default([]),
  privacy: jsonb().$type<Privacy>().notNull(),
  sso: jsonb().$type<SsoSettings>().notNull(),
  notifications: jsonb().$type<Notifications>().notNull(),
  promiseSettings: jsonb().$type<PromiseSettings>().notNull().default({ enabled: true, remindMinutes: 60, updateCustomer: false, showCustomer: true }),
  auditsEnabled: boolean().notNull().default(true),
  lastAuditAt: ts(),
  createdAt: created(),
}, (t) => [index("workspaces_stripe_idx").on(t.stripeCustomer)]);

export const members = pgTable("members", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text().notNull(),
  lastSeenAt: ts(),
  createdAt: created(),
}, (t) => [uniqueIndex("members_ws_user_idx").on(t.workspaceId, t.userId), index("members_user_idx").on(t.userId)]);

export const invites = pgTable("invites", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  email: text().notNull(),
  role: text().notNull(),
  tokenHash: text().notNull(),
  invitedBy: text(),
  expiresAt: ts().notNull(),
  createdAt: created(),
}, (t) => [uniqueIndex("invites_token_idx").on(t.tokenHash), index("invites_ws_idx").on(t.workspaceId)]);

// ---------- agents & knowledge ----------
export const agents = pgTable("agents", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text().notNull(),
  instructions: text().notNull(),
  provider: text().notNull().default("auto"),
  model: text().notNull().default(""),
  effort: text().notNull().default("low"),
  strictKnowledge: boolean().notNull().default(true),
  status: text().notNull().default("live"),
  appearance: jsonb().$type<Appearance>().notNull(),
  security: jsonb().$type<Security>().notNull(),
  procedures: jsonb().$type<Procedure[]>().notNull().default([]),
  actions: sealedJson().$type<AgentAction[]>().notNull().default([]),
  channels: sealedJson().$type<AgentChannels>().notNull().default({}),
  tests: jsonb().$type<AgentTest[]>().notNull().default([]),
  knowledgeVersion: integer().notNull().default(0),
  createdAt: created(),
  updatedAt: created(),
}, (t) => [index("agents_ws_idx").on(t.workspaceId)]);

export const agentVersions = pgTable("agent_versions", {
  id: text().primaryKey(),
  agentId: text().notNull().references(() => agents.id, { onDelete: "cascade" }),
  at: created(),
  by: text(),
  note: text().notNull(),
  snapshot: sealedJson().$type<AgentSnapshot>().notNull(),
  sourceIds: jsonb().$type<string[]>().notNull().default([]),
}, (t) => [index("agent_versions_agent_idx").on(t.agentId, t.at)]);

export const sources = pgTable("sources", {
  id: text().primaryKey(),
  agentId: text().notNull().references(() => agents.id, { onDelete: "cascade" }),
  workspaceId: text().notNull(),
  type: text().notNull(), // qa | text | file | url | crawl
  title: text().notNull(),
  question: text(),
  answer: text(),
  content: text(),
  pages: jsonb().$type<CrawlPage[]>(),
  url: text(),
  chars: integer().notNull().default(0),
  enabled: boolean().notNull().default(true),
  notion: boolean().notNull().default(false),
  include: text(),
  exclude: text(),
  maxPages: integer(),
  refresh: text(),
  refreshedAt: ts(),
  refreshError: text(),
  createdAt: created(),
  updatedAt: ts(),
}, (t) => [index("sources_agent_idx").on(t.agentId)]);

// ---------- conversations ----------
export const conversations = pgTable("conversations", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: text().notNull().references(() => agents.id, { onDelete: "cascade" }),
  channel: text().notNull(),
  status: text().notNull().default("bot"),
  assigneeId: text(),
  teamId: text(),
  priority: text().notNull().default("normal"),
  tags: jsonb().$type<string[]>().notNull().default([]),
  contact: jsonb().$type<Contact>().notNull().default({}),
  externalId: text(),
  token: text().notNull(),
  handoff: jsonb().$type<Handoff | null>(),
  csat: jsonb().$type<Csat | null>(),
  notes: jsonb().$type<Note[]>().notNull().default([]),
  pending: jsonb().$type<PendingMap>().notNull().default({}),
  meta: jsonb().$type<ConvMeta>().notNull().default({}),
  insights: jsonb().$type<Insights | null>(),
  unread: integer().notNull().default(0),
  title: text().notNull().default(""),
  preview: text().notNull().default(""),
  messageCount: integer().notNull().default(0),
  hasUserMessage: boolean().notNull().default(false),
  firstResponseAt: ts(),
  resolvedAt: ts(),
  createdAt: created(),
  updatedAt: created(),
}, (t) => [
  index("conversations_ws_updated_idx").on(t.workspaceId, t.updatedAt),
  index("conversations_agent_idx").on(t.agentId),
  index("conversations_external_idx").on(t.agentId, t.channel, t.externalId),
  index("conversations_ws_created_idx").on(t.workspaceId, t.createdAt),
]);

export const messages = pgTable("messages", {
  seq: bigserial({ mode: "number" }).primaryKey(),
  id: text().notNull(),
  conversationId: text().notNull().references(() => conversations.id, { onDelete: "cascade" }),
  workspaceId: text().notNull(),
  role: text().notNull(), // user | assistant | human | system
  content: text().notNull().default(""),
  at: created(),
  ui: jsonb().$type<UiBlock[]>(),
  sources: jsonb().$type<MessageSource[]>(),
  trace: jsonb().$type<MessageTrace>(),
  author: jsonb().$type<Author>(),
  by: text(),
  rating: text(),
}, (t) => [uniqueIndex("messages_id_idx").on(t.id), index("messages_conv_idx").on(t.conversationId, t.seq)]);

export const leads = pgTable("leads", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: text(),
  conversationId: text(),
  channel: text(),
  source: text(),
  name: text(),
  email: text(),
  phone: text(),
  company: text(),
  notes: text(),
  data: jsonb().$type<Record<string, string>>().notNull().default({}),
  createdAt: created(),
}, (t) => [index("leads_ws_idx").on(t.workspaceId, t.createdAt)]);

/** Commitments made to customers ("we'll refund you by Friday"), tracked until they are kept. */
export const promises = pgTable("promises", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: text().notNull(),
  conversationId: text().notNull().references(() => conversations.id, { onDelete: "cascade" }),
  messageId: text().notNull(),
  what: text().notNull(),
  quote: text().notNull(),
  madeBy: text().notNull(), // ai | human
  authorName: text(),
  ownerId: text(),
  dueAt: ts().notNull(),
  status: text().notNull().default("open"), // open | kept | broken | dismissed
  remindedAt: ts(),
  customerUpdatedAt: ts(),
  resolvedAt: ts(),
  resolution: text(),
  createdAt: created(),
}, (t) => [index("promises_ws_idx").on(t.workspaceId, t.status, t.dueAt), index("promises_due_idx").on(t.status, t.dueAt), index("promises_conv_idx").on(t.conversationId), uniqueIndex("promises_message_idx").on(t.messageId, t.what)]);

// ---------- integrations ----------
/** Accounts connected through OAuth: Google (Calendar and Meet), Meta, Slack. */
export const connections = pgTable("connections", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  provider: text().notNull(), // google | meta
  account: text().notNull(),
  tokens: sealedJson().$type<{ accessToken?: string; refreshToken?: string; expiresAt?: number }>().notNull(),
  assets: sealedJson().$type<Asset[]>().notNull().default([]),
  scopes: text().notNull().default(""),
  status: text().notNull().default("ok"), // ok | reconnect
  error: text(),
  createdBy: text(),
  createdAt: created(),
  updatedAt: created(),
}, (t) => [uniqueIndex("connections_account_idx").on(t.workspaceId, t.provider, t.account)]);

export const bookings = pgTable("bookings", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: text().notNull(),
  conversationId: text(),
  connectionId: text().notNull(),
  calendarId: text().notNull(),
  eventId: text().notNull(),
  title: text().notNull(),
  startAt: ts().notNull(),
  endAt: ts().notNull(),
  name: text(),
  email: text().notNull(),
  meetUrl: text(),
  eventUrl: text(),
  status: text().notNull().default("booked"), // booked | cancelled
  createdAt: created(),
}, (t) => [index("bookings_ws_idx").on(t.workspaceId, t.startAt), index("bookings_conv_idx").on(t.conversationId)]);

/** Single-use links sent by email (password resets). */
export const authTokens = pgTable("auth_tokens", {
  id: text().primaryKey(),
  userId: text().notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text().notNull(),
  tokenHash: text().notNull(),
  expiresAt: ts().notNull(),
  createdAt: created(),
}, (t) => [uniqueIndex("auth_tokens_hash_idx").on(t.tokenHash), index("auth_tokens_user_idx").on(t.userId)]);

// ---------- developer platform ----------
export const apiKeys = pgTable("api_keys", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  name: text().notNull(),
  prefix: text().notNull(),
  hash: text().notNull(),
  createdBy: text(),
  createdAt: created(),
  lastUsedAt: ts(),
}, (t) => [uniqueIndex("api_keys_hash_idx").on(t.hash), index("api_keys_ws_idx").on(t.workspaceId)]);

export const webhooks = pgTable("webhooks", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  url: text().notNull(),
  events: jsonb().$type<string[]>().notNull().default([]),
  secret: text().notNull(),
  enabled: boolean().notNull().default(true),
  createdAt: created(),
}, (t) => [index("webhooks_ws_idx").on(t.workspaceId)]);

export const webhookDeliveries = pgTable("webhook_deliveries", {
  id: text().primaryKey(),
  webhookId: text().notNull(),
  workspaceId: text().notNull(),
  event: text().notNull(),
  status: integer().notNull().default(0),
  error: text(),
  attempt: integer().notNull().default(1),
  at: created(),
}, (t) => [index("deliveries_ws_idx").on(t.workspaceId, t.at)]);

export const auditLogs = pgTable("audit_logs", {
  id: text().primaryKey(),
  workspaceId: text(),
  userId: text(),
  apiKeyId: text(),
  action: text().notNull(),
  target: text(),
  meta: jsonb().$type<Record<string, unknown> | null>(),
  ip: text(),
  at: created(),
}, (t) => [index("audit_ws_idx").on(t.workspaceId, t.at)]);

// ---------- quality ----------
export const testRuns = pgTable("test_runs", {
  id: text().primaryKey(),
  agentId: text().notNull().references(() => agents.id, { onDelete: "cascade" }),
  workspaceId: text().notNull(),
  label: text().notNull(),
  at: created(),
  passed: integer().notNull(),
  total: integer().notNull(),
  results: jsonb().$type<TestResult[]>().notNull(),
}, (t) => [index("test_runs_agent_idx").on(t.agentId, t.at)]);

export const suggestions = pgTable("suggestions", {
  id: text().primaryKey(),
  workspaceId: text().notNull().references(() => workspaces.id, { onDelete: "cascade" }),
  agentId: text().notNull().references(() => agents.id, { onDelete: "cascade" }),
  kind: text().notNull(),
  title: text().notNull(),
  rationale: text().notNull().default(""),
  payload: jsonb().$type<SuggestionPayload>().notNull(),
  source: text().notNull().default("backstage"),
  status: text().notNull().default("pending"),
  test: jsonb().$type<SuggestionTest | null>(),
  appliedAt: ts(),
  appliedBy: text(),
  rejectedAt: ts(),
  createdAt: created(),
}, (t) => [index("suggestions_ws_idx").on(t.workspaceId, t.createdAt)]);

export const usage = pgTable("usage", {
  workspaceId: text().notNull(),
  agentId: text().notNull(),
  day: text().notNull(),
  credits: integer().notNull().default(0),
}, (t) => [primaryKey({ columns: [t.workspaceId, t.agentId, t.day] })]);

// ---------- infrastructure ----------
/** Realtime fan-out: SSE endpoints poll this table (works across serverless instances). */
export const events = pgTable("events", {
  id: bigserial({ mode: "number" }).primaryKey(),
  topic: text().notNull(), // "ws:<id>" | "conv:<id>"
  type: text().notNull(),
  data: jsonb().notNull(),
  at: created(),
}, (t) => [index("events_topic_idx").on(t.topic, t.id)]);

export const jobs = pgTable("jobs", {
  id: text().primaryKey(),
  workspaceId: text().notNull(),
  status: text().notNull(),
  data: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: created(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetAt: bigint({ mode: "number" }).notNull(),
});

export const dedupe = pgTable("dedupe", {
  key: text().primaryKey(),
  at: created(),
});
