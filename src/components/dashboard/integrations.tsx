"use client";
// Integrations: everything Beyond can connect to, what's connected, and whether it's healthy.
import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { BrandIcon } from "@/components/brand-icons";
import { ago, api } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { confirmDialog, copy, fail, modal, toast } from "./ui";

/** Send the browser to a provider's sign-in page; it comes back to `back`. */
export async function startConnect(provider: string, back: string, agentId?: string) {
  const { url } = await api("POST", `/api/connections/${provider}/start`, { back, agentId });
  location.assign(url);
}
const NAMES: Record<string, string> = { google: "Google", meta: "Facebook", slack: "Slack" };

/** Shows the outcome after a provider sends the browser back, then tidies the address. */
export function useConnectResult(onDone: (provider: string) => void) {
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const ok = q.get("connected"), err = q.get("error");
    if (!ok && !err) return;
    history.replaceState(null, "", location.pathname);
    if (err) toast(err, true); else if (ok) { toast(`${NAMES[ok] || ok} connected`); done.current(ok); }
  }, []);
}

type Tile = { key: string; icon?: string; name: string; desc: string; tab: "channels" | "actions" | "knowledge"; provider?: string; href?: string };
const GROUPS: [string, string, Tile[]][] = [
  ["Channels", "Where customers talk to your agent", [
    { key: "web", name: "Website", desc: "A chat bubble from one line of code, an inline chat, or a page you can link to.", tab: "channels" },
    { key: "whatsapp", name: "WhatsApp", desc: "Answers with tappable buttons and lists, and keeps teammates' replies inside Meta's 24-hour rule.", tab: "channels", provider: "meta" },
    { key: "instagram", name: "Instagram", desc: "Replies to DMs and story mentions on your professional account.", tab: "channels", provider: "meta" },
    { key: "messenger", name: "Messenger", desc: "Answers your Facebook Page's messages.", tab: "channels", provider: "meta" },
    { key: "slack", name: "Slack", desc: "Answers DMs and @mentions, in threads.", tab: "channels", provider: "slack" },
    { key: "telegram", name: "Telegram", desc: "Runs a bot. Paste one token and it's live.", tab: "channels" },
    { key: "email", name: "Email", desc: "Works your support inbox and replies in the same thread.", tab: "channels" },
    { key: "voice", name: "Phone and SMS", desc: "Answers calls, makes calls and transfers to a person, through Twilio.", tab: "channels" },
    { key: "mcp", name: "API and MCP", desc: "Talk to your agents from your own code, or from Claude and ChatGPT.", tab: "channels", href: "/app/settings/api" },
  ]],
  ["Meetings and actions", "What your agent can do for customers", [
    { key: "google_calendar", name: "Google Calendar", desc: "Finds free times, books, moves and cancels meetings during the conversation.", tab: "actions", provider: "google" },
    { key: "google_meet", name: "Google Meet", desc: "Adds a video link to every meeting the agent books. Comes with Google Calendar.", tab: "actions", provider: "google" },
    { key: "calendly", name: "Calendly", desc: "Shows your real open slots in the chat.", tab: "actions" },
    { key: "shopify", name: "Shopify", desc: "Looks up orders and recommends products.", tab: "actions" },
    { key: "stripe", name: "Stripe", desc: "Checks subscriptions for verified customers, and cancels with their confirmation.", tab: "actions" },
    { key: "custom_http", name: "Your own API", desc: "Call any endpoint with details the agent collects. Try it before you save.", tab: "actions" },
  ]],
  ["Helpdesks", "Send handoffs to the tool your team already uses", [
    ["zendesk", "Zendesk"], ["freshdesk", "Freshdesk"], ["hubspot", "HubSpot"], ["salesforce", "Salesforce"], ["intercom", "Intercom"], ["zoho", "Zoho Desk"], ["gorgias", "Gorgias"], ["helpscout", "Help Scout"], ["odoo", "Odoo"],
  ].map(([key, name]) => ({ key, name, desc: `Creates a ${name} ticket with the full conversation when the agent hands off.`, tab: "actions" as const }))],
];

