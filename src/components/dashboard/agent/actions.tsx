"use client";
import { useEffect, useRef, useState } from "react";
import { BrandIcon } from "@/components/brand-icons";
import { api } from "../core";
import { useDash, useLoad } from "../context";
import { startConnect, useConnectResult } from "../integrations";
import { Field, ICON, fail, modal } from "../ui";
import { patchAt, useAgent } from "./shared";

const ACTION_FIELDS: Record<string, [string, string, string | null]> = {
  when: ["When to use it", "text", "e.g. The visitor asks about pricing for more than 50 seats"],
  target: ["Where tickets go", "select", null],
  fields: ["Form fields", "list", "name, email, phone, company"],
  title: ["Form title", "text", "Leave your details"],
  url: ["Booking link", "text", "https://calendly.com/you/30min"],
  calendlyToken: ["Calendly personal access token (optional: shows real open slots)", "secret", "eyJ…"],
  label: ["Card title", "text", "Book a demo"],
  webhookUrl: ["Slack incoming webhook URL", "secret", "https://hooks.slack.com/services/…"],
  shop: ["Store domain", "text", "your-store.myshopify.com"],
  token: ["Access token", "secret", ""],
  secretKey: ["Stripe secret key (restricted key recommended)", "secret", "rk_live_…"],
  allowCancel: ["Allow cancelling subscriptions (always asks the customer to confirm)", "bool", null],
};

type SetCfg = (k: string, v: unknown) => void;

/** Google Calendar settings: which account and calendar, and what may be booked. */
function CalendarConfig({ c, set, agentId, onAccounts }: { c: Record<string, any>; set: SetCfg; agentId: string; onAccounts: any }) {
  const { can } = useDash();
  const accounts = (onAccounts?.connections || []).filter((x: any) => x.provider === "google");
  const { data: calendars, error } = useLoad(() => (c.connectionId ? api<any[]>("GET", `/api/connections/${c.connectionId}/calendars`) : Promise.resolve([])), [c.connectionId]);
  // With one account there's nothing to choose.
  const only = !c.connectionId && accounts.length === 1 ? accounts[0].id : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (only) set("connectionId", only); }, [only]);
  const connect = () => startConnect("google", `/app/agents/${agentId}/actions`).catch(fail);
  if (!onAccounts) return null;
  if (!accounts.length) return (
    <div className="connected"><BrandIcon name="google_calendar" /><div className="flex-1"><b>Connect a Google account</b><div className="hint m-0">{onAccounts.providers.google ? "Beyond asks only for free/busy times and the events it creates." : "Google sign-in isn't set up on this server yet. See Integrations → One-click setup."}</div></div>
      {can("settings.manage") && onAccounts.providers.google ? <button className="btn primary sm" onClick={connect}>Connect Google</button> : null}</div>
  );
  const number = (k: string, label: string, dflt: number, hint?: string) => <Field label={label} hint={hint}><input className="input" type="number" min={0} value={c[k] ?? dflt} onChange={(e) => set(k, e.target.value === "" ? "" : Number(e.target.value))} /></Field>;
  return (
    <>
      <div className="grid-2 even">
        <Field label="Google account"><select className="select" value={c.connectionId || ""} onChange={(e) => (e.target.value === "+" ? connect() : set("connectionId", e.target.value))}><option value="">Choose…</option>{accounts.map((a: any) => <option key={a.id} value={a.id}>{a.account}</option>)}{can("settings.manage") ? <option value="+">Connect another account…</option> : null}</select></Field>
        <Field label="Calendar" hint={error || undefined}><select className="select" value={c.calendarId || "primary"} onChange={(e) => set("calendarId", e.target.value)}><option value="primary">Main calendar</option>{(calendars || []).filter((x) => !x.primary).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <Field label="Meeting name"><input className="input" value={c.title ?? ""} placeholder="Product demo" onChange={(e) => set("title", e.target.value)} /></Field>
        <Field label="When to offer a meeting"><input className="input" value={c.when ?? ""} placeholder="The visitor asks for a demo or a call" onChange={(e) => set("when", e.target.value)} /></Field>
        {number("durationMinutes", "Length (minutes)", 30)}
        {number("bufferMinutes", "Gap around meetings (minutes)", 0)}
        {number("minNoticeHours", "Earliest booking (hours from now)", 2)}
        {number("windowDays", "How far ahead (days)", 14)}
      </div>
      <label className="switch"><input type="checkbox" checked={c.meet !== false} onChange={(e) => set("meet", e.target.checked)} /><div><b>Add a Google Meet link</b><span>Google emails the invitation to the customer.</span></div></label>
      <p className="hint">Times follow your business hours in Settings → Helpdesk, or weekdays 9 to 5 if you haven&apos;t set any.</p>
    </>
  );
}

