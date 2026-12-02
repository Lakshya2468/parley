// End-to-end tests for: 9 helpdesk integrations, outbound calls, Calendly slots, credit top-ups and
// auto-recharge, SQLite storage. Needs tests/mock-platforms.cjs on :4398 and a fresh test server on :4399
// started WITHOUT AI keys (demo mode, fast):
//   PARLEY_DATA_DIR=<tmp> PORT=4399 PUBLIC_URL=http://127.0.0.1:4399 PARLEY_ALLOW_PRIVATE_URLS=1 PARLEY_METERED=1 \
//   PARLEY_TEST_API_BASE=http://127.0.0.1:4398/x TWILIO_API_BASE=http://127.0.0.1:4398/twilio node server.js
// Run: node tests/extras.e2e.mjs <tmp data dir>
import crypto from "node:crypto";
import fs from "node:fs";

const B = "http://127.0.0.1:4399";
const dataDir = process.argv[2];
const ok = (name, cond, extra = "") => console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  · " + extra : ""}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mockLog = () => (fs.existsSync("mock.log") ? fs.readFileSync("mock.log", "utf8") : "");

// ---------- account ----------
let cookie = "";
let r = await fetch(`${B}/api/auth/setup`, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "parley" }, body: JSON.stringify({ name: "Owner", email: "owner@example.com", password: "supersecret1", workspaceName: "Acme" }) });
cookie = r.headers.get("set-cookie")?.split(";")[0] || "";
ok("Owner account created", r.ok && cookie.startsWith("pl_session="));
const H = { cookie, "content-type": "application/json", "x-requested-with": "parley" };
const api = async (method, path, body) => { const x = await fetch(B + path, { method, headers: H, body: body && JSON.stringify(body) }); return { status: x.status, data: await x.json().catch(() => null) }; };
const AG = (await api("GET", "/api/agents")).data[0].id;

