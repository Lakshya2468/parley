// In-process tests for Calendly open slots and Stripe-charged auto-recharge, against tests/mock-platforms.cjs (:4398).
// Run: node tests/extras.unit.mjs <empty tmp dir>
const dir = process.argv[2];
Object.assign(process.env, {
  PARLEY_DATA_DIR: dir, PARLEY_ALLOW_PRIVATE_URLS: "1", PARLEY_METERED: "1",
  CALENDLY_API_BASE: "http://127.0.0.1:4398/calendly", STRIPE_API_BASE: "http://127.0.0.1:4398/stripe", STRIPE_SECRET_KEY: "sk_test_mock",
});
const S = await import("../lib/store.js");
const { newAgent, newWorkspace } = await import("../lib/models.js");
const { buildTools } = await import("../lib/actions.js");
const { consumeCredit, creditStatus } = await import("../lib/platform.js");
const ok = (name, cond, extra = "") => console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  · " + extra : ""}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
S.load();

// ---------- Calendly ----------
const ws = S.insert("workspaces", newWorkspace("Acme"));
const agent = S.insert("agents", newAgent(ws.id, { name: "Sales" }));
agent.actions.push({ id: "act_cal", type: "book_meeting", enabled: true, config: { url: "https://calendly.com/acme/30min", calendlyToken: "cal_tok", label: "Book a demo" } });
const tool = buildTools(agent, "web").find((t) => t.name === "book_meeting");
const ui = [];
const res = await tool.run({ timezone: "Asia/Kolkata", topic: "Demo" }, { ui: (b) => ui.push(b), workspace: ws, conv: {} });
const block = ui[0] || {};
ok("Calendly slots shown as buttons", block.type === "buttons" && block.buttons.length === 6, block.buttons?.slice(0, 2).map((b) => b.label).join(" | "));
ok("Each slot links to its own booking time", block.buttons.slice(0, 5).every((b) => /calendly\.com\/acme\/30min\/\d{4}-/.test(b.url)) && block.buttons[5].label === "More times");
ok("Times shown in the visitor's time zone", /Asia\/Kolkata|Asia\/Kolkata/.test(block.text) || /Kolkata/.test(block.text), block.text);
ok("Tool tells the AI what was offered", Array.isArray(res.shown) && res.shown.length === 5);
const noToken = { ...agent, actions: [{ type: "book_meeting", enabled: true, config: { url: "https://cal.com/acme/demo" } }] };
const ui2 = [];
await buildTools(noToken, "web").find((t) => t.name === "book_meeting").run({}, { ui: (b) => ui2.push(b), workspace: ws, conv: {} });
ok("Without a token: falls back to the booking link card", ui2[0]?.type === "card" && ui2[0].buttons[0].url === "https://cal.com/acme/demo");

// ---------- Stripe auto-recharge ----------
ws.plan = "free"; // 100 credits
ws.stripeCustomer = "cus_test";
ws.credits.autoRecharge = { enabled: true, threshold: 50, credits: 1000, maxPerMonth: 2 };
consumeCredit(ws, agent.id, 60); // 40 left -> below 50
await wait(400);
let st = creditStatus(ws);
const first = st.recharges[0] || {};
ok("Auto-recharge charged the saved card", first.ok && first.stripeId?.startsWith("pi_test_") && first.amountCents === 1000, JSON.stringify({ credits: first.credits, amount: first.amountCents }));
ok("Credits added after payment", st.extra === 1000 && st.remaining === 1040);
consumeCredit(ws, agent.id, 1000); await wait(400); // second recharge
consumeCredit(ws, agent.id, 1000); await wait(400); // would be third -> capped
st = creditStatus(ws);
ok("Monthly cap respected (2 recharges max)", st.recharges.filter((r) => r.reason === "auto" && r.ok).length === 2, `remaining ${st.remaining}`);
const log = (await import("node:fs")).readFileSync("mock.log", "utf8");
ok("Stripe PaymentIntent was off-session + confirmed", /payment_intents .*off_session=true.*confirm=true/.test(log));
process.exit(0);
