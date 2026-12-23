"use client";
// Promises: what the AI and the team told customers they would do, and whether it happened.
import Link from "next/link";
import { useEffect, useState } from "react";
import { CHANNEL_LABEL, api, onLive, pct, readForm } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { Field, Input, Toggle, fail, modal, toast } from "./ui";

export type PromiseItem = { id: string; what: string; quote: string; dueAt: string; status: string; madeBy: string; authorName?: string; ownerId?: string; conversationId: string; messageId: string; customer?: string; channel?: string; resolvedAt?: string; resolution?: string; remindedAt?: string; customerUpdatedAt?: string; createdAt: string };

function span(ms: number) {
  const m = Math.round(Math.abs(ms) / 60_000);
  return m < 60 ? `${Math.max(1, m)}m` : m < 48 * 60 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
}
export function dueLabel(p: Pick<PromiseItem, "dueAt" | "status" | "resolvedAt">) {
  if (p.status === "kept") return p.resolvedAt && p.resolvedAt > p.dueAt ? "Kept late" : "Kept";
  if (p.status === "dismissed") return "Dismissed";
  const ms = new Date(p.dueAt).getTime() - Date.now();
  return ms < 0 ? `${span(ms)} overdue` : `Due in ${span(ms)}`;
}
/** Worth showing on top of the conversation: still owed, or kept within the last day. */
export const isCurrent = (p: PromiseItem) => ["open", "broken"].includes(p.status) || (p.status === "kept" && Date.now() - new Date(p.resolvedAt || 0).getTime() < 864e5);
export const promiseTone = (p: PromiseItem) => (p.status === "kept" ? "kept" : p.status === "dismissed" ? "" : p.status === "broken" || new Date(p.dueAt).getTime() < Date.now() ? "late" : new Date(p.dueAt).getTime() - Date.now() < 864e5 ? "soon" : "");

const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
export const putPromise = (id: string, body: Record<string, unknown>) => api<PromiseItem>("PUT", `/api/promises/${id}`, body);

export function moveDialog(p: PromiseItem, done: () => void) {
  const start = new Date(Math.max(Date.now(), new Date(p.dueAt).getTime()) + 864e5);
  modal({
    title: "Change the deadline",
    body: <Field label="New deadline" hint="Tell the customer too: this only changes when your team is reminded."><Input k="due" type="datetime-local" value={localInput(start)} min={localInput(new Date())} /></Field>,
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", run: async (el) => { const { due } = readForm(el); if (!due) throw new Error("Pick a date and time."); await putPromise(p.id, { dueAt: new Date(due).toISOString() }); toast("Deadline changed"); done(); } }],
  });
}

const TABS: [string, string][] = [["open", "Open"], ["broken", "Overdue"], ["kept", "Kept"], ["dismissed", "Dismissed"]];