/** Calls the action for real with sample values, before anyone relies on it. */
function tryAction(agentId: string, a: Action) {
  const params: any[] = (a.config.parameters || []).filter((p: any) => p.name);
  const { _headers, _fields, ...c } = a.config;
  function Body() {
    const [out, setOut] = useState<any>(null);
    const [busy, setBusy] = useState(false);
    return (
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true);
        const args = Object.fromEntries(new FormData(e.currentTarget));
        for (const p of params) if (p.type === "number") (args as any)[p.name] = Number(args[p.name]); else if (p.type === "boolean") (args as any)[p.name] = args[p.name] === "true";
        try { setOut(await api("POST", `/api/agents/${agentId}/actions/test`, { type: a.type, id: a.id, config: { ...c, headers: textToHeaders(_headers || "") }, args })); } catch (err) { fail(err); }
        setBusy(false);
      }}>
        {c.method && c.method !== "GET" ? <p className="m-0">This sends a real <b>{c.method}</b> request to your API.</p> : null}
        {params.map((p) => <Field key={p.name} label={p.name} hint={p.description}><input className="input" name={p.name} required={!!p.required} /></Field>)}
        <div><button className="btn primary" disabled={busy}>{busy ? <span className="spin" /> : "Send request"}</button></div>
        {out ? <div className={`result-box ${out.ok && out.result.ok ? "" : "bad"}`}><b>{out.ok ? `HTTP ${out.result.status}` : "Couldn't call it"}</b> in {out.ms} ms<pre>{out.ok ? JSON.stringify(out.result.data, null, 2) : out.error}</pre></div> : null}
      </form>
    );
  }
  modal({ title: `Try ${a.config.name || "this action"}`, wide: true, body: <Body /> });
}

type Action = { id?: string; type: string; enabled: boolean; config: Record<string, any> };
const headersToText = (h: Record<string, string> = {}) => Object.entries(h).map(([k, v]) => `${k}: ${v}`).join("\n");
const textToHeaders = (t: string) => Object.fromEntries(t.split("\n").map((l) => l.split(/:(.*)/s).map((s) => s?.trim())).filter(([k, v]) => k && v));

