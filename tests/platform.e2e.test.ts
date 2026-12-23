// Promises, connected accounts, access control and account recovery, end to end.
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { B, H, api, firstAgentId, mockLog, newConversation, wait, waitFor } from "./support/client";

let AG = "";
const made: string[] = [];
const newAgent = async (name: string) => { const a = (await api("POST", "/api/agents", { name })).data; made.push(a.id); return a; };
beforeAll(async () => { AG = await firstAgentId(); await api("POST", "/api/workspace/billing/plan", { plan: "pro" }); });
afterAll(async () => { for (const id of made) await api("DELETE", `/api/agents/${id}`); await api("POST", "/api/workspace/billing/plan", { plan: "free" }); });
const until = async <T>(fn: () => Promise<T | undefined | false>, ms = 10_000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await wait(200); } return undefined; };
const promisesOf = async (id: string) => (await api("GET", `/api/promises?conversation=${id}`)).data.promises as any[];
const as = (cookie: string, method: string, path: string, body?: unknown) => fetch(B + path, { method, headers: { ...H, cookie }, body: body ? JSON.stringify(body) : undefined });

describe("promises", () => {
  it("records a teammate's promise and marks it kept when they follow through", async () => {
    const id = await newConversation(AG, "My order arrived broken");
    await api("POST", `/api/conversations/${id}/reply`, { content: "So sorry! I'll refund the order within 2 hours." });
    const [p] = (await until(async () => { const l = await promisesOf(id); return l.length ? l : undefined; }))!;
    expect(p).toMatchObject({ status: "open", madeBy: "human", what: "Refund the order" });
    expect(new Date(p.dueAt).getTime() - Date.now()).toBeGreaterThan(110 * 60_000);
    await api("POST", `/api/conversations/${id}/reply`, { content: "Good news, the refund has been issued." });
    expect(await until(async () => (await promisesOf(id))[0].status === "kept")).toBe(true);
  });

  it("acts when a deadline passes: reopens, raises priority and tells the customer", async () => {
    await api("PUT", "/api/workspace", { promiseSettings: { updateCustomer: true } });
    const id = await newConversation(AG, "Where is my parcel?");
    await api("POST", `/api/conversations/${id}/reply`, { content: "We'll email you the tracking number by tomorrow." });
    const [p] = (await until(async () => { const l = await promisesOf(id); return l.length ? l : undefined; }))!;
    await api("PUT", `/api/conversations/${id}`, { status: "resolved" });
    expect((await api("PUT", `/api/promises/${p.id}`, { dueAt: "2020-01-01T00:00:00Z" })).status).toBe(400);
    await api("PUT", `/api/promises/${p.id}`, { dueAt: new Date(Date.now() + 800).toISOString() });
    await wait(1200);
    const r = await fetch(`${B}/api/cron/promises`, { headers: { authorization: "Bearer test-cron" } });
    expect((await r.json()).result.broken).toBe(1);
    const c = (await api("GET", `/api/conversations/${id}`)).data;
    expect(c).toMatchObject({ status: "open", priority: "high" });
    expect(c.messages.at(-1).content).toMatch(/honest update.*tracking number/);
    expect((await promisesOf(id))[0]).toMatchObject({ status: "broken" });
    expect((await promisesOf(id))).toHaveLength(1); // the update itself isn't a new promise
    const { stats } = (await api("GET", "/api/promises")).data;
    expect(stats).toMatchObject({ overdue: 1 });
  });
});

async function connect(provider: string, body: object = {}) {
  const start = await fetch(`${B}/api/connections/${provider}/start`, { method: "POST", headers: H, body: JSON.stringify(body) });
  const { url } = await start.json();
  const state = new URL(url).searchParams.get("state")!;
  const nonce = start.headers.get("set-cookie")!.split(";")[0];
  const cb = (cookie: string) => fetch(`${B}/auth/connect/${provider}/callback?code=abc&state=${encodeURIComponent(state)}`, { redirect: "manual", headers: { cookie } });
  return { url, cb, ok: () => cb(`${H.cookie}; ${nonce}`) };
}

