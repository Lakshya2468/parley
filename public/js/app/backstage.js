import { $, $$, api, state, esc, fail, toast, ago, stream, markdown, can, confirmDialog } from "./core.js";
import { refreshBadges } from "./main.js";

const thread = []; // kept for the session
const PROMPTS = ["Why are customers being handed to humans this week?", "What are the top 5 things customers asked about, and how well did we answer?", "Find questions the agent couldn't answer and propose Q&As to fix them.", "Is there a recurring task that should become a procedure?"];
const TOOL_LABEL = { list_agents: "Looking at agents", get_metrics: "Reading metrics", search_conversations: "Searching conversations", read_conversation: "Reading a conversation", list_knowledge_gaps: "Finding knowledge gaps", read_agent_config: "Reading agent setup", propose_change: "Drafting a suggestion" };

export async function renderBackstage(main) {
  main.innerHTML = `
    <header class="top"><div class="top-row"><h1 class="serif">Backstage</h1><span class="hint" style="margin:0">Your AI analyst: it reads every conversation and proposes improvements you review.</span></div>
      <nav class="tabs"><a class="tab active" href="#/backstage" id="tAsk">Ask</a><a class="tab" href="#/backstage" id="tSug">Suggestions</a></nav></header>
    <section class="page" id="bs"></section>`;
  const ask = () => { $("#tAsk").classList.add("active"); $("#tSug").classList.remove("active"); drawChat(); };
  const sug = () => { $("#tSug").classList.add("active"); $("#tAsk").classList.remove("active"); drawSuggestions(); };
  $("#tAsk").onclick = (e) => { e.preventDefault(); ask(); };
  $("#tSug").onclick = (e) => { e.preventDefault(); sug(); };
  ask();
}

function drawChat() {
  const bs = $("#bs");
  if (!state.me.ai.live) { bs.innerHTML = `<div class="card card-pad note-warn">Backstage needs an AI provider. Add a Gemini or Claude key to <code>parley/.env</code> and restart.</div>`; return; }
  bs.innerHTML = `<div class="bs-chat">
    <div class="bs-log" id="log">${thread.length ? thread.map(bubble).join("") : `<div class="bs-empty"><div class="bs-spark">✦</div><h2 class="serif">Ask anything about your customers</h2><div class="bs-prompts">${PROMPTS.map((p) => `<button class="starter">${esc(p)}</button>`).join("")}</div></div>`}</div>
    <form class="bs-composer" id="f"><textarea class="textarea" id="q" rows="2" placeholder="Ask in plain English…"></textarea><button class="btn accent" id="go">Ask</button></form>
  </div>`;
  const log = $("#log"); log.scrollTop = log.scrollHeight;
  $$(".bs-prompts .starter").forEach((b) => (b.onclick = () => send(b.textContent)));
  $("#f").onsubmit = (e) => { e.preventDefault(); send($("#q").value.trim()); };
  $("#q").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send($("#q").value.trim()); } };
}

const bubble = (m) => `<div class="bs-msg ${m.role}">${m.role === "user" ? esc(m.content) : markdown(m.content)}${m.tools?.length ? `<div class="bs-tools">${m.tools.map((t) => esc(TOOL_LABEL[t] || t)).join(" · ")}</div>` : ""}</div>`;

let busy = false;
async function send(text) {
  if (!text || busy) return;
  busy = true;
  thread.push({ role: "user", content: text });
  const reply = { role: "assistant", content: "", tools: [] };
  thread.push(reply);
  drawChat();
  const log = $("#log");
  const live = log.lastElementChild;
  live.innerHTML = '<span class="typing"><i></i><i></i><i></i></span><div class="bs-tools" id="tl"></div>';
  try {
    await stream("/api/backstage/chat", { messages: thread.slice(0, -1).map(({ role, content }) => ({ role, content })) }, (ev, d) => {
      if (ev === "tool") { reply.tools.push(d.name); $("#tl", live).textContent = TOOL_LABEL[d.name] || d.name; }
      if (ev === "delta") { reply.content += d.text; live.innerHTML = markdown(reply.content) + `<div class="bs-tools">${reply.tools.map((t) => esc(TOOL_LABEL[t] || t)).join(" · ")}</div>`; log.scrollTop = log.scrollHeight; }
      if (ev === "error") throw new Error(d.message);
    });
    if (reply.tools.includes("propose_change")) { refreshBadges(); toast("New suggestion ready to review"); }
  } catch (e) { reply.content ||= `_Couldn't finish: ${e.message}_`; fail(e); }
  busy = false;
  drawChat();
}

