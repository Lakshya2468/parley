"use client";
// /app: how support is going, what needs a person today, and what's left to set up.
import Link from "next/link";
import { ago, api, fmt, pct } from "./core";
import { useDash, useLoad } from "./context";
import { dueLabel } from "./promises";
import { useNewAgent } from "./shell";

const soft = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

export function Home() {
  const { me, agents, members, can } = useDash();
  const newAgent = useNewAgent();
  const { data } = useLoad(() => Promise.all([
    can("analytics.view") ? soft(api("GET", "/api/analytics?days=30"), null) : null,
    can("inbox.view") ? soft(api<any[]>("GET", "/api/conversations?status=active"), []) : [],
    can("inbox.view") ? soft(api("GET", "/api/promises?status=open"), null) : null,
    soft(api("GET", "/api/integrations"), null),
  ]), [me.workspace.id]);

  if (!agents.length) {
    return (
      <div className="hello">
        <h1 className="display">Build your first agent</h1>
        <p>Give it your docs and FAQs, choose how it looks, then put it to work on your site, WhatsApp, Instagram and more.</p>
        <button className="btn accent" id="helloNew" onClick={newAgent}>Create an agent</button>
      </div>
    );
  }
  const [m, waiting, promises, hub] = data || [null, null, null, null];
  const first = agents[0].id;
  const hour = new Date().getHours();
  const steps: [string, boolean, string][] = [
    ["Add knowledge to an agent", agents.some((a) => a.sourceCount > 0), `/app/agents/${first}/knowledge`],
    ["Connect a channel", !!hub?.channels.length, "/app/integrations"],
    ["Turn on an action", !!hub?.actions.length, `/app/agents/${first}/actions`],
    ["Have a first conversation", agents.some((a) => a.conversationCount > 0), `/app/agents/${first}/playground`],
    ["Invite a teammate", members.length > 1, "/app/settings/members"],
  ];
  const left = steps.filter(([, done]) => !done).length;

  return (
    <section className="page">
      <h1 className="display home-hi">Good {hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, {me.user.name.split(" ")[0]}</h1>
      <p className="sub">{me.workspace.name}, last 30 days</p>
      {m ? (
        <div className="kpis flush">
          <div className="card kpi"><div className="v">{fmt(m.conversations)}</div><div className="l">Conversations</div></div>
          <div className="card kpi"><div className="v">{pct(m.aiResolutionRate)}</div><div className="l">Resolved by AI</div></div>
          <div className="card kpi"><div className="v">{promises ? pct(promises.stats.keptRate) : "–"}</div><div className="l">Promises kept on time</div></div>
          <div className="card kpi"><div className="v">{m.csat.average ? <>{m.csat.average.toFixed(1)}<small>/5</small></> : "–"}</div><div className="l">Customer rating</div></div>
        </div>
      ) : null}
      <div className="home-grid">
        <div className="stack">
          {can("inbox.view") ? (
            <div className="card card-pad">
              <div className="row"><h2 className="flex-1">Waiting for a person</h2><Link className="btn sm" href="/app/inbox">Open inbox</Link></div>
              {waiting?.length ? waiting.slice(0, 5).map((c) => (
                <Link key={c.id} className="mini" href={`/app/inbox/${c.id}`}>
                  <span className="avatar-sm">{(c.contact?.name || "V")[0].toUpperCase()}</span>
                  <div className="grow"><div className="t">{c.title || "New conversation"}</div><div className="hint m-0">{c.contact?.name || c.contact?.email || "Visitor"} · {ago(c.updatedAt)}</div></div>
                  {c.priority === "high" ? <span className="pill bad">High</span> : null}
                </Link>
              )) : waiting ? <p className="sub m-0 mt-2">Nobody is waiting. The AI has it covered.</p> : null}
            </div>
          ) : null}
          {promises ? (
            <div className="card card-pad">
              <div className="row"><h2 className="flex-1">Promises due next</h2><Link className="btn sm" href="/app/promises">All promises</Link></div>
              {promises.promises.length ? promises.promises.slice(0, 5).map((p: any) => (
                <Link key={p.id} className="mini" href={`/app/inbox/${p.conversationId}`}>
                  <div className="grow"><div className="t">{p.what}</div><div className="hint m-0">{p.customer || "Visitor"} · promised by {p.madeBy === "ai" ? "AI" : p.authorName || "a teammate"}</div></div>
                  <span className="pill warn">{dueLabel(p)}</span>
                </Link>
              )) : <p className="sub m-0 mt-2">No open promises. When you or the AI tell a customer you&apos;ll do something, it shows up here.</p>}
            </div>
          ) : null}
        </div>
        <div className="stack">
          {data && left ? (
            <div className="card card-pad">
              <h2>Get set up</h2><p className="sub mb-2">{steps.length - left} of {steps.length} done</p>
              {steps.map(([label, done, href]) => (
                <Link key={label} className={`check ${done ? "done" : ""}`} href={href}>
                  <span className="tick"><svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.500l4.500 4.500L19 7.500" /></svg></span><b>{label}</b>
                </Link>
              ))}
            </div>
          ) : null}
          {hub?.bookings.length ? (
            <div className="card card-pad">
              <h2>Upcoming meetings</h2>
              {hub.bookings.slice(0, 4).map((b: any) => (
                <a key={b.id} className="mini" href={b.eventUrl || b.meetUrl || "#"} target="_blank" rel="noopener">
                  <div className="grow"><div className="t">{b.name || b.email}</div><div className="hint m-0">{b.title}</div></div>
                  <span className="hint m-0">{new Date(b.startAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}</span>
                </a>
              ))}
            </div>
          ) : null}
          <div className="card card-pad">
            <div className="row"><h2 className="flex-1">Agents</h2>{can("agents.manage") ? <button className="btn sm" onClick={newAgent}>New agent</button> : null}</div>
            {agents.slice(0, 6).map((a) => (
              <Link key={a.id} className="mini" href={`/app/agents/${a.id}/playground`}>
                <span className="swatch-lg" style={{ background: a.accent }} />
                <div className="grow"><div className="t">{a.name}</div></div><span className="hint m-0">{fmt(a.conversationCount)} conversations</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
