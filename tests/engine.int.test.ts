// The conversation engine in-process, on its own throwaway database: confirming actions by text message,
// and booking, moving and cancelling meetings in Google Calendar (mocked).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, inject, it } from "vitest";
import type { Agent, Conversation } from "@/server/repo";
import type { UiBlock } from "@/server/types";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beyond-int-"));
const mock = inject("mockBase");
Object.assign(process.env, { BEYOND_DATA_DIR: dir, DATABASE_URL: "", GEMINI_API_KEY: "", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", SMTP_URL: "", BEYOND_ALLOW_PRIVATE_URLS: "1", BEYOND_ENCRYPTION_KEY: "k", GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", GOOGLE_API_BASE: `${mock}/google`, GOOGLE_OAUTH_BASE: `${mock}/gauth` });
const log = () => fs.readFileSync(inject("mockLog"), "utf8");

let D: typeof import("@/server/db"), R: typeof import("@/server/repo"), E: typeof import("@/server/engine"), M: typeof import("@/server/models"), X: typeof import("@/server/actions");
let agent: Agent;
beforeAll(async () => {
  D = await import("@/server/db"); await D.getDb();
  [R, E, M, X] = await Promise.all([import("@/server/repo"), import("@/server/engine"), import("@/server/models"), import("@/server/actions")]);
  const ws = M.newWorkspace("Acme");
  await R.db().insert(R.T.workspaces).values(ws);
  const { saveConnection } = await import("@/server/integrations/google");
  const conn = await saveConnection({ workspaceId: ws.id, provider: "google", account: "cal@example.com", tokens: { accessToken: "secret-at", refreshToken: "secret-rt", expiresAt: Date.now() + 3600_000 } });
  const row = M.newAgent(ws.id, { name: "Tess" });
  row.actions = [
    { id: "a", type: "custom_http", enabled: true, config: { name: "Cancel order", method: "POST", url: `${mock}/orders/{{id}}/cancel`, requireConfirmation: true, parameters: [{ name: "id", type: "string", required: true }] } },
    { id: "b", type: "google_calendar", enabled: true, config: { connectionId: conn.id, durationMinutes: 30, windowDays: 14 } },
  ];
  agent = await R.insertAgent(row);
});
afterAll(async () => { await new Promise((r) => setTimeout(r, 300)); await (globalThis as any).__beyondDb?.close?.(); fs.rmSync(dir, { recursive: true, force: true }); });

const ctx = (conv: Conversation, ui: UiBlock[] = []) => ({ agent, conv, workspace: null, test: false, ui: (b: UiBlock) => ui.push(b) });
const tool = (name: string) => X.buildTools(agent, "whatsapp").find((t) => t.name === name)!;

it("stores credentials encrypted", async () => {
  const [raw] = (await R.db().execute("select tokens::text as t from connections") as any).rows;
  expect(raw.t).toContain("enc:v1:");
  expect(raw.t).not.toContain("secret-rt");
});

it("runs a confirm-gated action once when the customer replies YES", async () => {
  const conv = await E.startConversation(agent, "sms", { externalId: "+1555" });
  await R.patchConv(conv, { pending: { p1: { tool: "act_cancel_order", args: { id: "77" }, at: new Date().toISOString() } } });
  const twin = (await R.getConv(conv.id))!; // the same press arriving twice
  await Promise.all([E.reply({ agent, conv, text: "Yes please" }), X.runConfirmed({ agent, conv: twin, pendingId: "p1", ctx: ctx(twin) })]);
  expect(log().split("\n").filter((l) => l.includes("POST /orders/77/cancel"))).toHaveLength(1);
  await R.patchConv(conv, { pending: { p2: { tool: "act_cancel_order", args: { id: "78" }, at: new Date().toISOString() } } });
  await E.reply({ agent, conv, text: "no" });
  expect(log()).not.toContain("/orders/78/");
  expect((await R.getConv(conv.id))!.pending).toEqual({});
});

it("books a free time with a Meet link, refuses taken or invented ones, then moves and cancels it", async () => {
  const conv = await E.startConversation(agent, "whatsapp", { externalId: "1555" });
  const ui: UiBlock[] = [];
  const found: any = await tool("calendar_find_times").run({}, ctx(conv, ui));
  expect(found.times.length).toBeGreaterThan(2);
  expect(ui[0].buttons).toHaveLength(found.times.length);
  const book = (start: string) => tool("calendar_book").run({ start, email: "Lee@Example.com", name: "Lee" }, ctx(conv, ui)) as any;
  expect((await book("2020-01-01T09:00:00Z")).error).toMatch(/isn't available/);
  expect(await book(found.times[0].start)).toMatchObject({ booked: true, meetLink: "https://meet.google.com/abc-defg-hij", invitationSentTo: "lee@example.com" });
  expect(log()).toMatch(/events\?conferenceDataVersion=1&sendUpdates=all/);
  expect((await R.getConv(conv.id))!.contact).toMatchObject({ name: "Lee", email: "lee@example.com" });
  expect(await tool("calendar_change").run({ action: "move", start: found.times[2].start }, ctx(conv))).toMatchObject({ moved: true });
  const other = await E.startConversation(agent, "whatsapp", { externalId: "1666", contact: { email: "lee@example.com" } });
  expect(await tool("calendar_change").run({ action: "cancel" }, ctx(other))).toHaveProperty("error"); // claiming an email isn't enough
  expect(await tool("calendar_change").run({ action: "cancel" }, ctx(conv))).toMatchObject({ cancelled: true });
});

it("answers a follow-up about something else from the right source", async () => {
  const { addSource } = await import("@/server/knowledge");
  for (const [question, answer] of [["What size Dutch oven do I need?", "The 4 quart suits 2 to 4 people. The 6 quart suits a whole chicken."], ["What is your return policy?", "You have 60 days to return anything unused."], ["Do you ship abroad?", "Yes, to 40 countries."]]) await addSource(agent, { type: "qa", title: question, question, answer } as any);
  agent = (await R.getAgent(agent.id))!;
  const conv = await E.startConversation(agent, "web", {});
  await E.reply({ agent, conv, text: "What size Dutch oven do I need?" });
  await E.reply({ agent, conv, text: "Can I return it if it's too big?" });
  const last = async () => (await R.getConv(conv.id))!.messages.filter((m) => m.role === "assistant").at(-1)!.content;
  expect(await last()).toContain("60 days");
  await E.reply({ agent, conv, text: "ok, and abroad?" });
  expect(await last()).toContain("40 countries");
});
