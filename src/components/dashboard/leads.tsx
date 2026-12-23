"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CHANNEL_LABEL, ago, api, download, onLive } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { useCallDialog } from "./inbox";
import { ICON, confirmDialog, fail, toast } from "./ui";

export function Leads() {
  const { agents } = useDash();
  const [agentId, setAgentId] = useState("");
  const { data: leads, error, reload } = useLoad(() => api<any[]>("GET", `/api/leads${agentId ? `?agentId=${agentId}` : ""}`), [agentId]);
  const callDialog = useCallDialog();
  useEffect(() => onLive((ev) => { if (ev === "lead") reload(); }), [reload]);
  if (error) return <PageError message={error} />;
  const list = leads || [];
  const csvUrl = `/api/leads?format=csv${agentId ? `&agentId=${agentId}` : ""}`;

  const del = async (id: string) => {
    if (!(await confirmDialog("Delete lead?", "This can't be undone.", "Delete"))) return;
    try { await api("DELETE", `/api/leads/${id}`); toast("Lead deleted"); reload(); } catch (e) { fail(e); }
  };

  return (
    <>
      <header className="top">
        <div className="top-row">
          <h1 className="display">Leads</h1><span className="pill">{list.length}</span><span className="spacer" />
          <select className="select sm max-w-55" id="lAgent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">All agents</option>
            {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <a className="btn sm" href={csvUrl} id="csv" onClick={(e) => { e.preventDefault(); download(csvUrl, "beyond-leads.csv").catch(fail); }}>Export CSV</a>
        </div>
      </header>
      <section className="page">
        {!leads ? null : list.length ? (
          <div className="card table-wrap">
            <table className="table">
              <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Company / notes</th><th>Agent</th><th>Channel</th><th>When</th><th /></tr></thead>
              <tbody>
                {list.map((l) => (
                  <tr key={l.id}>
                    <td><b>{l.name || "–"}</b></td>
                    <td>{l.email ? <a href={`mailto:${l.email}`}>{l.email}</a> : "–"}</td>
                    <td>{l.phone || "–"}</td>
                    <td className="clip">{[l.company, l.notes].filter(Boolean).join(" · ") || "–"}</td>
                    <td>{agents.find((a) => a.id === l.agentId)?.name || "–"}</td>
                    <td>{CHANNEL_LABEL[l.channel] || l.channel || ""}</td>
                    <td title={l.createdAt}>{ago(l.createdAt)}</td>
                    <td className="actions-cell">
                      {l.phone ? <button className="btn ghost sm" onClick={() => callDialog(l.agentId, l.phone, l.name)}>Call</button> : null}
                      {l.conversationId ? <Link className="btn ghost sm" href={`/app/inbox/${l.conversationId}`}>Chat</Link> : null}
                      <button className="btn ghost sm danger" aria-label="Delete lead" onClick={() => del(l.id)}>{ICON.trash}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="card"><div className="empty">No leads yet. Turn on the <b>Collect leads</b> action for an agent, and it will capture contact details when visitors show interest.</div></div>
        )}
      </section>
    </>
  );
}