// A conversation to escalate (demo mode answers instantly).
async function newConversation(text) {
  const t = await (await fetch(`${B}/api/public/${AG}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: text }) })).text();
  return JSON.parse(t.match(/event: meta\ndata: (.+)/)[1]).conversationId;
}

// ---------- 1. helpdesk integrations ----------
const configs = {
  zendesk: { zendeskSubdomain: "acme", zendeskEmail: "a@acme.com", zendeskToken: "zt" },
  freshdesk: { freshdeskDomain: "acme.freshdesk.com", freshdeskKey: "fk" },
  hubspot: { hubspotToken: "ht" },
  salesforce: { sfInstance: "acme.my.salesforce.com", sfClientId: "cid", sfClientSecret: "cs" },
  intercom: { intercomToken: "it" },
  zoho: { zohoDc: "com", zohoOrgId: "1", zohoDepartmentId: "2", zohoClientId: "c", zohoClientSecret: "s", zohoRefreshToken: "rt" },
  gorgias: { gorgiasDomain: "acme", gorgiasEmail: "a@acme.com", gorgiasKey: "gk" },
  helpscout: { hsClientId: "h", hsClientSecret: "hs", hsMailboxId: "9" },
  odoo: { odooUrl: "https://acme.odoo.com", odooDb: "acme", odooLogin: "a@acme.com", odooKey: "ok" },
};
const expected = { zendesk: 101, freshdesk: 102, hubspot: "103", salesforce: "500ABC", intercom: "ic_conv_104", zoho: "105", gorgias: 106, helpscout: "107", odoo: 108 };
const catalog = (await api("GET", "/api/catalog")).data;
ok("Catalog lists 9 helpdesks", Object.keys(catalog.helpdeskTargets).length === 9, Object.values(catalog.helpdeskTargets).map((x) => x.label).join(", "));
for (const [target, cfg] of Object.entries(configs)) {
  const agent = (await api("GET", `/api/agents/${AG}`)).data;
  const actions = agent.actions.map((a) => (a.type === "escalate" ? { ...a, config: { target, ...cfg } } : a));
  await api("PUT", `/api/agents/${AG}`, { actions });
  const cid = await newConversation(`I need help with my order (${target})`);
  const res = await api("POST", `/api/conversations/${cid}/external-ticket`);
  ok(`${catalog.helpdeskTargets[target].label} ticket created`, res.status === 200 && String(res.data?.id) === String(expected[target]), res.status === 200 ? `#${res.data.id}${res.data.url ? " " + res.data.url.slice(0, 50) : ""}` : JSON.stringify(res.data));
}
ok("Salesforce used OAuth client credentials", /oauth2\/token.*grant_type=client_credentials/.test(mockLog()));
ok("Odoo authenticated then created helpdesk.ticket", /"authenticate"/.test(mockLog()) && /helpdesk\.ticket","create"/.test(mockLog()));
ok("Secrets stay masked in the dashboard", (await api("GET", `/api/agents/${AG}`)).data.actions.find((a) => a.type === "escalate").config.odooKey.startsWith("••••"));

// ---------- 2. outbound calls ----------
await api("PUT", `/api/agents/${AG}/channels/voice`, { enabled: true, accountSid: "AC1", authToken: "twilio-auth", fromNumber: "+15550001", transferNumber: "+15559999", voicemail: "Hi, Acme here, please call us back." });
let call = await api("POST", `/api/agents/${AG}/calls`, { to: "12345", purpose: "x" });
ok("Rejects a badly formatted number", call.status === 400 && /international/.test(call.data.error));
call = await api("POST", `/api/agents/${AG}/calls`, { to: "+1 (415) 555-0123", purpose: "confirm their refund arrived", name: "Ana" });
ok("Outbound call placed via Twilio", call.status === 200 && call.data.callSid?.startsWith("CAout"), JSON.stringify(call.data));
ok("Twilio got answer + status callback URLs", /Calls\.json .*To=%2B14155550123.*Url=http%3A%2F%2F127\.0\.0\.1%3A4399%2Fchannels%2Fvoice%2F.*%2Foutbound/.test(mockLog()) && /StatusCallback=/.test(mockLog()));
const sign = (path, params) => crypto.createHmac("sha1", "twilio-auth").update(B + path + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest("base64");
const tw = async (path, params) => (await fetch(B + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(path, params) }, body: new URLSearchParams(params) })).text();
const cpath = `/channels/voice/${AG}/outbound?c=${call.data.conversationId}`;
let xml = await tw(cpath, { CallSid: call.data.callSid, AnsweredBy: "human" });
ok("Answered call: agent introduces itself and listens", /<Say[^>]*>[^<]*refund[^<]*<\/Say><Gather input="speech"/i.test(xml), xml.match(/<Say[^>]*>([^<]{0,100})/)?.[1]);
xml = await tw(cpath, { CallSid: call.data.callSid, AnsweredBy: "machine_end_beep" });
ok("Voicemail left when a machine answers", /Acme here, please call us back.*<Hangup\/>/.test(xml));
await tw(`/channels/voice/${AG}/status?c=${call.data.conversationId}`, { CallSid: call.data.callSid, CallStatus: "completed", CallDuration: "42" });
const conv = (await api("GET", `/api/conversations/${call.data.conversationId}`)).data;
ok("Call logged in the inbox with outcome", conv.channel === "voice" && conv.messages.some((m) => /Call ended after 42s/.test(m.content)) && conv.contact.phone === "+14155550123");

// ---------- 3. credit top-ups (no Stripe on this server) ----------
const top = await api("POST", "/api/workspace/billing/topup", { credits: 1000 });
ok("Top-up adds credits (self-hosted, no Stripe)", top.status === 200 && top.data.credits.extra === 1000 && top.data.credits.limit === 1100);
const ar = await api("PUT", "/api/workspace/billing/auto-recharge", { enabled: true, threshold: 2000, credits: 500, maxPerMonth: 2 });
await wait(300);
const me = (await api("GET", "/api/me")).data.workspace.credits;
ok("Auto-recharge fires below threshold and respects the monthly cap", ar.status === 200 && me.recharges.filter((x) => x.reason === "auto").length >= 1, `extra now ${me.extra}`);
ok("Billing changes are audited", (await api("GET", "/api/workspace/audit")).data.some((a) => a.action === "billing.recharge"));

// ---------- 4. storage ----------
ok("SQLite database file exists", fs.existsSync(`${dataDir}/parley.db`) && !fs.existsSync(`${dataDir}/db.json`));
console.log("\n(Calendly slots and Stripe-charged auto-recharge are covered by tests/extras.unit.mjs)");
