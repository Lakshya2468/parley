"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BrandIcon } from "@/components/brand-icons";
import { ago, api } from "../core";
import { useDash, useLoad } from "../context";
import { startConnect, useConnectResult } from "../integrations";
import { Field, confirmDialog, copy, fail, modal, toast } from "../ui";
import { useAgent } from "./shared";

type FieldDef = [string, string, "text" | "secret", string?];
const ext = (href: string, text: string) => <a href={href} target="_blank" rel="noopener">{text}</a>;
const CHANNELS: Record<string, { name: string; desc: string; fields: FieldDef[]; steps: (base: string, c: any) => ReactNode }> = {
  slack: {
    name: "Slack", desc: "Answers DMs and @mentions in your workspace, in threads.", fields: [["botToken", "Bot token (xoxb-…)", "secret"], ["signingSecret", "Signing secret", "secret"]],
    steps: (base) => <>1. Create an app at {ext("https://api.slack.com/apps", "api.slack.com/apps")} → From scratch.<br />2. <b>OAuth &amp; Permissions</b>: add bot scopes <code>chat:write</code>, <code>app_mentions:read</code>, <code>im:history</code>, then install and copy the Bot token.<br />3. <b>Basic Information</b>: copy the Signing secret.<br />4. <b>Event Subscriptions</b>: enable, set Request URL to <code>{base}/events</code>, subscribe to <code>app_mention</code> and <code>message.im</code>.</>,
  },
  whatsapp: {
    name: "WhatsApp", desc: "Replies to WhatsApp messages via the Meta Cloud API.", fields: [["phoneNumberId", "Phone number ID", "text"], ["accessToken", "Access token", "secret"], ["appSecret", "App secret", "secret"], ["templateName", "Template for replies after 24 hours (optional)", "text", "team_reply"], ["templateLanguage", "Template language", "text", "en"]],
    steps: (base, c) => <>1. In {ext("https://developers.facebook.com/apps", "Meta for Developers")}, add the WhatsApp product to your app.<br />2. Copy the Phone number ID and a permanent access token (System user).<br />3. App settings → Basic: copy the App secret.<br />4. WhatsApp → Configuration → Webhook: Callback URL <code>{base}/webhook</code>, Verify token <code>{c.verifyToken || "(save first)"}</code>, subscribe to <code>messages</code>.</>,
  },
  messenger: {
    name: "Messenger", desc: "Answers your Facebook Page's messages.", fields: [["accessToken", "Page access token", "secret"], ["appSecret", "App secret", "secret"]],
    steps: (base, c) => <>1. Add Messenger to your Meta app and connect your Page; generate a Page access token.<br />2. Webhook Callback URL <code>{base}/webhook</code>, Verify token <code>{c.verifyToken || "(save first)"}</code>, subscribe to <code>messages</code>.</>,
  },
  instagram: {
    name: "Instagram", desc: "Answers Instagram DMs for a professional account linked to your Page.", fields: [["accessToken", "Page access token (IG-linked)", "secret"], ["appSecret", "App secret", "secret"]],
    steps: (base, c) => <>1. Link your Instagram professional account to a Facebook Page and add Instagram to your Meta app.<br />2. Webhook Callback URL <code>{base}/webhook</code>, Verify token <code>{c.verifyToken || "(save first)"}</code>, subscribe to <code>messages</code>.</>,
  },
  telegram: {
    name: "Telegram", desc: "Runs a Telegram bot. Free and the quickest channel to try.", fields: [["botToken", "Bot token from @BotFather", "secret"]],
    steps: () => <>1. Message {ext("https://t.me/BotFather", "@BotFather")} → <code>/newbot</code> and copy the token.<br />2. Paste it here, turn the channel on and save. Beyond registers its webhook automatically (needs a public <code>PUBLIC_URL</code>).</>,
  },
  email: {
    name: "Email", desc: "Reads your support inbox and replies in the same thread.",
    fields: [["imapHost", "IMAP host", "text", "imap.gmail.com"], ["imapPort", "IMAP port", "text", "993"], ["imapUser", "Mailbox user", "text"], ["imapPass", "Mailbox password / app password", "secret"], ["smtpHost", "SMTP host", "text", "smtp.gmail.com"], ["smtpPort", "SMTP port", "text", "587"], ["fromName", "From name", "text", "Acme Support"], ["fromAddress", "From address", "text", "support@acme.com"]],
    steps: (base, c) => <>Checks the inbox every few minutes for unread mail, skips auto-replies, newsletters and no-reply senders, and replies in-thread. For Gmail, create an {ext("https://myaccount.google.com/apppasswords", "app password")}.<br />Prefer webhooks? Point Postmark/Mailgun/SendGrid inbound parsing at <code>{base}/inbound?token={c.inboundToken || "(save first)"}</code>.</>,
  },
  voice: {
    name: "Phone & SMS", desc: "Answers calls with a natural voice and transfers to a person when needed. Also answers SMS.",
    fields: [["accountSid", "Twilio Account SID", "text"], ["authToken", "Twilio Auth token", "secret"], ["fromNumber", "Your Twilio number", "text", "+1…"], ["transferNumber", "Transfer calls to", "text", "+1… (your team)"], ["greeting", "Greeting", "text"], ["voice", "Voice", "text", "Polly.Joanna-Neural"], ["language", "Speech language", "text", "en-US"], ["maxMinutes", "Max call length (minutes)", "text", "10"], ["voicemail", "Voicemail message for outbound calls (optional)", "text", "Hi, this is Acme calling about your order…"]],
    steps: (base) => <>In the {ext("https://console.twilio.com", "Twilio console")}, open your number:<br />• Voice → A call comes in → Webhook <code>{base}/incoming</code> (POST)<br />• Messaging → A message comes in → <code>{base.replace("/channels/voice/", "/channels/sms/")}</code> (POST)<br />Outbound calls (from the Inbox, Leads, the API or MCP) need a public <code>PUBLIC_URL</code>; machine-answered calls get your voicemail message.</>,
  },
};

