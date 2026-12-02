// Twilio: voice calls (speech in, spoken answers out, transfer to a human) and SMS.
import crypto from "node:crypto";
import { readJson, text, json } from "../http.js";
import { reply, startConversation, systemPrompt } from "../engine.js";
import { registerDelivery, addMessage, setStatus } from "../helpdesk.js";
import * as AI from "../ai/index.js";
import * as S from "../store.js";
import { channelConfig, findOrStart, safeEqual, firstTime, allowSender, publicBase } from "./common.js";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const twiml = (res, inner) => text(res, 200, `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, "text/xml; charset=utf-8");

// https://www.twilio.com/docs/usage/security#validating-requests
function validSignature(req, cfg, params) {
  const url = publicBase() + req.url;
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = crypto.createHmac("sha1", cfg.authToken).update(data).digest("base64");
  return safeEqual(req.headers["x-twilio-signature"] || "", expected);
}

function gather(agent, cfg, convId, say) {
  const lang = cfg.language || "en-US";
  const voice = cfg.voice || "Polly.Joanna-Neural";
  return `${say ? `<Say voice="${esc(voice)}" language="${esc(lang)}">${esc(say)}</Say>` : ""}<Gather input="speech" speechTimeout="auto" language="${esc(lang)}" action="/channels/voice/${agent.id}/gather?c=${convId}" method="POST" actionOnEmptyResult="true"></Gather><Redirect method="POST">/channels/voice/${agent.id}/gather?c=${convId}&amp;silent=1</Redirect>`;
}

const TWILIO = () => process.env.TWILIO_API_BASE || "https://api.twilio.com";
const twilioAuth = (cfg) => "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64");

/** Start an outbound call. Returns { conversationId, callSid }. */
export async function placeCall(agent, { to, purpose, name }) {
  const cfg = agent.channels?.voice;
  if (!cfg?.enabled) throw new Error("Turn on the Phone & SMS channel for this agent first.");
  if (!cfg.accountSid || !cfg.authToken || !cfg.fromNumber) throw new Error("Add your Twilio Account SID, Auth token and phone number in Channels → Phone & SMS.");
  to = String(to || "").replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{6,14}$/.test(to)) throw new Error("Use the international format, e.g. +14155550123.");
  if (!purpose?.trim()) throw new Error("Say what the call is about.");
  if (!process.env.PUBLIC_URL) throw new Error("Outbound calls need PUBLIC_URL (a public HTTPS address Twilio can reach).");
  const conv = startConversation(agent, "voice", { contact: { phone: to, name: name || undefined }, meta: { direction: "outbound", purpose: purpose.trim().slice(0, 500), to, callStartedAt: S.now() } });
  const base = publicBase();
  const r = await fetch(`${TWILIO()}/2010-04-01/Accounts/${cfg.accountSid}/Calls.json`, {
    method: "POST", headers: { authorization: twilioAuth(cfg), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      To: to, From: cfg.fromNumber, Method: "POST", Url: `${base}/channels/voice/${agent.id}/outbound?c=${conv.id}`,
      StatusCallback: `${base}/channels/voice/${agent.id}/status?c=${conv.id}`, StatusCallbackMethod: "POST", MachineDetection: "Enable",
      ...(cfg.record ? { Record: "true" } : {}),
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    addMessage(conv, { role: "system", content: `Call to ${to} failed to start: ${d.message || r.status}` });
    setStatus(conv, "closed");
    throw new Error(`Twilio: ${d.message || `HTTP ${r.status}`}`);
  }
  conv.externalId = d.sid;
  S.touch(conv);
  addMessage(conv, { role: "system", content: `Calling ${to}… Purpose: ${conv.meta.purpose}` });
  return { conversationId: conv.id, callSid: d.sid };
}

export function mount(router) {
  // Outbound call answered: open with a short AI-written introduction (or leave a voicemail).
  router.post("/channels/voice/:agentId/outbound", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "voice");
    if (!agent) return twiml(ctx.res, "<Hangup/>");
    const p = await readJson(ctx.req);
    if (!validSignature(ctx.req, cfg, p)) return json(ctx.res, 403, { error: "Bad signature" });
    const conv = S.get("conversations", ctx.query.get("c"));
    if (!conv || conv.agentId !== agent.id) return twiml(ctx.res, "<Hangup/>");
    const company = S.get("workspaces", agent.workspaceId)?.name || "";
    if (/^machine|fax/.test(p.AnsweredBy || "")) {
      const vm = cfg.voicemail || `Hi, this is ${agent.appearance.displayName}${company ? ` from ${company}` : ""}, calling about ${conv.meta.purpose}. Please call us back at your convenience. Thank you!`;
      addMessage(conv, { role: "system", content: "Reached voicemail; left a message." });
      return twiml(ctx.res, `<Say voice="${esc(cfg.voice || "Polly.Joanna-Neural")}">${esc(vm)}</Say><Hangup/>`);
    }
    let opener = `Hi${conv.contact?.name ? ` ${conv.contact.name}` : ""}, this is ${agent.appearance.displayName}${company ? ` from ${company}` : ""}. I'm calling about ${conv.meta.purpose}. Is now a good time?`;
    try {
      const t = await AI.complete({ agent, system: systemPrompt(agent, conv), prompt: "The person just answered the phone. Say your opening line now: greet them, say who you are and why you're calling, and ask if it's a good time. One or two short spoken sentences, no Markdown." });
      if (t?.trim()) opener = t.trim().slice(0, 400);
    } catch {}
    addMessage(conv, { role: "assistant", content: opener });
    return twiml(ctx.res, gather(agent, cfg, conv.id, opener));
  });

  // Call finished (any outcome).
  router.post("/channels/voice/:agentId/status", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "voice");
    if (!agent) return text(ctx.res, 204, "");
    const p = await readJson(ctx.req);
    if (!validSignature(ctx.req, cfg, p)) return json(ctx.res, 403, { error: "Bad signature" });
    const conv = S.get("conversations", ctx.query.get("c"));
    if (conv && conv.agentId === agent.id) {
      const outcome = { completed: "Call ended", "no-answer": "No answer", busy: "Line busy", failed: "Call failed", canceled: "Call canceled" }[p.CallStatus] || `Call ${p.CallStatus}`;
      addMessage(conv, { role: "system", content: `${outcome}${p.CallDuration ? ` after ${p.CallDuration}s` : ""}.` });
      if (conv.status === "bot") setStatus(conv, "resolved");
    }
    return text(ctx.res, 204, "");
  });

  router.post("/channels/voice/:agentId/incoming", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "voice");
    if (!agent) return twiml(ctx.res, "<Say>This line is not available.</Say><Hangup/>");
    const p = await readJson(ctx.req);
    if (!validSignature(ctx.req, cfg, p)) return json(ctx.res, 403, { error: "Bad signature" });
    const conv = findOrStart(agent, "voice", p.CallSid, { phone: p.From });
    conv.meta = { callStartedAt: S.now(), to: p.To };
    S.touch();
    const greeting = cfg.greeting || agent.appearance.welcome.replace(/[\u{1F300}-\u{1FAFF}]/gu, "");
    return twiml(ctx.res, (cfg.record ? '<Start><Recording channels="dual"/></Start>' : "") + gather(agent, cfg, conv.id, greeting));
  });

  router.post("/channels/voice/:agentId/gather", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "voice");
    if (!agent) return twiml(ctx.res, "<Hangup/>");
    const p = await readJson(ctx.req);
    if (!validSignature(ctx.req, cfg, p)) return json(ctx.res, 403, { error: "Bad signature" });
    const conv = S.get("conversations", ctx.query.get("c"));
    if (!conv || conv.agentId !== agent.id) return twiml(ctx.res, "<Hangup/>");
    const maxMin = Number(cfg.maxMinutes || 10);
    if (Date.now() - new Date(conv.meta?.callStartedAt || conv.createdAt) > maxMin * 60000) {
      return twiml(ctx.res, `<Say>We've reached the time limit for this call. Thanks for calling, goodbye!</Say><Hangup/>`);
    }
    const said = (p.SpeechResult || "").trim();
    if (!said) {
      conv.meta.silences = (conv.meta.silences || 0) + 1;
      S.touch();
      if (conv.meta.silences >= 2) return twiml(ctx.res, "<Say>I didn't hear anything, so I'll hang up now. Goodbye!</Say><Hangup/>");
      return twiml(ctx.res, gather(agent, cfg, conv.id, "Are you still there? How can I help?"));
    }
    conv.meta.silences = 0;
    const r = await reply({ agent, conv, text: said });
    const handedOff = ["open", "pending"].includes(conv.status);
    if (handedOff && cfg.transferNumber) {
      return twiml(ctx.res, `<Say>${esc(r.text || "Let me connect you with a teammate.")}</Say><Dial timeout="25">${esc(cfg.transferNumber)}</Dial><Say>Sorry, nobody is available right now. We'll call you back. Goodbye!</Say><Hangup/>`);
    }
    if (handedOff) return twiml(ctx.res, `<Say>${esc(r.text || "A teammate will call you back shortly.")}</Say><Hangup/>`);
    return twiml(ctx.res, gather(agent, cfg, conv.id, r.text || "Sorry, could you say that again?"));
  });

  // SMS (same Twilio number, Messaging webhook).
  router.post("/channels/sms/:agentId", async (ctx) => {
    const { agent, cfg } = channelConfig(ctx.params.agentId, "voice");
    if (!agent) return twiml(ctx.res, "");
    const p = await readJson(ctx.req);
    if (!validSignature(ctx.req, cfg, p)) return json(ctx.res, 403, { error: "Bad signature" });
    if (!firstTime(`sms:${p.MessageSid}`) || !allowSender(agent.id, p.From)) return twiml(ctx.res, "");
    const conv = findOrStart(agent, "sms", p.From, { phone: p.From });
    const r = await reply({ agent, conv, text: p.Body || "" });
    return twiml(ctx.res, r.text && !r.queued ? `<Message>${esc(r.text.slice(0, 1500))}</Message>` : "");
  });

  registerDelivery("sms", async (conv, body) => {
    const cfg = S.get("agents", conv.agentId)?.channels?.voice;
    if (!cfg?.enabled || !cfg.accountSid || !cfg.fromNumber) return;
    const base = process.env.TWILIO_API_BASE || "https://api.twilio.com";
    await fetch(`${base}/2010-04-01/Accounts/${cfg.accountSid}/Messages.json`, {
      method: "POST", headers: { authorization: "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ To: conv.externalId, From: cfg.fromNumber, Body: body.slice(0, 1500) }),
    });
  });
}
