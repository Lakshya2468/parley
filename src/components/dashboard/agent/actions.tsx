"use client";
import { useEffect, useRef, useState } from "react";
import { useDash } from "../context";
import { Field, ICON, fail } from "../ui";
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
      const opts: [string, string][] = [["inbox", "Parley inbox only"], ...Object.entries(targets).map(([t, d]) => [t, `${d.label} (+ Parley inbox)`] as [string, string])];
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
                <div className="flex-1"><b>{a.type === "custom_http" ? c.name || "Custom API action" : t.label}</b><div className="hint mt-0.5 mb-0">{t.description}</div></div>
                <label className="switch"><input type="checkbox" checked={a.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} /><div><b>{a.enabled ? "On" : "Off"}</b></div></label>
                <button className="btn ghost sm danger" aria-label="Remove action" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>{ICON.trash}</button>
              </div>
              <div className="act-body mt-3.5">
                {a.type === "custom_http" ? customHttp(i, c) : (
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