export function Actions() {
  const { catalog } = useDash();
  const { agent, save } = useAgent();
  const types: Record<string, any> = catalog.actionTypes;
  const targets: Record<string, any> = catalog.helpdeskTargets;
  // Headers and list fields are edited as text and parsed on save.
  const toLocal = (list: Action[]) => list.map((a) => ({ ...a, config: { ...a.config, _headers: headersToText(a.config?.headers), _fields: (a.config?.fields || []).join(", ") } }));
  const [list, setList] = useState<Action[]>(() => toLocal(structuredClone(agent.actions)));
  const [menu, setMenu] = useState(false);
  const hub = useLoad(() => api("GET", "/api/integrations"), []);
  useConnectResult(() => { hub.reload(); setList((l) => (l.some((a) => a.type === "google_calendar") ? l : [...l, { type: "google_calendar", enabled: true, config: { meet: true, durationMinutes: 30 } }])); });
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!menuRef.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const set = (i: number, patch: Partial<Action>) => setList((l) => patchAt(l, i, patch));
  const cfg = (i: number, k: string, v: unknown) => setList((l) => patchAt(l, i, { config: { ...l[i].config, [k]: v } }));

  const saveAll = () => {
    const out = list.map(({ config: { _headers, _fields, ...c }, ...a }) => {
      const config: Record<string, any> = { ...c };
      if (a.type === "custom_http") { config.headers = textToHeaders(_headers || ""); config.parameters = (c.parameters || []).filter((p: any) => p.name?.trim()).map((p: any) => ({ ...p, name: p.name.trim() })); }
      if (types[a.type]?.fields?.includes("fields")) config.fields = String(_fields || "").split(",").map((s) => s.trim()).filter(Boolean);
      return { ...a, config };
    });
    save({ actions: out, versionNote: "Edited actions" }, "Actions saved").then((a) => setList(toLocal(structuredClone(a.actions)))).catch(fail);
  };

  const field = (i: number, k: string, c: Record<string, any>) => {
    const [label, kind, ph] = ACTION_FIELDS[k] || [k, "text", ""];
    if (kind === "select") {
      const opts: [string, string][] = [["inbox", "Beyond inbox only"], ...Object.entries(targets).map(([t, d]) => [t, `${d.label} (+ Beyond inbox)`] as [string, string])];
      return <Field key={k} label={label}><select className="select" value={c[k] || "inbox"} onChange={(e) => cfg(i, k, e.target.value)}>{opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>;
    }
    if (kind === "bool") return <label key={k} className="switch"><input type="checkbox" checked={!!c[k]} onChange={(e) => cfg(i, k, e.target.checked)} /><div><b>{label}</b></div></label>;
    if (kind === "list") return <Field key={k} label={label}><input className="input" value={c._fields ?? ""} placeholder={ph || ""} onChange={(e) => cfg(i, "_fields", e.target.value)} /></Field>;
    return <Field key={k} label={label}><input className="input" type={kind === "secret" ? "password" : undefined} autoComplete={kind === "secret" ? "off" : undefined} value={c[k] ?? ""} placeholder={ph || ""} onChange={(e) => cfg(i, k, e.target.value)} /></Field>;
  };

  const customHttp = (i: number, c: Record<string, any>) => {
    const params: any[] = c.parameters || [];
    const setParam = (j: number, patch: Record<string, unknown>) => cfg(i, "parameters", patchAt(params, j, patch));
    const text = (k: string, ph: string, cls = "input") => <input className={cls} value={c[k] || ""} placeholder={ph} onChange={(e) => cfg(i, k, e.target.value)} />;
    return (
      <>
        <div className="grid-2 even">
          <Field label="Action name">{text("name", "Check order status")}</Field>
          <Field label="When to use it">{text("when", "The customer asks where their order is")}</Field>
        </div>
        <Field label="What it does (the AI reads this)">{text("description", "Looks up shipping status for an order number")}</Field>
        <div>
          <label className="label">Inputs the AI collects</label>
          <div className="params">
            {params.map((p, j) => (
              <div key={j} className="param">
                <input className="input" value={p.name} placeholder="order_id" onChange={(e) => setParam(j, { name: e.target.value })} />
                <select className="select" value={p.type} onChange={(e) => setParam(j, { type: e.target.value })}>{["string", "number", "boolean"].map((t) => <option key={t}>{t}</option>)}</select>
                <input className="input" value={p.description || ""} placeholder="What it is" onChange={(e) => setParam(j, { description: e.target.value })} />
                <label className="chk"><input type="checkbox" checked={!!p.required} onChange={(e) => setParam(j, { required: e.target.checked })} /> required</label>
                <button className="btn ghost sm" aria-label="Remove input" onClick={() => cfg(i, "parameters", params.filter((_, x) => x !== j))}>✕</button>
              </div>
            ))}
          </div>
          <button className="btn sm mt-2" onClick={() => cfg(i, "parameters", [...params, { name: "", type: "string", required: true }])}>{ICON.plus} Add input</button>
        </div>
        <div className="grid-method">
          <Field label="Method"><select className="select" value={c.method || "GET"} onChange={(e) => cfg(i, "method", e.target.value)}>{["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="URL">{text("url", "https://api.yoursite.com/orders/{{order_id}}", "input mono")}</Field>
        </div>
        <Field label="Headers (one per line, Name: value)"><textarea className="textarea mono" rows={2} value={c._headers || ""} placeholder="Authorization: Bearer sk_…" onChange={(e) => cfg(i, "_headers", e.target.value)} /></Field>
        <Field label="JSON body (POST/PUT)" hint="Use {{input}} for collected inputs, {{contact.email}} / {{contact.userId}} for the verified visitor.">
          <textarea className="textarea mono" rows={3} value={c.body || ""} placeholder={'{"order": "{{order_id}}", "email": "{{contact.email}}"}'} onChange={(e) => cfg(i, "body", e.target.value)} />
        </Field>
        <div className="grid-2 even">
          <Field label="Use only this part of the response">{text("responsePath", "data.order (optional)", "input mono")}</Field>
          <div className="pt-5.5"><label className="switch"><input type="checkbox" checked={!!c.requireConfirmation} onChange={(e) => cfg(i, "requireConfirmation", e.target.checked)} /><div><b>Ask the customer to confirm first</b><span>Use for anything that changes data or costs money.</span></div></label></div>
        </div>
      </>
    );
  };

  return (
    <>
      <div className="intro row wrap">
        <div className="flex-1 min-w-70"><h2 className="section-title">Actions</h2><p className="sub m-0">Things the agent can <b>do</b> during a conversation. It decides when to use each one from the description you give it.</p></div>
        <div className="menu-wrap" ref={menuRef}>
          <button className="btn primary" id="addA" onClick={() => setMenu((v) => !v)}>{ICON.plus} Add action</button>
          <div className="menu" id="addMenu" hidden={!menu}>
            {Object.entries(types).map(([k, t]) => (
              <button key={k} data-type={k} onClick={() => { setList((l) => [...l, { type: k, enabled: true, config: k === "custom_http" ? { method: "GET", parameters: [], _headers: "" } : { _fields: "" } }]); setMenu(false); }}>
                <b>{t.label}</b><span>{t.description}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="card card-pad muted-card"><b>Always on:</b> rich replies with buttons, cards, product lists, forms and status trackers on the website widget. The agent uses these when they help.</div>
      <div className="stack mt-4" id="alist">
        {list.length ? list.map((a, i) => {
          const t = types[a.type] || { label: a.type, description: "", fields: [] };
          const c = a.config || {};
          const target = targets[c.target];
          return (
            <div key={a.id || `n${i}`} className={`card card-pad act ${a.enabled ? "" : "off"}`}>
              <div className="row">
                <div className="flex-1" id={a.type}><b>{a.type === "custom_http" ? c.name || "Custom API action" : t.label}</b><div className="hint mt-0.5 mb-0">{t.description}</div></div>
                <label className="switch"><input type="checkbox" checked={a.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} /><div><b>{a.enabled ? "On" : "Off"}</b></div></label>
                <button className="btn ghost sm danger" aria-label="Remove action" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>{ICON.trash}</button>
              </div>
              <div className="act-body mt-3.5">
                {a.type === "custom_http" ? <>{customHttp(i, c)}<button className="btn sm" type="button" disabled={!c.url} onClick={() => tryAction(agent.id, a)}>Try it</button></> : a.type === "google_calendar" ? <CalendarConfig c={c} set={(k, v) => cfg(i, k, v)} agentId={agent.id} onAccounts={hub.data} /> : (
                  <>
                    <div className="grid-2 even">
                      {t.fields.map((k: string) => field(i, k, c))}
                      {a.type === "escalate" ? (target?.fields || []).map(([k, l, kind]: [string, string, string]) => (
                        <Field key={k} label={l}><input className="input" type={kind === "secret" ? "password" : undefined} autoComplete={kind === "secret" ? "off" : undefined} value={c[k] || ""} onChange={(e) => cfg(i, k, e.target.value)} /></Field>
                      )) : null}
                    </div>
                    {a.type === "escalate" && target?.note ? <p className="hint">{target.note}</p> : null}
                  </>
                )}
              </div>
            </div>
          );
        }) : <div className="card"><div className="empty">No actions yet.</div></div>}
      </div>
      <div className="row sticky-save"><span className="hint">Secrets are stored on your server and shown masked.</span><span className="spacer" /><button className="btn primary" id="saveA" onClick={saveAll}>Save actions</button></div>
    </>
  );
}