async function drawSuggestions() {
  const bs = $("#bs");
  const list = await api("GET", "/api/suggestions");
  const pending = list.filter((s) => s.status === "pending");
  const done = list.filter((s) => s.status !== "pending").slice(0, 20);
  const agentName = (id) => state.agents.find((a) => a.id === id)?.name || "Agent";
  const body = (s) => s.kind === "qa" ? `<div class="sug-body"><div><span class="eyebrow">Question</span>${esc(s.payload.question)}</div><div><span class="eyebrow">Answer</span>${esc(s.payload.answer)}</div></div>`
    : s.kind === "procedure" ? `<div class="sug-body"><div><span class="eyebrow">Procedure</span><b>${esc(s.payload.name)}</b> · when ${esc(s.payload.trigger)}</div><pre class="preview-text">${esc(s.payload.steps)}</pre></div>`
    : `<div class="sug-body"><span class="eyebrow">New instructions</span><pre class="preview-text">${esc(s.payload.instructions)}</pre></div>`;
  bs.innerHTML = `
    <div class="row" style="margin-bottom:14px"><p class="sub" style="margin:0;flex:1">Nothing changes until you approve it. Test a suggestion against the agent's test suite first, and every applied change can be rolled back from the agent's Versions tab.</p>
      ${can("agents.manage") ? `<button class="btn sm" id="auditNow">Run an audit now</button>` : ""}</div>
    <div class="stack">${pending.map((s) => `<div class="card card-pad sug" data-id="${s.id}">
      <div class="row"><span class="pill">${esc(s.kind === "qa" ? "Q&A" : s.kind)}</span><b style="flex:1">${esc(s.title)}</b><span class="hint" style="margin:0">${esc(agentName(s.agentId))} · ${s.source === "audit" ? "scheduled audit" : "Backstage"} · ${ago(s.createdAt)}</span></div>
      <p class="hint">${esc(s.rationale)}</p>${body(s)}
      ${s.test ? `<div class="sug-test">Tests: <b>${s.test.before.passed}/${s.test.before.total}</b> now → <b>${s.test.after.passed}/${s.test.after.total}</b> with this change${s.test.after.passed < s.test.before.passed ? ' <span class="error">· makes things worse</span>' : ""}</div>` : ""}
      ${can("agents.manage") ? `<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn ghost sm" data-reject>Dismiss</button><button class="btn sm" data-test>Test it</button><button class="btn primary sm" data-apply>Approve &amp; apply</button></div>` : ""}
    </div>`).join("") || `<div class="card"><div class="empty">No pending suggestions. Ask Backstage to look for improvements, or run an audit.</div></div>`}</div>
    ${done.length ? `<h2 class="section-title" style="margin-top:26px">History</h2><div class="card">${done.map((s) => `<div class="source"><div class="grow"><div class="t">${esc(s.title)}</div><div class="d">${esc(agentName(s.agentId))} · ${ago(s.appliedAt || s.rejectedAt || s.createdAt)}</div></div><span class="pill ${s.status === "applied" ? "ok" : ""}">${s.status}</span></div>`).join("")}</div>` : ""}`;
  $("#auditNow")?.addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true; b.innerHTML = '<span class="spin"></span> Auditing…';
    try { const r = await api("POST", "/api/backstage/audit"); toast(r.suggestions ? `${r.suggestions} new suggestion(s)` : "No new suggestions: not enough unanswered questions this week"); drawSuggestions(); refreshBadges(); } catch (err) { fail(err); b.disabled = false; }
  });
  bs.querySelectorAll(".sug").forEach((card) => {
    const id = card.dataset.id;
    const act = (sel, fn) => card.querySelector(sel)?.addEventListener("click", async (e) => { const b = e.currentTarget; const t = b.textContent; b.disabled = true; b.innerHTML = '<span class="spin"></span>'; try { await fn(); } catch (err) { fail(err); } b.disabled = false; b.textContent = t; });
    act("[data-test]", async () => { await api("POST", `/api/suggestions/${id}/test`); toast("Tested against the suite"); drawSuggestions(); });
    act("[data-apply]", async () => { if (!(await confirmDialog("Apply this change?", "It goes live immediately. You can roll back from the agent's Versions tab.", "Apply", "primary"))) return; await api("POST", `/api/suggestions/${id}/apply`); toast("Applied"); drawSuggestions(); refreshBadges(); });
    act("[data-reject]", async () => { await api("POST", `/api/suggestions/${id}/reject`); drawSuggestions(); refreshBadges(); });
  });
}