export function Promises() {
  const { can, refreshMe } = useDash();
  const [tab, setTab] = useState("open");
  const { data, error, reload } = useLoad(() => api("GET", `/api/promises?status=${tab}`), [tab], { keep: true });
  useEffect(() => { const off = onLive((ev) => { if (ev === "promise") reload(); }); const t = setInterval(reload, 60_000); return () => { off(); clearInterval(t); }; }, [reload]);
  if (error) return <PageError message={error} />;
  const s = data?.stats;
  const list: PromiseItem[] = data?.promises || [];
  const edit = can("inbox.reply");
  const act = (p: PromiseItem, body: Record<string, unknown>, msg: string) => putPromise(p.id, body).then(() => { toast(msg); reload(); }).catch(fail);

  const settings = () => modal({
    title: "Promise settings",
    body: (
      <div className="stack">
        <Toggle k="enabled" checked={data.settings.enabled} title="Track promises" sub="Notice commitments in replies from the AI and your team." />
        <Field label="Remind the owner this many minutes before the deadline"><Input k="remindMinutes" type="number" min={5} max={1440} value={String(data.settings.remindMinutes)} /></Field>
        <Toggle k="showCustomer" checked={data.settings.showCustomer} title="Show promises to customers" sub="A small “due by” note under the message in website chat, ticked off when it's done." />
        <Toggle k="updateCustomer" checked={data.settings.updateCustomer} title="Tell the customer when a deadline is missed" sub="Sends one honest update on the channel they used. A person still has to follow up." />
      </div>
    ),
    actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", run: async (el) => { await api("PUT", "/api/workspace", { promiseSettings: readForm(el) }); await refreshMe(); await reload(); toast("Saved"); } }],
  });

  return (
    <>
      <header className="top"><div className="top-row">
        <h1 className="display">Promises</h1><span className="spacer" />
        {can("settings.manage") && data ? <button className="btn sm" id="promiseSettings" onClick={settings}>Settings</button> : null}
      </div></header>
      <section className="page">
        <p className="sub max-w-170">When the AI or a teammate tells a customer “we&apos;ll refund you by Friday”, Beyond writes it down, reminds the owner, and doesn&apos;t let it slip.</p>
        {s ? (
          <div className="kpis flush">
            <div className="card kpi row"><Ring value={s.keptRate} /><div><div className="v">{pct(s.keptRate)}</div><div className="l">Kept on time, 30 days</div></div></div>
            <div className="card kpi"><div className="v">{s.open}</div><div className="l">Open</div></div>
            <div className="card kpi"><div className="v">{s.dueSoon}</div><div className="l">Due in the next 24 hours</div></div>
            <div className="card kpi"><div className="v">{s.overdue}</div><div className="l">Overdue</div></div>
          </div>
        ) : null}
        <div className="seg mb-3.5" id="promiseTabs">{TABS.map(([k, l]) => <button key={k} className={k === tab ? "on" : ""} onClick={() => setTab(k)}>{l}{k === "broken" && s?.overdue ? ` ${s.overdue}` : k === "open" && s?.open ? ` ${s.open}` : ""}</button>)}</div>
        {data ? (
          <div className="card">
            {list.length ? list.map((p) => (
              <div key={p.id} className={`promise ${promiseTone(p)}`}>
                <div className="due"><b>{dueLabel(p)}</b><span>{new Date(p.dueAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span></div>
                <div className="min-w-0">
                  <div className="what">{p.what}</div>
                  <div className="quote">“{p.quote}”</div>
                  <div className="m">
                    <Link href={`/app/inbox/${p.conversationId}`}>{p.customer || "Visitor"}</Link><span>{CHANNEL_LABEL[p.channel || ""] || p.channel}</span>
                    <span>Said by {p.madeBy === "ai" ? "AI" : p.authorName || "a teammate"}</span>
                    {["open", "broken"].includes(p.status) ? (
                      <select className="select sm" aria-label="Owner" disabled={!edit} value={p.ownerId || ""} onChange={(e) => act(p, { ownerId: e.target.value || null }, "Owner changed")}>
                        <option value="">No owner</option>{data.members.map((m: any) => <option key={m.id} value={m.id}>{m.name}</option>)}
                      </select>
                    ) : p.resolution ? <span>{p.resolution}</span> : null}
                    {p.customerUpdatedAt ? <span className="pill">Customer updated</span> : p.remindedAt && p.status === "open" ? <span className="pill">Owner reminded</span> : null}
                  </div>
                </div>
                {edit ? (["open", "broken"].includes(p.status) ? (
                  <div className="row gap-1.5">
                    <button className="btn ghost sm" onClick={() => act(p, { status: "dismissed" }, "Dismissed")}>Dismiss</button>
                    <button className="btn sm" onClick={() => moveDialog(p, reload)}>Move</button>
                    <button className="btn primary sm" onClick={() => act(p, { status: "kept" }, "Marked as kept")}>Mark kept</button>
                  </div>
                ) : <button className="btn ghost sm" onClick={() => act(p, { status: "open" }, "Reopened")}>Reopen</button>) : null}
              </div>
            )) : <div className="empty">{tab === "open" ? "No open promises. They appear by themselves when someone tells a customer what will happen and when." : tab === "broken" ? "Nothing overdue. Every deadline has been met." : "Nothing here yet."}</div>}
          </div>
        ) : null}
      </section>
    </>
  );
}

function Ring({ value }: { value: number | null }) {
  const c = 2 * Math.PI * 28;
  return <svg className="kept-ring" viewBox="0 0 64 64" aria-hidden="true"><circle className="track" cx="32" cy="32" r="28" />{value ? <circle className="arc" cx="32" cy="32" r="28" strokeDasharray={c} strokeDashoffset={c * (1 - value)} /> : null}</svg>;
}
