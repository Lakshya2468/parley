// Channels end to end: Slack, WhatsApp, Messenger, Telegram, voice, SMS, email, human replies and
// outgoing webhooks, against the mock platform APIs (see tests/support/global-setup.ts).
import crypto from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { B, api, firstAgentId, mockLog, twilioPost, wait, waitFor } from "./support/client";

let AG = "";
const RUN = Date.now().toString(36);
const TG_CHAT = 500000 + (Date.now() % 100000);

beforeAll(async () => { AG = await firstAgentId(); });

describe("Slack", () => {
  const sign = (body: string, secret = "slack-signing-secret") => {
    const ts = Math.floor(Date.now() / 1000);
    return { "x-slack-request-timestamp": String(ts), "x-slack-signature": "v0=" + crypto.createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex"), "content-type": "application/json" };
  };
  it("verifies, rejects bad signatures and replies in thread", async () => {
    await api("PUT", `/api/agents/${AG}/channels/slack`, { enabled: true, botToken: "xoxb-test", signingSecret: "slack-signing-secret" });
    let body = JSON.stringify({ type: "url_verification", challenge: "abc123" });
    let r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: sign(body), body });
    expect(await r.text()).toBe("abc123");
    r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: sign(body, "wrong"), body });
    expect(r.status).toBe(401);
    body = JSON.stringify({ type: "event_callback", event_id: "Ev" + RUN, event: { type: "message", channel_type: "im", channel: "D123", user: "U1", text: "How much does Beyond cost?", ts: "1700000000.0001" } });
    r = await fetch(`${B}/channels/slack/${AG}/events`, { method: "POST", headers: sign(body), body });
    expect(r.status).toBe(200);
    expect(await waitFor(() => /POST \/slack\/chat\.postMessage .*"channel":"D123","thread_ts":"1700000000.0001"/.test(mockLog()))).toBe(true);
  });
});

const metaSig = (b: string, s = "meta-app-secret") => "sha256=" + crypto.createHmac("sha256", s).update(b).digest("hex");

describe("WhatsApp and Messenger", () => {
  it("WhatsApp verifies the webhook, checks signatures and replies through the Graph API", async () => {
    await api("PUT", `/api/agents/${AG}/channels/whatsapp`, { enabled: true, phoneNumberId: "1555", accessToken: "EAAG-test", appSecret: "meta-app-secret" });
    const wa = (await api("GET", `/api/agents/${AG}`)).data.channels.whatsapp;
    let r = await fetch(`${B}/channels/whatsapp/${AG}/webhook?hub.mode=subscribe&hub.verify_token=${wa.verifyToken}&hub.challenge=777`);
    expect(await r.text()).toBe("777");
    const body = JSON.stringify({ entry: [{ changes: [{ value: { contacts: [{ wa_id: "919800000000", profile: { name: "Asha" } }], messages: [{ id: "wamid." + RUN, from: "919800000000", type: "text", text: { body: "Can the agent take actions?" } }] } }] }] });
    r = await fetch(`${B}/channels/whatsapp/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body, "nope") }, body });
    expect(r.status).toBe(401);
    await fetch(`${B}/channels/whatsapp/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body) }, body });
    expect(await waitFor(() => /POST \/graph\/1555\/messages .*"to":"919800000000"/.test(mockLog()))).toBe(true);
  });

  it("Messenger replies to the sender", async () => {
    await api("PUT", `/api/agents/${AG}/channels/messenger`, { enabled: true, accessToken: "page-token", appSecret: "meta-app-secret" });
    const body = JSON.stringify({ object: "page", entry: [{ messaging: [{ sender: { id: "PSID42" }, message: { mid: "m." + RUN, text: "hi there" } }] }] });
    await fetch(`${B}/channels/messenger/${AG}/webhook`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": metaSig(body) }, body });
    expect(await waitFor(() => /POST \/graph\/me\/messages .*"recipient":\{"id":"PSID42"\}/.test(mockLog()))).toBe(true);
  });
});

describe("Telegram", () => {
  it("connects, checks the secret header and replies", async () => {
    const tg = await api("PUT", `/api/agents/${AG}/channels/telegram`, { enabled: true, botToken: "123:ABC" });
    expect(tg.data?.username).toBe("beyond_test_bot");
    expect(mockLog()).toMatch(/setWebhook/);
    // The webhook secret is only ever sent to Telegram, so read it from the mock's log.
    const secret = mockLog().match(/setWebhook .*"secret_token":"([^"]+)"/)![1];
    const body = JSON.stringify({ update_id: Date.now(), message: { chat: { id: TG_CHAT }, from: { first_name: "Ravi" }, text: "What can I train an agent on?" } });
    let r = await fetch(`${B}/channels/telegram/${AG}`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": "wrong" }, body });
    expect(r.status).toBe(401);
    r = await fetch(`${B}/channels/telegram/${AG}`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body });
    expect(r.status).toBe(200);
    expect(await waitFor(() => mockLog().includes(`"chat_id":${TG_CHAT}`))).toBe(true);
  });
});

