import { $, api, state, esc, fail, toast, fmt, pct, minutes, CHANNEL_LABEL } from "./core.js";

let agentId = "", days = 30;

export async function renderAnalytics(main) {
  const [m, gaps] = await Promise.all([
    api("GET", `/api/analytics?days=${days}${agentId ? `&agentId=${agentId}` : ""}`),
    api("GET", `/api/analytics/gaps?days=${days}${agentId ? `&agentId=${agentId}` : ""}`),
  ]);
  const max = Math.max(1, ...m.byDay.map((d) => d.conversations));
  const bars = (obj, labels = {}) => {
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    const top = Math.max(1, ...entries.map((e) => e[1]));
    return entries.length ? `<ul class="hbars">${entries.slice(0, 8).map(([k, v]) => `<li><span class="lbl">${esc(labels[k] || k)}</span><span class="bar"><i style="width:${(v / top) * 100}%"></i></span><span class="num">${v}</span></li>`).join("")}</ul>` : `<div class="hint">No data yet.</div>`;
  };
  const csatAvg = m.csat.average;
  main.innerHTML = `
    <header class="top"><div class="top-row"><h1 class="serif">Analytics</h1><span class="spacer"></span>
      <select class="select sm" id="aAgent" style="max-width:220px"><option value="">All agents</option>${state.agents.map((a) => `<option value="${a.id}" ${agentId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
      <div class="seg sm" id="aDays">${[7, 30, 90].map((d) => `<button data-d="${d}" class="${d === days ? "on" : ""}">${d}d</button>`).join("")}</div></div></header>
    <section class="page">
      <div class="kpis five">
        <div class="card kpi"><div class="v">${fmt(m.conversations)}</div><div class="l">Conversations</div></div>
        <div class="card kpi"><div class="v">${pct(m.aiResolutionRate)}</div><div class="l">Resolved by AI</div></div>
        <div class="card kpi"><div class="v">${fmt(m.escalated)}</div><div class="l">Handed to humans</div></div>
        <div class="card kpi"><div class="v">${csatAvg ? csatAvg.toFixed(1) + "<small>/5</small>" : "–"}</div><div class="l">CSAT (${m.csat.count} ratings)</div></div>
        <div class="card kpi"><div class="v">${fmt(m.leads)}</div><div class="l">Leads captured</div></div>
      </div>
      <div class="grid-2 even">
        <div class="card card-pad"><h2>Conversations per day</h2>
          <div class="chart">${m.byDay.slice(-Math.min(days, 30)).map((d) => `<div class="bar" title="${d.day}: ${d.conversations} conversations, ${d.escalated} handed off"><i style="height:${(d.conversations / max) * 100}%"><em style="height:${d.conversations ? (d.escalated / d.conversations) * 100 : 0}%"></em></i><span>${+d.day.slice(8)}</span></div>`).join("")}</div>
          <div class="legend"><span><i class="lg a"></i>Conversations</span><span><i class="lg b"></i>Handed to humans</span></div></div>
        <div class="card card-pad"><h2>Team performance</h2>
          <div class="stats-grid">
            <div><span class="eyebrow">First response</span><b>${minutes(m.firstResponseMinutes)}</b></div>
            <div><span class="eyebrow">Time to resolve</span><b>${minutes(m.resolutionMinutes)}</b></div>
            <div><span class="eyebrow">AI reply time</span><b>${m.aiLatencyMs ? (m.aiLatencyMs / 1000).toFixed(1) + "s" : "–"}</b></div>
            <div><span class="eyebrow">Waiting now</span><b>${fmt(m.open)}</b></div>
            <div><span class="eyebrow">👍 / 👎</span><b>${m.thumbs.up} / ${m.thumbs.down}</b></div>
            <div><span class="eyebrow">No-knowledge answers</span><b>${fmt(m.unanswered)}</b></div>
          </div>
          <div class="eyebrow" style="margin:16px 0 6px">CSAT distribution</div>
          ${bars(Object.fromEntries(m.csat.distribution.map((v, i) => [`${i + 1}★`, v]).reverse()))}
        </div>
        <div class="card card-pad"><div class="row"><h2 style="flex:1">Topics</h2><button class="btn sm" id="classify">${m.classified < m.conversations ? `Analyse ${m.conversations - m.classified} new` : "Re-check"}</button></div>
          <p class="sub" style="margin-bottom:10px">What customers talk about, labelled by AI.</p>${bars(m.topics)}
          <div class="eyebrow" style="margin:14px 0 6px">Sentiment</div>${bars(m.sentiment)}</div>
        <div class="card card-pad"><h2>Channels</h2>${bars(m.byChannel, CHANNEL_LABEL)}<div class="eyebrow" style="margin:14px 0 6px">Actions used</div>${bars(m.actions)}</div>
      </div>
      <div class="card card-pad" style="margin-top:16px"><div class="row"><h2 style="flex:1">Knowledge gaps</h2><a class="btn sm" href="#/backstage">Ask Backstage to fix these →</a></div>
        <p class="sub">Questions the agent couldn't answer from knowledge, rated down, or escalated.</p>
        ${gaps.length ? `<ul class="list-q">${gaps.slice(0, 12).map((g) => `<li><a href="#/inbox/${g.conversationId}">${esc(g.question)}</a><span class="pill">${esc(g.reason)}</span></li>`).join("")}</ul>` : '<div class="hint">No gaps found. Nice.</div>'}</div>
    </section>`;
  $("#aAgent").onchange = (e) => { agentId = e.target.value; renderAnalytics(main).catch(fail); };
  $("#aDays").onclick = (e) => { const b = e.target.closest("button"); if (b) { days = +b.dataset.d; renderAnalytics(main).catch(fail); } };
  $("#classify").onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spin"></span> Analysing…';
    try { const r = await api("POST", `/api/analytics/classify${agentId ? `?agentId=${agentId}` : ""}`); toast(`Labelled ${r.classified} conversations`); renderAnalytics(main); } catch (err) { fail(err); b.disabled = false; b.textContent = "Analyse"; }
  };
}
