// A rejected Gemini request must not switch the AI off for everyone.
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beyond-ai-"));
let AI: typeof import("@/server/ai");
let server: http.Server;
let reply: (model: string) => [number, string];
const models: string[] = [];

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const { model } = JSON.parse(raw);
    models.push(model);
    const [status, message] = reply(model);
    if (status !== 200) { res.writeHead(status, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { code: status, message } })); }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const ev = (d: unknown) => res.write(`data: ${JSON.stringify(d)}\n\n`);
    ev({ event_type: "step.start", index: 0, step: { type: "model_output" } });
    ev({ event_type: "step.delta", index: 0, delta: { type: "text", text: message } });
    res.end();
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  Object.assign(process.env, { BEYOND_DATA_DIR: dir, DATABASE_URL: "", GEMINI_API_KEY: "test", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", GEMINI_MODEL: "main", GEMINI_FALLBACK_MODELS: "backup", GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
  AI = await import("@/server/ai");
});
afterEach(() => vi.useRealTimers());
afterAll(async () => {
  server.close();
  await new Promise((r) => setTimeout(r, 300));
  await (globalThis as any).__beyondDb?.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

const ask = (model?: string) => AI.run({ agent: { provider: "auto", model }, system: "s", messages: [{ role: "user", content: "hi" }] });

it("uses the backup when one model is off limits, and stays on", async () => {
  reply = (m) => (m === "private-model" ? [403, "Permission denied for this model"] : [200, "Hello"]);
  expect(await ask("private-model")).toMatchObject({ text: "Hello", model: "backup" });
  expect(models).toEqual(["private-model", "backup"]);
  expect(AI.providers().gemini.available).toBe(true);
});

it("answers from the knowledge base when Google refuses every model, and recovers by itself", async () => {
  await (await import("@/server/db")).getDb();
  const [R, M, E, K] = await Promise.all([import("@/server/repo"), import("@/server/models"), import("@/server/engine"), import("@/server/knowledge")]);
  const ws = M.newWorkspace("Acme");
  await R.db().insert(R.T.workspaces).values(ws);
  const agent = await R.insertAgent(M.newAgent(ws.id, { name: "Shop" }));
  await K.addSource(agent, { type: "text", title: "Returns policy", content: "Unused pans can be returned within 30 days of delivery for a full refund." });
  const conv = await E.startConversation(agent, "web");

  reply = () => [403, "Permission denied for this project"];
  models.length = 0;
  await E.reply({ agent, conv, text: "Can pans be returned for a refund?" });
  expect(models).toEqual(["main", "backup"]);
  const last = conv.messages.at(-1)!;
  expect(last.content).toContain("returned within 30 days");
  expect(last.content).not.toMatch(/something went wrong|API key|Demo mode/);

  reply = () => [200, "Yes, within 30 days."];
  await E.reply({ agent, conv, text: "Are you sure about the refund?" });
  expect(conv.messages.at(-1)!.content).toBe("Yes, within 30 days.");
});

it("waits longer each time a model keeps failing", async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3600_000 });
  reply = (m) => (m === "slow" ? [503, "The model is overloaded"] : [200, "Hello"]);
  const triesSlow = async () => { models.length = 0; await ask("slow"); return models.includes("slow"); };
  expect(await triesSlow()).toBe(true);
  vi.setSystemTime(Date.now() + 61_000);
  expect(await triesSlow()).toBe(true); // failed twice in a row now
  vi.setSystemTime(Date.now() + 61_000);
  expect(await triesSlow()).toBe(false);
  vi.setSystemTime(Date.now() + 61_000);
  expect(await triesSlow()).toBe(true);
});

it("tries again a minute after the key is rejected", async () => {
  reply = () => [400, "API key not valid. Please pass a valid API key."];
  await expect(ask()).rejects.toMatchObject({ kind: "auth" });
  expect(AI.providers().gemini.available).toBe(false);
  await expect(ask()).rejects.toMatchObject({ kind: "unavailable" });

  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 61_000 });
  reply = () => [200, "Back"];
  expect(await ask()).toMatchObject({ text: "Back" });
});