export function Integrations() {
  const { can } = useDash();
  const router = useRouter();
  const { data: hub, error, reload } = useLoad(() => api("GET", "/api/integrations"), []);
  const manage = can("settings.manage");
  useConnectResult(() => reload());
  if (error) return <PageError message={error} />;

  const pickAgent = (title: string, run: (agentId: string) => unknown) => {
    if (hub.agents.length === 1) return run(hub.agents[0].id);
    const m = modal({ title, body: <div className="stack gap-2">{hub.agents.map((a: any) => <button key={a.id} className="asset" onClick={() => { m.close(); Promise.resolve(run(a.id)).catch(fail); }}><b className="flex-1">{a.name}</b></button>)}</div> });
  };
  const setup = (provider: string) => {
    const s = hub.setup?.[provider];
    const rows: [string, ReactNode][] = [["Add to the server's environment", s.env.map((e: string) => <code key={e} className="mr-1.5">{e}</code>)], ["Redirect URL", <Copyable key="r" v={s.redirect} />]];
    if (s.webhook) rows.push(["Webhook URL", <Copyable key="w" v={s.webhook} />]);
    if (s.verifyToken) rows.push(["Verify token", <Copyable key="t" v={s.verifyToken} />]);
    modal({ title: `Set up ${NAMES[provider]} sign-in`, wide: true, body: <div className="stack"><p className="m-0">This is done once per server. After that, anyone who manages this workspace can connect an account with one click.</p>{rows.map(([l, v]) => <div key={l}><label className="label">{l}</label>{v}</div>)}{!hub.encrypted ? <p className="hint m-0">Also set <code>BEYOND_ENCRYPTION_KEY</code> to a long random value, so tokens are stored encrypted.</p> : null}</div>, actions: [{ label: "Done", kind: "primary" }] });
  };
  const open = (t: Tile) => {
    if (t.href) return router.push(t.href);
    const conn = hub.connections.find((c: any) => c.provider === t.provider);
    if (t.provider && t.provider !== "slack" && !conn && manage) return hub.providers[t.provider] ? startConnect(t.provider, "/app/integrations").catch(fail) : t.tab === "channels" ? pickAgent(`Which agent answers on ${t.name}?`, (id) => router.push(`/app/agents/${id}/channels#${t.key}`)) : setup(t.provider);
    if (t.provider === "slack" && hub.providers.slack && manage) return pickAgent("Which agent answers in Slack?", (id) => startConnect("slack", "/app/integrations", id));
    pickAgent(`Which agent should use ${t.name}?`, (id) => router.push(`/app/agents/${id}/${t.tab}#${t.key}`));
  };
  const inUse = (t: Tile) => (t.tab === "channels" ? hub.channels.filter((c: any) => c.name === t.key) : hub.actions.filter((a: any) => a.type === (t.key === "google_meet" ? "google_calendar" : t.key)));

  return (
    <>
      <header className="top"><div className="top-row"><h1 className="display">Integrations</h1></div></header>
      {hub ? (
        <section className="page">
          {hub.connections.length ? (
            <div className="card card-pad mb-6">
              <h2>Connected accounts</h2>
              {hub.connections.map((c: any) => (
                <div key={c.id} className="connected">
                  <BrandIcon name={c.provider === "google" ? "google_calendar" : c.provider} />
                  <div className="flex-1 min-w-0"><b>{c.account}</b><div className="hint m-0">{c.error || (c.provider === "meta" ? c.assets.map((a: any) => a.name).join(", ") : "Calendar and Meet")}{c.expiresAt ? ` · sign in again by ${new Date(c.expiresAt).toLocaleDateString()}` : ""}</div></div>
                  {c.status === "ok" ? <span className="pill ok">Connected</span> : <span className="pill bad">Reconnect</span>}
                  {manage ? <><button className="btn sm" onClick={() => startConnect(c.provider, "/app/integrations").catch(fail)}>{c.status === "ok" ? "Refresh" : "Reconnect"}</button>
                    <button className="btn ghost sm danger" onClick={async () => { if (await confirmDialog(`Disconnect ${c.account}?`, "Channels and calendars that use this account stop working right away.", "Disconnect")) api("DELETE", `/api/connections/${c.id}`).then(() => { toast("Disconnected"); reload(); }).catch(fail); }}>Disconnect</button></> : null}
                </div>
              ))}
            </div>
          ) : null}
          {GROUPS.map(([title, sub, tiles]) => (
            <div key={title} className="group">
              <div className="group-h"><h2>{title}</h2><span>{sub}</span></div>
              <div className="tiles">
                {tiles.map((t) => {
                  const uses = title === "Helpdesks" ? [] : inUse(t);
                  const bad = uses.find((u: any) => u.error);
                  const lastAt = uses.map((u: any) => u.lastAt).filter(Boolean).sort().pop();
                  return (
                    <div key={t.key} className="card integration">
                      <div className="row"><BrandIcon name={t.icon || t.key} /><h3 className="flex-1">{t.name}</h3>{bad ? <span className="pill bad">Needs attention</span> : uses.length ? <span className="pill ok">On</span> : null}</div>
                      <p>{bad ? bad.error : uses.length ? `${[...new Set(uses.map((u: any) => u.agent))].join(", ")}${lastAt ? `. Last message ${ago(lastAt)}` : ""}` : t.desc}</p>
                      <div className="row">
                        <button className="btn sm" data-connect={t.key} onClick={() => open(t)}>{uses.length ? "Manage" : t.provider ? "Connect" : "Set up"}</button>
                        {t.provider && !hub.providers[t.provider] && hub.setup ? <button className="btn ghost sm" onClick={() => setup(t.provider!)}>One-click setup</button> : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </section>
      ) : null}
    </>
  );
}

export function Copyable({ v }: { v: string }) {
  return <div className="row"><input className="input mono" readOnly value={v} onFocus={(e) => e.currentTarget.select()} /><button className="btn sm" onClick={() => copy(v)}>Copy</button></div>;
}
