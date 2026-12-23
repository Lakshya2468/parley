// Things that must hold before the public can use it: embedding on other sites, the free plan's agent, bad input.
import { describe, expect, it } from "vitest";
import { B, api, firstAgentId, mockLog, waitFor } from "./support/client";

const signup = async (email: string) => {
  const post = (path: string, body: unknown, cookie = "") => fetch(B + path, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "beyond", cookie }, body: JSON.stringify(body) });
  const r = await post("/api/auth/signup", { name: "New", email, password: "supersecret1", workspaceName: "New Co" });
  expect(r.status).toBe(200); // at most 5 per 10 minutes
  return { status: r.status, cookie: r.headers.get("set-cookie")?.split(";")[0] || "", post };
};

describe("ready for the public", () => {
  it("lets embed.js read the agent from another website, and only that", async () => {
    const id = await firstAgentId();
    const get = (path: string) => fetch(B + path, { headers: { origin: "https://shop.example" } });
    expect((await get(`/api/public/${id}`)).headers.get("access-control-allow-origin")).toBe("*");
    expect((await get("/api/me")).headers.get("access-control-allow-origin")).toBeNull();
  });

  it("gives a free workspace its own agent besides the sample one", async () => {
    const { status, cookie, post } = await signup("free@example.com");
    expect(status).toBe(200);
    expect((await post("/api/agents", { name: "Mine" }, cookie)).status).toBe(200);
    expect((await post("/api/agents", { name: "Second" }, cookie)).status).toBe(402);
    expect((await post("/api/agents", { name: "Beyond Guide" }, cookie)).status).toBe(402);
  });

  it("doesn't let the sample become a second free agent, until its slot is free again", async () => {
    const { cookie, post } = await signup("sample@example.com");
    const call = (method: string, path: string, body?: unknown) => fetch(B + path, { method, headers: { "content-type": "application/json", "x-requested-with": "beyond", cookie }, body: body ? JSON.stringify(body) : undefined });
    const sample = (await (await call("GET", "/api/agents")).json())[0].id;
    const mine = (await (await post("/api/agents", { name: "Mine" }, cookie)).json()).id;
    expect((await call("PUT", `/api/agents/${sample}`, { name: "Second" })).status).toBe(402);
    expect((await call("POST", `/api/agents/${sample}/sources`, { type: "text", content: "My shop's returns policy" })).status).toBe(402);
    expect((await call("GET", `/api/agents/${sample}`)).status).toBe(200);
    const key = (await (await post("/api/workspace/keys", { name: "k" }, cookie)).json()).key;
    const withKey = (path: string, body: unknown) => fetch(B + path, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body) });
    const qa = { type: "qa", question: "Returns?", answer: "30 days" };
    expect((await withKey(`/api/v1/agents/${sample}/sources`, qa)).status).toBe(402);
    expect(await (await withKey("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_knowledge", arguments: { agentId: sample, ...qa } } })).text()).toMatch(/sample agent can't be changed/);
    expect((await withKey(`/api/v1/agents/${mine}/sources`, qa)).status).toBe(200);
    expect((await call("PUT", `/api/agents/${mine}`, { name: "Still mine" })).status).toBe(200);
    expect((await call("DELETE", `/api/agents/${mine}`)).status).toBe(200);
    expect((await call("PUT", `/api/agents/${sample}`, { name: "Now mine" })).status).toBe(200);
  });

  let several: Awaited<ReturnType<typeof signup>> | undefined;
  it.each([
    ["editing it", (id: string) => ["PUT", `/api/agents/${id}`, { instructions: "You work for my shop" }]],
    ["teaching it", (id: string) => ["POST", `/api/agents/${id}/sources`, { type: "text", content: "My shop's returns policy" }]],
    ["connecting a channel", (id: string) => ["PUT", `/api/agents/${id}/channels/website`, { enabled: true }]],
  ] as const)("counts the sample as the customer's own agent after %s", async (how, change) => {
    several ||= await signup("several@example.com");
    const { cookie } = several;
    const ws = (await (await several.post("/api/workspaces", { name: how }, cookie)).json()).id;
    const call = (method: string, path: string, body?: unknown) => fetch(B + path, { method, headers: { "content-type": "application/json", "x-requested-with": "beyond", "x-workspace-id": ws, cookie }, body: body ? JSON.stringify(body) : undefined });
    const sample = (await (await call("GET", "/api/agents")).json())[0].id;
    const [method, path, body] = change(sample);
    expect((await call(method as string, path as string, body)).status).toBe(200);
    expect((await call("POST", "/api/agents", { name: "Second" })).status).toBe(402);
    // An agent someone makes themselves isn't the sample, whatever it is called.
    expect((await call("DELETE", `/api/agents/${sample}`)).status).toBe(200);
    expect((await call("POST", "/api/agents", { name: "Beyond Guide", instructions: "Mine" })).status).toBe(200);
    expect((await call("POST", "/api/agents", { name: "Second" })).status).toBe(402);
  });

  it("never sends a contact message to a customer, even when the owner renames the sample agent", async () => {
    const customer = await signup("customer@example.com"); // has an agent called Beyond Guide
    const id = await firstAgentId();
    const { name } = (await api("GET", `/api/agents/${id}`)).data;
    const emails = async (r: Promise<any>) => { const d = await r; return (d.conversations || d).map((c: any) => c.contact?.email); };
    try {
      await api("PUT", `/api/agents/${id}`, { name: "Renamed" });
      expect((await fetch(`${B}/api/public/contact`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Bo", email: "bo@example.com", message: "Private question" }) })).status).toBe(200);
      expect(await emails(api("GET", "/api/conversations").then((r) => r.data))).toContain("bo@example.com");
      expect(await emails(fetch(`${B}/api/conversations`, { headers: { cookie: customer.cookie } }).then((r) => r.json()))).not.toContain("bo@example.com");
      expect((await (await fetch(`${B}/api/public-demo`)).json()).agentId).toBe(id);
    } finally { await api("PUT", `/api/agents/${id}`, { name }); }
  });

  it("delivers the contact form to the inbox and emails the answer back", async () => {
    await api("PUT", `/api/agents/${await firstAgentId()}/channels/email`, { enabled: false }); // other files share this agent
    const send = (body: unknown) => fetch(`${B}/api/public/contact`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await send({ name: "Ana", email: "not-an-email", message: "Hi" })).status).toBe(400);
    expect((await send({ name: "Ana", email: "ana@example.com", topic: "Sales and plans", message: "Do you offer yearly billing?" })).status).toBe(200);
    const list = (await api("GET", "/api/conversations")).data;
    const row = (list.conversations || list).find((c: any) => c.contact?.email === "ana@example.com");
    expect(row).toMatchObject({ channel: "email" });
    expect(["open", "pending"]).toContain(row.status); // waiting for a person, not the AI
    expect(await waitFor(() => /Contact form: Sales and plans/.test(mockLog()), 10_000)).toBe(true); // the owner is told
    const m = (await api("POST", `/api/conversations/${row.id}/reply`, { content: "Yes, write back to set it up." })).data;
    expect(m.trace?.delivery).toBeUndefined();
    expect(await waitFor(() => mockLog().includes("Yes, write back to set it up.") && mockLog().includes("ana@example.com"), 10_000)).toBe(true);
  });

  it("answers bad input with a 4xx, not a server error", async () => {
    const id = await firstAgentId();
    for (const body of ["null", "5", '"x"', "{bad"]) {
      expect((await fetch(`${B}/api/public/${id}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body })).status).toBe(400);
    }
    const t = await (await fetch(`${B}/api/public/${id}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "Hi" }) })).text();
    const { conversationId, token } = JSON.parse(t.match(/event: meta\ndata: (.+)/)![1]);
    const read = (tok: string) => fetch(`${B}/api/public/${id}/conversations/${conversationId}?token=${encodeURIComponent(tok)}`);
    expect((await read(token)).status).toBe(200);
    expect((await read("é".repeat(token.length))).status).toBe(404);
  });

  it("quotes the real plan prices from the sample agent", async () => {
    const id = await firstAgentId();
    const s = (await api("GET", `/api/agents/${id}`)).data.sources.find((x: any) => /cost/.test(x.title));
    expect(s.preview).toMatch(/Free plan costs \$0.*100 message credits.*Hobby is \$40/);
  });
});
