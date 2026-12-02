// End-to-end channel tests (Slack, WhatsApp, Messenger, Telegram, voice, SMS, email, webhooks) against
// a local Parley + a mock of the platform APIs. Steps:
//   1. node tests/mock-platforms.cjs            (mock Slack/Meta/Telegram/Twilio APIs on :4398)
//   2. Start a test server with its own data dir and the mock URLs:
//        PARLEY_DATA_DIR=/tmp/parley-test PORT=4399 PUBLIC_URL=http://127.0.0.1:4399 PARLEY_ALLOW_PRIVATE_URLS=1 //        SLACK_API_BASE=http://127.0.0.1:4398/slack META_GRAPH_BASE=http://127.0.0.1:4398/graph //        TELEGRAM_API_BASE=http://127.0.0.1:4398/tg TWILIO_API_BASE=http://127.0.0.1:4398/twilio node --env-file=.env server.js
//   3. Create the owner account on http://127.0.0.1:4399/setup and save the session cookie in Netscape format
//      (e.g. curl -c cookies.txt … /api/auth/setup), then: node tests/channels.e2e.mjs cookies.txt /tmp/parley-test
import crypto from "node:crypto";
import fs from "node:fs";
const B = "http://127.0.0.1:4399";
const cookie = fs.readFileSync(process.argv[2], "utf8").split("\n").filter((l) => l.includes("pl_session")).map((l) => l.split("\t")).map((p) => `${p[5]}=${p[6]}`)[0];
const H = { cookie, "content-type": "application/json", "x-requested-with": "parley" };
const api = async (method, path, body) => { const r = await fetch(B + path, { method, headers: H, body: body && JSON.stringify(body) }); return { status: r.status, data: await r.json().catch(() => null) }; };
const ok = (name, cond, extra = "") => console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  · " + extra : ""}`);
const mockLog = () => (fs.existsSync("mock.log") ? fs.readFileSync("mock.log", "utf8") : "");
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms = 40000) { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await wait(500); } return false; }

const agents = (await api("GET", "/api/agents")).data;
const AG = agents[0].id;
const RUN = Date.now().toString(36);
const TG_CHAT = 500000 + (Date.now() % 100000); // fresh ids every run so earlier handoffs don't carry over

// ---------- Slack ----------
await api("PUT", `/api/agents/${AG}/channels/slack`, { enabled: true, botToken: "xoxb-test", signingSecret: "slack-signing-secret" });
const slackBody = (ev, id) => JSON.stringify({ type: "event_callback", event_id: id, event: ev });
const slackSign = (body, secret = "slack-signing-secret") => { const ts = Math.floor(Date.now() / 1000); return { "x-slack-request-timestamp": String(ts), "x-slack-signature": "v0=" + crypto.createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex"), "content-type": "application/json" }; };
let body = JSON.stringify({ type: "url_verification", challenge: "abc123" });
let r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: slackSign(body), body });
ok("Slack url_verification", (await r.text()) === "abc123");
r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: slackSign(body, "wrong"), body });
ok("Slack rejects bad signature", r.status === 401);
body = slackBody({ type: "message", channel_type: "im", channel: "D123", user: "U1", text: "How much does Parley cost?", ts: "1700000000.0001" }, "Ev"+RUN);
r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: slackSign(body), body });
ok("Slack ack", r.status === 200);
ok("Slack reply posted to chat.postMessage in thread", await waitFor(() => /POST \/slack\/chat\.postMessage .*"channel":"D123","thread_ts":"1700000000.0001"/.test(mockLog())));

// ---------- WhatsApp ----------
await api("PUT", `/api/agents/${AG}/channels/whatsapp`, { enabled: true, phoneNumberId: "1555", accessToken: "EAAG-test", appSecret: "meta-app-secret" });
const wa = (await api("GET", `/api/agents/${AG}`)).data.channels.whatsapp;
r = await fetch(`${B}/channels/whatsapp/${AG}/webhook?hub.mode=subscribe&hub.verify_token=${wa.verifyToken}&hub.challenge=777`);
ok("WhatsApp webhook verification", (await r.text()) === "777");
body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: "919800000000", profile: { name: "Asha" } }], messages: [{ id: "wamid."+RUN, from: "919800000000", type: "text", text: { body: "Can the agent take actions?" } }] } }] }] });
const metaSig = (b, s = "meta-app-secret") => "sha256=" + crypto.createHmac("sha256", s).update(b).digest("hex");
r = await fetch(`${B}/channels/whatsapp/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body, "nope") }, body });
ok("WhatsApp rejects bad signature", r.status === 401);
r = await fetch(`${B}/channels/whatsapp/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body) }, body });
ok("WhatsApp reply sent via Graph API", await waitFor(() => /POST \/graph\/1555\/messages .*"to":"919800000000"/.test(mockLog())));