describe("Twilio voice and SMS", () => {
  const TOKEN = "twilio-auth";
  it("answers a call by speech and transfers to a human", async () => {
    await api("PUT", `/api/agents/${AG}/channels/voice`, { enabled: true, authToken: TOKEN, accountSid: "AC1", fromNumber: "+15550001", transferNumber: "+15559999" });
    let p: Record<string, string> = { CallSid: "CA" + RUN, From: "+15551234", To: "+15550001" };
    let r = await twilioPost(TOKEN, `/channels/voice/${AG}/incoming`, p, "bad");
    expect(r.status).toBe(403);
    r = await twilioPost(TOKEN, `/channels/voice/${AG}/incoming`, p);
    const xml = await r.text();
    expect(xml).toMatch(/<Say[^>]*>.+<\/Say><Gather input="speech"/);
    const action = xml.match(/action="([^"]+)"/)![1].replace(/&amp;/g, "&");
    p = { CallSid: "CA" + RUN, SpeechResult: "How much does it cost?" };
    expect(await (await twilioPost(TOKEN, action, p)).text()).toMatch(/<Say[^>]*>[^<]{10,}<\/Say><Gather/);
    // Once a teammate owns the call, the next turn transfers it to the human number. (With an AI key the
    // agent can also hand off by itself when the caller asks for a person; demo mode has no AI to decide.)
    const convId = new URL(action, B).searchParams.get("c")!;
    expect((await api("POST", `/api/conversations/${convId}/takeover`)).status).toBe(200);
    p = { CallSid: "CA" + RUN, SpeechResult: "I need to speak to a real person right now" };
    expect(await (await twilioPost(TOKEN, action, p)).text()).toMatch(/<Dial[^>]*>\+15559999<\/Dial>/);
  });

  it("replies to SMS with TwiML", async () => {
    const r = await twilioPost(TOKEN, `/channels/sms/${AG}`, { MessageSid: "SM" + RUN, From: "+15551234", Body: "Do you make things up?" });
    expect(await r.text()).toMatch(/<Message>[\s\S]{10,}<\/Message>/);
  });
});

describe("Email inbound", () => {
  it("skips automated senders and rejects bad tokens", async () => {
    await api("PUT", `/api/agents/${AG}/channels/email`, { enabled: true, smtpHost: "127.0.0.1", smtpPort: "2525", fromAddress: "support@example.com" });
    const tok = (await api("GET", `/api/agents/${AG}`)).data.channels.email.inboundToken;
    let r = await fetch(`${B}/channels/email/${AG}/inbound?token=${tok}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: "noreply@shop.com", subject: "Your receipt", text: "auto" }) });
    expect((await r.json()).skipped).toBe("automated");
    r = await fetch(`${B}/channels/email/${AG}/inbound?token=bad`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(r.status).toBe(401);
  });
});

describe("Helpdesk delivery and webhooks", () => {
  it("delivers a human reply back to Telegram", async () => {
    const convs = (await api("GET", "/api/conversations?channel=telegram")).data;
    expect(convs.length).toBeGreaterThan(0);
    await api("POST", `/api/conversations/${convs[0].id}/reply`, { content: "Hi Ravi, this is a human teammate." });
    expect(await waitFor(() => /sendMessage .*this is a human teammate/.test(mockLog()), 10_000)).toBe(true);
  });

  it("sends signed webhooks to an allowed local URL", async () => {
    await api("POST", "/api/workspace/webhooks", { url: "http://127.0.0.1:4398/hook", events: ["*"] });
    await wait(200);
    await fetch(`${B}/api/public/${AG}/chat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "hello" }) }).then((r) => r.text());
    expect(await waitFor(() => /POST \/hook (conversation|message)\.created/.test(mockLog()), 15_000)).toBe(true);
  });

  it("shows every channel in the inbox", async () => {
    const channels = new Set((await api("GET", "/api/conversations")).data.map((c: any) => c.channel));
    for (const c of ["slack", "whatsapp", "messenger", "telegram", "voice", "sms", "web"]) expect(channels).toContain(c);
  });
});