export function Channels() {
  const { can } = useDash();
  const { agent, save, reload, remount } = useAgent();
  const origin = location.origin;
  const sec = agent.security;
  const script = `<script src="${origin}/embed.js" data-agent="${agent.id}" defer></script>`;
  const iframe = `<iframe src="${origin}/widget/${agent.id}" style="width:100%;height:640px;border:0;border-radius:16px"></iframe>`;
  const identify = `<script>
  window.Beyond = window.Beyond || { q: [], identify(u) { this.q.push(u) } };
  Beyond.identify({
    userId: "123",               // your user's id
    email: "ana@example.com",
    name: "Ana",
    hash: "<HMAC_SHA256(secret, userId|email)>"  // compute on your server
  });
</script>`;
  const node = `// Node.js (server)
const hash = require("crypto").createHmac("sha256", process.env.BEYOND_IDENTITY_SECRET).update(\`\${user.id}|\${user.email}\`).digest("hex");`;
  const secRoot = useRef<HTMLDivElement>(null);

  const rotate = async () => {
    if (!(await confirmDialog("Rotate identity secret?", "Signed-in users stay unverified until your server uses the new secret.", "Rotate"))) return;
    try { await api("POST", `/api/agents/${agent.id}/rotate-secret`); await reload(); remount(); toast("Secret rotated"); } catch (e) { fail(e); }
  };
  const saveSec = () => {
    const q = (s: string) => secRoot.current!.querySelector<HTMLInputElement>(s)!;
    save({ security: { allowedDomains: q("#domains").value.split(/\s+/).filter(Boolean), rateLimitPerMinute: Number(q("#rate").value) || 20, requireIdentity: q("#reqId").checked } }, "Security saved").catch(fail);
  };

  // One-click sign-in: which providers this server supports, and which accounts are already connected.
  const hub = useLoad(() => api("GET", "/api/integrations"), []);
  useConnectResult((p) => { hub.reload(); if (p === "slack") reload(); });
  const here = `/app/agents/${agent.id}/channels`;
  useEffect(() => { if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" }); }, []);

  return (
    <>
      {/localhost|127\.0\.0\.1/.test(origin) ? <div className="card card-pad note-warn"><b>Running locally.</b> Snippets and webhook URLs point at {origin}, which only works on this computer. Deploy Beyond with a public <code>PUBLIC_URL</code> for channels to receive messages.</div> : null}
      <div className="card card-pad">
        <div className="row">
          <div className="flex-1"><h2>Website</h2><p className="sub m-0">A chat bubble on every page. Paste before <code>&lt;/body&gt;</code>.</p></div>
          <a className="btn sm" href={`/demo.html?agent=${agent.id}`} target="_blank" rel="noopener">Try on a sample site ↗</a>
        </div>
        <div className="code mt-3.5">{script}<button className="btn sm" onClick={() => copy(script)}>Copy</button></div>
        <p className="hint">JS API: <code>Beyond.open()</code> · <code>Beyond.close()</code> · <code>Beyond.toggle()</code>. Add <code>data-open=&quot;true&quot;</code> to open on load. Share link: <a href={`/widget/${agent.id}`} target="_blank" rel="noopener">{origin}/widget/{agent.id}</a></p>
        <details className="more"><summary>Inline chat (iframe)</summary><div className="code">{iframe}<button className="btn sm" onClick={() => copy(iframe)}>Copy</button></div></details>
        <details className="more">
          <summary>Identify signed-in users (identity verification)</summary>
          <p className="hint">Verified users let actions use account data safely (orders, subscriptions). Sign the user id and email on your server with this secret, never in the browser.</p>
          <div className="row">
            <input className="input mono flex-1" readOnly value={sec.identitySecret} aria-label="Identity secret" />
            <button className="btn sm" onClick={() => copy(sec.identitySecret)}>Copy secret</button>
            {can("settings.manage") ? <button className="btn sm" id="rotate" onClick={rotate}>Rotate</button> : null}
          </div>
          <div className="code mt-2.5">{identify}<button className="btn sm" onClick={() => copy(identify)}>Copy</button></div>
          <div className="code mt-2.5">{node}</div>
        </details>
        <details className="more">
          <summary>Security: allowed domains, rate limit</summary>
          <div className="stack mt-2.5" ref={secRoot}>
            <Field label="Allowed domains" hint="Only these sites (and their subdomains) can embed the chat. Leave empty to allow any site.">
              <textarea className="textarea" id="domains" rows={3} placeholder={"acme.com\nhelp.acme.com"} defaultValue={sec.allowedDomains.join("\n")} />
            </Field>
            <div className="grid-2 even">
              <Field label="Messages per visitor per minute"><input className="input" id="rate" type="number" min={1} max={200} defaultValue={sec.rateLimitPerMinute} /></Field>
              <div className="pt-5.5"><label className="switch"><input type="checkbox" id="reqId" defaultChecked={sec.requireIdentity} /><div><b>Only verified users can chat</b></div></label></div>
            </div>
            <div className="row"><span className="spacer" /><button className="btn primary" id="saveSec" onClick={saveSec}>Save security</button></div>
          </div>
        </details>
      </div>
      <div className="grid-2 even mt-4">
        {/* Keyed by the saved config, so a save redraws the card with masked secrets. */}
        {Object.entries(CHANNELS).map(([k, ch]) => <ChannelCard key={`${k}:${JSON.stringify(agent.channels?.[k] || {})}`} k={k} ch={ch} hub={hub.data} here={here} />)}
        <div className="card card-pad">
          <h2>API &amp; MCP</h2>
          <p className="sub">Chat with this agent from your own code, or connect Claude/ChatGPT to your whole workspace via MCP.</p>
          <div className="code">{`curl ${origin}/api/v1/chat \\\n  -H "Authorization: Bearer byd_…" \\\n  -H "Content-Type: application/json" \\\n  -d '{"agentId":"${agent.id}","message":"Hi"}'`}</div>
          <p className="hint">Create keys and see full docs under <Link href="/app/settings/api">Settings → API &amp; MCP</Link>.</p>
        </div>
      </div>
    </>
  );
}

const META = ["whatsapp", "messenger", "instagram"];
function ChannelCard({ k, ch, hub, here }: { k: string; ch: (typeof CHANNELS)[string]; hub: any; here: string }) {
  const { agent, reload } = useAgent();
  const { can } = useDash();
  const [check, setCheck] = useState<{ ok: boolean; message: string; hint?: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const c = agent.channels?.[k] || {};
  const base = `${location.origin}/channels/${k}/${agent.id}`;
  const manage = can("settings.manage");
  const provider = META.includes(k) ? "meta" : k === "slack" ? "slack" : null;
  const oneClick = provider && hub?.providers[provider];
  const test = async () => {
    setBusy(true);
    try { setCheck(await api("POST", `/api/agents/${agent.id}/channels/${k}/test`)); } catch (e) { fail(e); }
    setBusy(false);
  };
  const connect = () => {
    if (provider === "slack") return startConnect("slack", here, agent.id).catch(fail);
    const assets = (hub.connections as any[]).filter((x) => x.provider === "meta").flatMap((x) => x.assets.filter((a: any) => a.kind === k).map((a: any) => ({ ...a, connectionId: x.id })));
    if (!assets.length) return startConnect("meta", here).catch(fail);
    const m = modal({
      title: `Choose the ${ch.name} account`,
      body: <div className="stack gap-2">
        {assets.map((a) => <button key={a.id} className="asset" onClick={async () => {
          m.close();
          try { const r = await api("POST", `/api/agents/${agent.id}/channels/${k}/connect`, { connectionId: a.connectionId, assetId: a.id }); await reload(); toast(r.warning || `${a.name} is live`); } catch (e) { fail(e); }
        }}><BrandIcon name={k} /><span className="flex-1"><b>{a.name}</b><span className="hint block m-0">{a.detail}</span></span></button>)}
        <button className="btn ghost sm self-start" onClick={() => startConnect("meta", here).catch(fail)}>Use a different account</button>
      </div>,
    });
  };
  const turnOff = () => api("PUT", `/api/agents/${agent.id}/channels/${k}`, { enabled: false }).then(reload).then(() => toast("Channel turned off")).catch(fail);
  const saveChannel = async () => {
    const body = Object.fromEntries([...root.current!.querySelectorAll<HTMLInputElement>("[data-f]")].map((f) => [f.dataset.f, f.type === "checkbox" ? f.checked : f.value.trim()]));
    setBusy(true);
    try {
      const r = await api("PUT", `/api/agents/${agent.id}/channels/${k}`, body);
      await reload();
      toast(r.username ? `Connected @${r.username}` : "Channel saved");
    } catch (e) { fail(e); }
    setBusy(false);
  };
  return (
    <div className="card card-pad chan" id={k} data-ch={k} ref={root}>
      <div className="row items-start"><BrandIcon name={k} /><div className="flex-1"><h2>{ch.name}</h2><p className="sub m-0">{ch.desc}</p></div>{c.enabled ? <span className={c.lastError ? "pill bad" : "pill ok"}>{c.lastError ? "Needs attention" : "On"}</span> : <span className="pill">Off</span>}</div>
      {c.enabled && c.managed ? (
        <div className="connected"><div className="flex-1 min-w-0"><b>{c.account}</b><div className="hint m-0">{[c.accountDetail, c.expiresAt && `sign in again by ${new Date(c.expiresAt).toLocaleDateString()}`].filter(Boolean).join(" · ") || "Connected"}</div></div>{manage ? <button className="btn ghost sm" onClick={turnOff}>Turn off</button> : null}</div>
      ) : null}
      {manage && (oneClick || c.enabled) ? (
        <div className="row mt-3.5">
          {oneClick ? <button className={`btn sm ${c.enabled ? "" : "primary"}`} data-oneclick={k} onClick={connect}>{c.managed ? "Change account" : k === "slack" ? "Add to Slack" : `Connect ${ch.name}`}</button> : null}
          {c.enabled ? <button className="btn sm" data-test={k} disabled={busy} onClick={test}>{busy ? <span className="spin" /> : "Test connection"}</button> : null}
        </div>
      ) : null}
      {check ? <div className={`result-box ${check.ok ? "" : "bad"}`} role="status"><b>{check.message}</b>{check.hint ? <div>{check.hint}</div> : null}</div> : null}
      <details className="more" hidden={!!(c.enabled && c.managed)}>
        <summary>{oneClick ? "Use your own app instead" : "Set up"}</summary>
        <p className="hint steps">{ch.steps(base, c)}</p>
        <div className="grid-2 even">
          {ch.fields.map(([f, l, kind, ph]) => (
            <Field key={f} label={l}><input className="input" data-f={f} type={kind === "secret" ? "password" : undefined} autoComplete={kind === "secret" ? "off" : undefined} defaultValue={c[f] || ""} placeholder={ph || ""} /></Field>
          ))}
        </div>
        {k === "voice" ? <label className="switch mt-2.5"><input type="checkbox" data-f="record" defaultChecked={!!c.record} /><div><b>Record calls</b><span>Recordings are stored in your Twilio account.</span></div></label> : null}
        {c.lastError ? <div className="error mt-2">Last error: {c.lastError}</div> : c.lastPollAt ? <div className="hint">Last checked {ago(c.lastPollAt)}</div> : null}
        {c.username ? <div className="hint">Bot: <a href={`https://t.me/${c.username}`} target="_blank" rel="noopener">@{c.username}</a></div> : null}
        <div className="row mt-3">
          <label className="switch"><input type="checkbox" data-f="enabled" defaultChecked={!!c.enabled} /><div><b>Enabled</b></div></label>
          <span className="spacer" />
          <button className="btn primary sm" disabled={busy} onClick={saveChannel}>Save</button>
        </div>
      </details>
    </div>
  );
}