// ---------- Messenger ----------
await api("PUT", `/api/agents/${AG}/channels/messenger`, { enabled: true, accessToken: "page-token", appSecret: "meta-app-secret" });
body = JSON.stringify({ object: "page", entry: [{ messaging: [{ sender: { id: "PSID42" }, message: { mid: "m."+RUN, text: "hi there" } }] }] });
r = await fetch(`${B}/channels/messenger/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body) }, body });
ok("Messenger reply sent", await waitFor(() => /POST \/graph\/me\/messages .*"recipient":\{"id":"PSID42"\}/.test(mockLog())));

// ---------- Telegram ----------
const tg = await api("PUT", `/api/agents/${AG}/channels/telegram`, { enabled: true, botToken: "123:ABC" });
ok("Telegram connect (getMe + setWebhook)", tg.data?.username === "parley_test_bot" && /setWebhook/.test(mockLog()));
await wait(400);
// Read the stored webhook secret straight from storage (SQLite by default, JSON if PARLEY_STORE=json).
function storedAgent(dir, id) {
  if (fs.existsSync(dir + "/parley.db")) {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const row = new DatabaseSync(dir + "/parley.db", { readOnly: true }).prepare("SELECT data FROM docs WHERE col = 'agents' AND id = ?").get(id);
    return JSON.parse(row.data);
  }
  return JSON.parse(fs.readFileSync(dir + "/db.json", "utf8")).agents.find((a) => a.id === id);
}
const secret = storedAgent(process.argv[3], AG).channels.telegram.secret;
body = JSON.stringify({ update_id: Date.now(), message: { chat: { id: TG_CHAT }, from: { first_name: "Ravi" }, text: "What can I train an agent on?" } });
r = await fetch(`${B}/channels/telegram/${AG}`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong" }, body });
ok("Telegram rejects bad secret", r.status === 401);
r = await fetch(`${B}/channels/telegram/${AG}`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body });
ok("Telegram reply sent", await waitFor(() => mockLog().includes(`"chat_id":${TG_CHAT}`)));

// ---------- Twilio voice + SMS ----------
await api("PUT", `/api/agents/${AG}/channels/voice`, { enabled: true, authToken: "twilio-auth", accountSid: "AC1", fromNumber: "+15550001", transferNumber: "+15559999" });
const twSign = (path, params) => crypto.createHmac("sha1", "twilio-auth").update(B + path + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest("base64");
const twPost = async (path, params, sig) => fetch(B + path, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sig ?? twSign(path, params) }, body: new URLSearchParams(params) });
let p = { CallSid: "CA"+RUN, From: "+15551234", To: "+15550001" };
r = await twPost(`/channels/voice/${AG}/incoming`, p, "bad");
ok("Voice rejects bad signature", r.status === 403);
r = await twPost(`/channels/voice/${AG}/incoming`, p);
const xml = await r.text();
ok("Voice greets + gathers speech", /<Say[^>]*>.+<\/Say><Gather input="speech"/.test(xml));
const action = xml.match(/action="([^"]+)"/)[1].replace(/&amp;/g, "&");
p = { CallSid: "CA"+RUN, SpeechResult: "How much does it cost?" };
r = await twPost(action, p);
const xml2 = await r.text();
ok("Voice answers by speech and listens again", /<Say[^>]*>[^<]{10,}<\/Say><Gather/.test(xml2), xml2.match(/<Say[^>]*>([^<]{0,90})/)?.[1]);
p = { CallSid: "CA"+RUN, SpeechResult: "I need to speak to a real person right now" };
r = await twPost(action, p);
const xml3 = await r.text();
ok("Voice transfers to a human (<Dial>)", /<Dial[^>]*>\+15559999<\/Dial>/.test(xml3));
p = { MessageSid: "SM"+RUN, From: "+15551234", Body: "Do you make things up?" };
r = await twPost(`/channels/sms/${AG}`, p);
ok("SMS replies with TwiML <Message>", /<Message>.{10,}<\/Message>/.test(await r.text()));

// ---------- Email inbound webhook ----------
await api("PUT", `/api/agents/${AG}/channels/email`, { enabled: true, smtpHost: "127.0.0.1", smtpPort: "2525", fromAddress: "support@example.com" });
const tok = (await api("GET", `/api/agents/${AG}`)).data.channels.email.inboundToken;
r = await fetch(`${B}/channels/email/${AG}/inbound?token=${tok}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: "noreply@shop.com", subject: "Your receipt", text: "auto" }) });
ok("Email skips automated senders", (await r.json()).skipped === "automated");
r = await fetch(`${B}/channels/email/${AG}/inbound?token=bad`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
ok("Email rejects bad token", r.status === 401);

// ---------- human reply goes back out on the channel ----------
const convs = (await api("GET", "/api/conversations?channel=telegram")).data;
await api("POST", `/api/conversations/${convs[0].id}/reply`, { content: "Hi Ravi, this is a human teammate." });
ok("Human reply delivered back to Telegram", await waitFor(() => /sendMessage .*this is a human teammate/.test(mockLog()), 8000));

// ---------- outgoing webhooks reach a (now allowed) local URL ----------
await api("POST", "/api/workspace/webhooks", { url: "http://127.0.0.1:4398/hook", events: ["*"] });
await fetch(`${B}/api/public/${AG}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hello" }) }).then((r) => r.text());
ok("Signed webhook delivered", await waitFor(() => /POST \/hook (conversation|message)\.created/.test(mockLog()), 10000));
console.log("\nchannels seen in inbox:", [...new Set((await api("GET", "/api/conversations")).data.map((c) => c.channel))].join(", "));
