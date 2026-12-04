// In-process tests for Calendly open slots and Stripe-charged auto-recharge, against the mock platform
// APIs. Uses its own embedded database in a temporary folder.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "parley-unit-"));
const mock = inject("mockBase");
Object.assign(process.env, {
  PARLEY_DATA_DIR: dir, PARLEY_ALLOW_PRIVATE_URLS: "1", PARLEY_METERED: "1", DATABASE_URL: "",
  CALENDLY_API_BASE: `${mock}/calendly`, STRIPE_API_BASE: `${mock}/stripe`, STRIPE_SECRET_KEY: "sk_test_mock",
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
let M: typeof import("@/server/models");
let R: typeof import("@/server/repo");
let A: typeof import("@/server/actions");
let P: typeof import("@/server/platform");
let ws: any;
let agent: any;

beforeAll(async () => {
  const D = await import("@/server/db");
  await D.getDb();
  [M, R, A, P] = await Promise.all([import("@/server/models"), import("@/server/repo"), import("@/server/actions"), import("@/server/platform")]);
  ws = M.newWorkspace("Acme");
  await R.db().insert(R.T.workspaces).values(ws);
  agent = await R.insertAgent(M.newAgent(ws.id, { name: "Sales" }));
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const ctx = (ui: any[]) => ({ agent, conv: {} as any, workspace: ws, test: false, ui: (b: any) => ui.push(b) });

describe("Calendly", () => {
  it("shows open slots as buttons in the visitor's time zone", async () => {
    agent.actions = [...agent.actions, { id: "act_cal", type: "book_meeting", enabled: true, config: { url: "https://calendly.com/acme/30min", calendlyToken: "cal_tok", label: "Book a demo" } }];
    const tool = A.buildTools(agent, "web").find((t) => t.name === "book_meeting")!;
    const ui: any[] = [];
    const res: any = await tool.run({ timezone: "Asia/Kolkata", topic: "Demo" }, ctx(ui));
    const block = ui[0] || {};
    expect(block.type).toBe("buttons");
    expect(block.buttons).toHaveLength(6);
    expect(block.buttons.slice(0, 5).every((b: any) => /calendly\.com\/acme\/30min\/\d{4}-/.test(b.url))).toBe(true);
    expect(block.buttons[5].label).toBe("More times");
    expect(block.text).toMatch(/Kolkata/);
    expect(res.shown).toHaveLength(5);
  });

  it("falls back to a booking link card without a token", async () => {
    const noToken = { ...agent, actions: [{ id: "act_b", type: "book_meeting", enabled: true, config: { url: "https://cal.com/acme/demo" } }] };
    const ui: any[] = [];
    await A.buildTools(noToken, "web").find((t) => t.name === "book_meeting")!.run({}, { ...ctx(ui), agent: noToken });
    expect(ui[0]?.type).toBe("card");
    expect(ui[0].buttons[0].url).toBe("https://cal.com/acme/demo");
  });
});

describe("Stripe auto-recharge", () => {
  it("charges the saved card off-session, adds credits and respects the monthly cap", async () => {
    ws.stripeCustomer = "cus_test";
    ws.billing = { autoRecharge: { enabled: true, threshold: 50, credits: 1000, maxPerMonth: 2 } };
    await R.db().update(R.T.workspaces).set({ stripeCustomer: ws.stripeCustomer, billing: ws.billing }).where((await import("drizzle-orm")).eq(R.T.workspaces.id, ws.id));

    await P.consumeCredit(ws, agent.id, 60); // 40 left, below the threshold of 50
    await wait(600);
    let st = await P.creditStatus(ws);
    const first: any = st.recharges[0] || {};
    expect(first.ok).toBe(true);
    expect(first.stripeId).toMatch(/^pi_test_/);
    expect(first.amountCents).toBe(1000);
    expect(st.extra).toBe(1000);
    expect(st.remaining).toBe(1040);

    await P.consumeCredit(ws, agent.id, 1000); await wait(600); // second recharge
    await P.consumeCredit(ws, agent.id, 1000); await wait(600); // would be a third: capped
    st = await P.creditStatus(ws);
    expect(st.recharges.filter((r: any) => r.reason === "auto" && r.ok)).toHaveLength(2);
    expect(fs.readFileSync(inject("mockLog"), "utf8")).toMatch(/payment_intents .*off_session=true.*confirm=true/);
  });
});