describe("connected accounts", () => {
  it("connects Google Calendar and lists calendars, without exposing tokens", async () => {
    const c = await connect("google");
    expect(c.url).toMatch(/access_type=offline/);
    expect((await c.cb(H.cookie)).headers.get("location")).toMatch(/error=/); // another browser can't finish it
    expect((await c.ok()).headers.get("location")).toMatch(/connected=google/);
    const hub = (await api("GET", "/api/integrations")).data;
    const g = hub.connections.find((x: any) => x.provider === "google");
    expect(g.account).toBe("cal@example.com");
    expect(JSON.stringify(hub)).not.toMatch(/"(ga|gr|EAA-long|page-tok)"/);
    expect((await api("GET", `/api/connections/${g.id}/calendars`)).data[0].name).toBe("Work");
  });

  it("connects WhatsApp through Meta and answers on the shared webhook with tappable options", async () => {
    expect((await (await connect("meta")).ok()).headers.get("location")).toMatch(/connected=meta/);
    const m = (await api("GET", "/api/integrations")).data.connections.find((x: any) => x.provider === "meta");
    expect(m.assets.map((a: any) => a.kind).sort()).toEqual(["instagram", "messenger", "whatsapp"]);
    const agent = await newAgent("Shared webhook");
    expect((await api("POST", `/api/agents/${agent.id}/channels/whatsapp/connect`, { connectionId: m.id, assetId: "PN1" })).status).toBe(200);
    const send = (body: string, sig: string) => fetch(`${B}/channels/meta/webhook`, { method: "POST", headers: { "x-hub-signature-256": sig }, body });
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ changes: [{ value: { metadata: { phone_number_id: "PN1" }, contacts: [{ wa_id: "15550007", profile: { name: "Lee" } }], messages: [{ id: "wamid.shared", from: "15550007", type: "image", image: { caption: "is this covered?" } }] } }] }] });
    expect((await send(body, "sha256=bad")).status).toBe(401);
    expect((await send(body, "sha256=" + crypto.createHmac("sha256", "m-secret").update(body).digest("hex"))).status).toBe(200);
    expect(await waitFor(() => /POST \/graph\/PN1\/messages .*"to":"15550007"/.test(mockLog()), 15_000)).toBe(true);
    const conv = (await api("GET", `/api/conversations?channel=whatsapp`)).data.find((c: any) => c.contact.name === "Lee");
    expect((await api("GET", `/api/conversations/${conv.id}`)).data.messages.find((x: any) => x.role === "user").content).toBe("[Sent an image] is this covered?");
    // Nobody can claim someone else's account by typing its id.
    await api("PUT", `/api/agents/${AG}/channels/instagram`, { enabled: true, managed: true, igId: "IG1" });
    expect((await api("GET", `/api/agents/${AG}`)).data.channels.instagram.managed).toBeUndefined();
    // Removing the account switches its channels off.
    await api("DELETE", `/api/connections/${m.id}`);
    expect((await api("GET", `/api/agents/${agent.id}`)).data.channels.whatsapp.enabled).toBe(false);
  });

  it("adds an agent to Slack and tests the connection", async () => {
    const agent = await newAgent("Slack agent");
    expect((await (await connect("slack", { agentId: agent.id })).ok()).headers.get("location")).toMatch(/connected=slack/);
    expect((await api("POST", `/api/agents/${agent.id}/channels/slack/test`)).data).toMatchObject({ ok: true, message: "Connected to Acme HQ as @beyond." });
    const body = JSON.stringify({ type: "event_callback", team_id: "T1", event_id: "EvShared", event: { type: "app_mention", channel: "C9", user: "U9", text: "<@B1> hello", ts: "1.2" } });
    const ts = String(Math.floor(Date.now() / 1000));
    await fetch(`${B}/channels/slack/events`, { method: "POST", headers: { "x-slack-request-timestamp": ts, "x-slack-signature": "v0=" + crypto.createHmac("sha256", "s-signing").update(`v0:${ts}:${body}`).digest("hex") }, body });
    expect(await waitFor(() => /chat\.postMessage .*"channel":"C9"/.test(mockLog()), 15_000)).toBe(true);
  });
});

describe("access control", () => {
  it("stops an admin from granting more than they have, and masks secrets in versions", async () => {
    const { id } = await newAgent("Versions");
    await api("PUT", `/api/agents/${id}`, { actions: [{ id: "a1", type: "stripe", enabled: true, config: { secretKey: "sk_test_topsecret" } }] });
    await api("PUT", `/api/agents/${id}`, { instructions: "Version two" });
    const { versions } = (await api("GET", `/api/agents/${id}`)).data;
    expect(versions.length).toBeGreaterThan(1);
    for (const v of versions) expect(JSON.stringify((await api("GET", `/api/agents/${id}/versions/${v.id}`)).data)).not.toContain("topsecret");

    const { data: inv } = await api("POST", "/api/workspace/invites", { email: "admin@example.com", role: "admin" });
    expect(inv.emailed).toBe(true);
    const joined = await fetch(`${B}/api/invites/${inv.link.split("/").pop()}/accept`, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "beyond" }, body: JSON.stringify({ name: "Ada", password: "supersecret2" }) });
    const admin = joined.headers.get("set-cookie")!.split(";")[0];
    expect((await as(admin, "PUT", "/api/workspace", { customRoles: [{ name: "Sneaky", permissions: ["billing.manage"] }] })).status).toBe(403);
    expect((await as(admin, "POST", "/api/workspace/invites", { email: "x@example.com", role: "owner" })).status).toBe(403);
    expect((await as(admin, "PUT", "/api/workspace", { customRoles: [{ name: "Fine", permissions: ["inbox.view"] }] })).status).toBe(200);
  });

  it("resets a forgotten password once, and signs out old sessions", async () => {
    const post = (path: string, body: object) => fetch(B + path, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "beyond" }, body: JSON.stringify(body) });
    expect((await post("/api/auth/forgot", { email: "nobody@example.com" })).status).toBe(200);
    const old = (await post("/api/auth/login", { email: "admin@example.com", password: "supersecret2" })).headers.get("set-cookie")!.split(";")[0];
    await post("/api/auth/forgot", { email: "admin@example.com" });
    expect(await waitFor(() => /MAIL .*\/reset\/[a-f0-9]{64}/.test(mockLog()), 10_000)).toBe(true);
    const token = mockLog().match(/\/reset\/([a-f0-9]{64})/)![1];
    expect((await post("/api/auth/reset", { token, password: "brandnewpass3" })).status).toBe(200);
    expect((await post("/api/auth/reset", { token, password: "brandnewpass4" })).status).toBe(400);
    expect((await as(old, "GET", "/api/agents")).status).toBe(401);
    expect((await post("/api/auth/login", { email: "admin@example.com", password: "brandnewpass3" })).status).toBe(200);
  });
});
