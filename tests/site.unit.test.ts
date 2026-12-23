// Whose agent the public website uses. Contact messages go there, so it must never be a customer's.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "beyond-site-"));
let R: typeof import("@/server/repo"), M: typeof import("@/server/models"), siteAgentId: typeof import("@/server/platform").siteAgentId;

beforeAll(async () => {
  Object.assign(process.env, { BEYOND_DATA_DIR: dir, DATABASE_URL: "", BEYOND_DEMO_AGENT: "" });
  await (await import("@/server/db")).getDb();
  [R, M, { siteAgentId }] = [await import("@/server/repo"), await import("@/server/models"), await import("@/server/platform")];
});
afterAll(async () => {
  await (globalThis as any).__beyondDb?.close?.();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function account(name: string, day: number) {
  const createdAt = `2026-01-0${day}T00:00:00.000Z`, ws = { ...M.newWorkspace(name), createdAt };
  await R.db().insert(R.T.users).values({ id: `usr_${name}`, email: `${name}@example.com`, name, createdAt });
  await R.db().insert(R.T.workspaces).values(ws);
  await R.db().insert(R.T.members).values({ id: `mem_${name}`, workspaceId: ws.id, userId: `usr_${name}`, role: "owner", createdAt });
  return { ws, agent: await R.insertAgent({ ...M.newAgent(ws.id, { name: "Beyond Guide" }), createdAt }) };
}

it("stays in the first account's workspace, or finds nothing", async () => {
  expect(await siteAgentId()).toBeNull();
  const owner = await account("owner", 1);
  const customer = await account("customer", 2);
  // The owner also helps out in the customer's workspace, without owning it.
  await R.db().insert(R.T.members).values({ id: "mem_guest", workspaceId: customer.ws.id, userId: "usr_owner", role: "agent", createdAt: "2026-01-01T00:00:00.000Z" });
  expect(await siteAgentId()).toBe(owner.agent.id);
  await R.patchAgent(owner.agent, { name: "Shop helper" });
  expect(await siteAgentId()).toBe(owner.agent.id);
  await R.db().delete(R.T.agents).where(eq(R.T.agents.id, owner.agent.id));
  expect(await siteAgentId()).toBeNull();
  await R.db().delete(R.T.workspaces).where(eq(R.T.workspaces.id, owner.ws.id));
  expect(await siteAgentId()).toBeNull();
});
