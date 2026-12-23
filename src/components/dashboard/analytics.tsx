"use client";
import Link from "next/link";
import { useState } from "react";
import { CHANNEL_LABEL, api, fmt, minutes, pct } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { fail, toast } from "./ui";

function Bars({ data, labels = {} }: { data: Record<string, number>; labels?: Record<string, string> }) {
  const entries = Object.entries(data || {}).sort((a, b) => b[1] - a[1]);
  const top = Math.max(1, ...entries.map((e) => e[1]));
  if (!entries.length) return <div className="hint">No data yet.</div>;
  return (
    <ul className="hbars">
      {entries.slice(0, 8).map(([k, v]) => (
        <li key={k}><span className="lbl">{labels[k] || k}</span><span className="bar"><i style={{ width: `${(v / top) * 100}%` }} /></span><span className="num">{v}</span></li>
      ))}
    </ul>
  );
}

export function Analytics() {
  const { agents } = useDash();
  const [agentId, setAgentId] = useState("");
  const [days, setDays] = useState(30);
  const [classifying, setClassifying] = useState(false);
  const q = `days=${days}${agentId ? `&agentId=${agentId}` : ""}`;
  const { data, error, reload } = useLoad(() => Promise.all([api("GET", `/api/analytics?${q}`), api<any[]>("GET", `/api/analytics/gaps?${q}`)]), [q]);

  const classify = async () => {
    setClassifying(true);
    try {
      const r = await api("POST", `/api/analytics/classify${agentId ? `?agentId=${agentId}` : ""}`);
      toast(`Labelled ${r.classified} conversations`);
      await reload();
    } catch (e) { fail(e); }
    setClassifying(false);
  };

  const header = (
    <header className="top">
      <div className="top-row">
        <h1 className="display">Analytics</h1><span className="spacer" />
        <select className="select sm max-w-55" id="aAgent" value={agentId} onChange={(e) => setAgentId(e.target.value)}>
          <option value="">All agents</option>
          {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <div className="seg sm" id="aDays">
          {[7, 30, 90].map((d) => <button key={d} className={d === days ? "on" : ""} onClick={() => setDays(d)}>{d}d</button>)}
        </div>
      </div>
    </header>
  );
  if (error) return <>{header}<PageError message={error} /></>;
  if (!data) return header;
  const [m, gaps] = data;
  const max = Math.max(1, ...m.byDay.map((d: any) => d.conversations));
  const csatAvg = m.csat.average;

  return (
    <>
      {header}
      <section className="page">
        <div className="kpis five">
          <div className="card kpi"><div className="v">{fmt(m.conversations)}</div><div className="l">Conversations</div></div>
          <div className="card kpi"><div className="v">{pct(m.aiResolutionRate)}</div><div className="l">Resolved by AI</div></div>
          <div className="card kpi"><div className="v">{fmt(m.escalated)}</div><div className="l">Handed to humans</div></div>
          <div className="card kpi"><div className="v">{csatAvg ? <>{csatAvg.toFixed(1)}<small>/5</small></> : "–"}</div><div className="l">CSAT ({m.csat.count} ratings)</div></div>
          <div className="card kpi"><div className="v">{fmt(m.leads)}</div><div className="l">Leads captured</div></div>
        </div>
        <div className="grid-2 even">
          <div className="card card-pad">
            <h2>Conversations per day</h2>
            <div className="chart">
              {m.byDay.slice(-Math.min(days, 30)).map((d: any) => (
                <div key={d.day} className="bar" title={`${d.day}: ${d.conversations} conversations, ${d.escalated} handed off`}>
                  <i style={{ height: `${(d.conversations / max) * 100}%` }}><em style={{ height: `${d.conversations ? (d.escalated / d.conversations) * 100 : 0}%` }} /></i>
                  <span>{+d.day.slice(8)}</span>
                </div>
              ))}
            </div>
            <div className="legend"><span><i className="lg a" />Conversations</span><span><i className="lg b" />Handed to humans</span></div>
          </div>
          <div className="card card-pad">
            <h2>Team performance</h2>
            <div className="stats-grid">
              <div><span className="eyebrow">First response</span><b>{minutes(m.firstResponseMinutes)}</b></div>
              <div><span className="eyebrow">Time to resolve</span><b>{minutes(m.resolutionMinutes)}</b></div>
              <div><span className="eyebrow">AI reply time</span><b>{m.aiLatencyMs ? (m.aiLatencyMs / 1000).toFixed(1) + "s" : "–"}</b></div>
              <div><span className="eyebrow">Waiting now</span><b>{fmt(m.open)}</b></div>
              <div><span className="eyebrow">Helpful / not</span><b>{m.thumbs.up} / {m.thumbs.down}</b></div>
              <div><span className="eyebrow">No-knowledge answers</span><b>{fmt(m.unanswered)}</b></div>
            </div>
            <div className="eyebrow mt-4 mb-1.5">CSAT distribution</div>
            <Bars data={Object.fromEntries(m.csat.distribution.map((v: number, i: number) => [`${i + 1}★`, v]).reverse())} />
          </div>
          <div className="card card-pad">
            <div className="row">
              <h2 className="flex-1">Topics</h2>
              <button className="btn sm" id="classify" disabled={classifying} onClick={classify}>
                {classifying ? <><span className="spin" /> Analysing…</> : m.classified < m.conversations ? `Analyse ${m.conversations - m.classified} new` : "Re-check"}
              </button>
            </div>
            <p className="sub mb-2.5">What customers talk about, labelled by AI.</p>
            <Bars data={m.topics} />
            <div className="eyebrow mt-3.5 mb-1.5">Sentiment</div>
            <Bars data={m.sentiment} />
          </div>
          <div className="card card-pad">
            <h2>Channels</h2><Bars data={m.byChannel} labels={CHANNEL_LABEL} />
            <div className="eyebrow mt-3.5 mb-1.5">Actions used</div><Bars data={m.actions} />
          </div>
        </div>
        <div className="card card-pad mt-4">
          <div className="row"><h2 className="flex-1">Knowledge gaps</h2><Link className="btn sm" href="/app/backstage">Ask Backstage to fix these →</Link></div>
          <p className="sub">Questions the agent couldn&apos;t answer from knowledge, rated down, or escalated.</p>
          {gaps.length ? (
            <ul className="list-q">
              {gaps.slice(0, 12).map((g, i) => <li key={i}><Link href={`/app/inbox/${g.conversationId}`}>{g.question}</Link><span className="pill">{g.reason}</span></li>)}
            </ul>
          ) : <div className="hint">No gaps found. Nice.</div>}
        </div>
      </section>
    </>
  );
}
