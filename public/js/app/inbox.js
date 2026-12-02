import { $, $$, api, state, esc, toast, fail, ago, onLive, can, markdown, memberName, CHANNEL_LABEL, STATUS_LABEL, modal } from "./core.js";
import { refreshBadges } from "./main.js";

const VIEWS = [
  ["active", "Needs a human", { status: "active" }],
  ["mine", "Assigned to me", { status: "active", assignee: "me" }],
  ["unassigned", "Unassigned", { status: "active", assignee: "unassigned" }],
  ["bot", "Handled by AI", { status: "bot" }],
  ["resolved", "Resolved", { status: "resolved" }],
  ["all", "All conversations", {}],
];
let view = "active", filters = { agentId: "", channel: "", tag: "", q: "" }, current = null, list = [], cleanup = null;

export async function renderInbox(main, convId) {
  cleanup?.();
  // Which helpdesk each agent hands off to (for the "Send to …" button).
  state.agentDetails = Object.fromEntries(await Promise.all(state.agents.map(async (a) => {
    try { const d = await api("GET", `/api/agents/${a.id}`); return [a.id, d.actions.find((x) => x.type === "escalate" && x.enabled)?.config || null]; } catch { return [a.id, null]; }
  })));
  main.innerHTML = `<div class="inbox">
    <aside class="inbox-views">
      <div class="eyebrow" style="padding:4px 10px 8px">Views</div>
      ${VIEWS.map(([k, l]) => `<button class="view ${k === view ? "on" : ""}" data-v="${k}">${l}<span class="ct" data-count="${k}"></span></button>`).join("")}
      <div class="eyebrow" style="padding:16px 10px 8px">Filter</div>
      <div class="stack" style="gap:8px;padding:0 6px">
        <select class="select sm" id="fAgent"><option value="">All agents</option>${state.agents.map((a) => `<option value="${a.id}" ${filters.agentId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <select class="select sm" id="fChannel"><option value="">All channels</option>${Object.entries(CHANNEL_LABEL).map(([k, l]) => `<option value="${k}" ${filters.channel === k ? "selected" : ""}>${l}</option>`).join("")}</select>
        <select class="select sm" id="fTag"><option value="">Any tag</option>${state.me.workspace.tags.map((t) => `<option ${filters.tag === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
      </div>
    </aside>
    <section class="inbox-list"><div class="inbox-search"><input class="input" id="q" placeholder="Search messages, emails…" value="${esc(filters.q)}"/></div><div id="list"></div></section>
    <section class="inbox-conv" id="conv"><div class="empty" style="margin-top:20vh">Select a conversation</div></section>
  </div>`;
  $$(".view").forEach((b) => (b.onclick = () => { view = b.dataset.v; $$(".view").forEach((x) => x.classList.toggle("on", x === b)); load(); }));
  $("#fAgent").onchange = (e) => { filters.agentId = e.target.value; load(); };
  $("#fChannel").onchange = (e) => { filters.channel = e.target.value; load(); };
  $("#fTag").onchange = (e) => { filters.tag = e.target.value; load(); };
  let qt; $("#q").oninput = (e) => { clearTimeout(qt); qt = setTimeout(() => { filters.q = e.target.value; load(); }, 250); };
  await load();
  if (convId) open(convId);
  cleanup = onLive((ev, d) => {
    if (ev === "conversation" || ev === "message") { loadSoon(); if (current && (d.id === current.id || d.conversationId === current.id)) refreshConv(); }
    if (ev === "note" && current && d.conversationId === current.id) refreshConv();
  });
}

let lt;
const loadSoon = () => { clearTimeout(lt); lt = setTimeout(load, 400); };

async function load() {
  const v = Object.fromEntries(VIEWS.map(([k, , f]) => [k, f]))[view];
  const params = new URLSearchParams({ ...v, ...Object.fromEntries(Object.entries(filters).filter(([, x]) => x)) });
  list = (await api("GET", `/api/conversations?${params}`)).filter((c) => filters.channel === "playground" || c.channel !== "playground" || view === "all");
  $("#list").innerHTML = list.length ? list.map((c) => `
    <button class="conv-item ${current?.id === c.id ? "on" : ""} ${c.unread ? "unread" : ""}" data-id="${c.id}">
      <div class="row" style="gap:8px"><span class="who">${esc(c.contact?.name || c.contact?.email || c.contact?.phone || "Visitor")}</span><span class="spacer"></span><span class="hint" style="margin:0">${ago(c.updatedAt)}</span></div>
      <div class="q">${esc(c.title)}</div>
      <div class="m"><span class="chip ch-${c.channel}">${CHANNEL_LABEL[c.channel] || c.channel}</span><span class="st st-${c.status}">${STATUS_LABEL[c.status] || c.status}</span>${c.priority === "high" ? '<span class="chip bad">High</span>' : ""}${c.tags.slice(0, 2).map((t) => `<span class="chip">${esc(t)}</span>`).join("")}${c.csat ? `<span class="chip">★ ${c.csat.score}</span>` : ""}${c.unread ? `<span class="dot-unread"></span>` : ""}</div>
    </button>`).join("") : `<div class="empty">Nothing here. ${view === "active" ? "No one is waiting for a human. 🎉" : ""}</div>`;
  $$(".conv-item").forEach((b) => (b.onclick = () => { history.replaceState(null, "", `#/inbox/${b.dataset.id}`); open(b.dataset.id); }));
}

async function open(id) {
  $$(".conv-item").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
  current = await api("GET", `/api/conversations/${id}`);
  if (current.unread) { api("POST", `/api/conversations/${id}/read`).then(() => refreshBadges()).catch(() => {}); }
  drawConv();
}
async function refreshConv() { if (!current) return; current = await api("GET", `/api/conversations/${current.id}`); drawConv(true); }

function drawConv(keepDraft) {
  const c = current;
  const draft = keepDraft ? $("#reply")?.value : "";
  const agentName = state.agents.find((a) => a.id === c.agentId)?.name || "Agent";
  const ws = state.me.workspace;
  const canReply = can("inbox.reply");
  const assignable = state.members.filter((m) => m.role !== "viewer");
  const ai = c.status === "bot";
  const timeline = [
    ...c.messages.map((m) => ({ kind: "msg", at: m.at, m })),
    ...c.notes.map((n) => ({ kind: "note", at: n.at, n })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  $("#conv").innerHTML = `
    <header class="conv-head">
      <div style="flex:1;min-width:0">
        <div class="conv-title">${esc(c.contact?.name || c.contact?.email || c.contact?.phone || "Visitor")} ${c.contact?.verified ? '<span class="chip ok" title="Identity verified by your website">verified</span>' : ""}</div>
        <div class="hint" style="margin:2px 0 0">${esc(agentName)} · ${CHANNEL_LABEL[c.channel] || c.channel} · started ${ago(c.createdAt)}${c.contact?.email ? ` · ${esc(c.contact.email)}` : ""}${c.contact?.phone ? ` · ${esc(c.contact.phone)}` : ""}</div>
      </div>
      ${canReply && c.contact?.phone ? `<button class="btn ghost sm" id="callBtn" title="Have the agent call this customer">Call</button>` : ""}
      ${canReply && helpdeskOf(c) ? `<button class="btn ghost sm" id="extBtn">Send to ${esc(helpdeskOf(c))}</button>` : ""}
      ${canReply ? (ai ? `<button class="btn sm" id="takeover">Take over</button>` : `<button class="btn ghost sm" id="handback" title="Let the AI answer again">Hand back to AI</button>`) : ""}
      ${canReply && c.status !== "resolved" ? `<button class="btn primary sm" id="resolve">Resolve</button>` : ""}
    </header>
    <div class="conv-meta">
      <label>Status <select class="select sm" id="mStatus" ${canReply ? "" : "disabled"}>${["bot", ...ws.statuses].map((s) => `<option value="${s}" ${c.status === s ? "selected" : ""}>${STATUS_LABEL[s] || s}</option>`).join("")}</select></label>
      <label>Assignee <select class="select sm" id="mAssignee" ${canReply ? "" : "disabled"}><option value="">Unassigned</option>${assignable.map((m) => `<option value="${m.userId}" ${c.assigneeId === m.userId ? "selected" : ""}>${esc(m.user?.name)}${m.online ? " ●" : ""}</option>`).join("")}</select></label>
      <label>Team <select class="select sm" id="mTeam" ${canReply ? "" : "disabled"}><option value="">None</option>${ws.teams.map((t) => `<option value="${t.id}" ${c.teamId === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select></label>
      <label>Priority <select class="select sm" id="mPriority" ${canReply ? "" : "disabled"}>${["low", "normal", "high"].map((p) => `<option ${c.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></label>
      <div class="tags">${ws.tags.map((t) => `<button class="tag ${c.tags.includes(t) ? "on" : ""}" data-tag="${esc(t)}" ${canReply ? "" : "disabled"}>${esc(t)}</button>`).join("")}</div>
    </div>
    ${c.handoff ? `<div class="handoff-note"><b>Handed off</b> by ${esc(c.handoff.by)} ${ago(c.handoff.at)} · ${esc(c.handoff.reason || "")}${c.handoff.summary ? `<div>${esc(c.handoff.summary)}</div>` : ""}${c.handoff.external ? `<div class="hint">Ticket in ${esc(state.catalog.helpdeskTargets[c.handoff.external.target]?.label || c.handoff.external.target)}: ${c.handoff.external.ok ? (c.handoff.external.url ? `<a href="${esc(c.handoff.external.url)}" target="_blank" rel="noopener">#${esc(String(c.handoff.external.id || "created"))} ↗</a>` : `#${esc(String(c.handoff.external.id || "created"))}`) : `<span class="error">failed: ${esc(c.handoff.external.error || "")}</span>`}</div>` : ""}</div>` : ""}
    <div class="transcript" id="tx">${timeline.map((t) => t.kind === "note"
      ? `<div class="t-note"><b>${esc(t.n.author)}</b> · internal note · ${ago(t.n.at)}<div>${esc(t.n.content)}</div></div>`
      : msg(t.m)).join("")}
      ${c.csat ? `<div class="t-system">Customer rated this conversation ${"★".repeat(c.csat.score)}${"☆".repeat(5 - c.csat.score)}${c.csat.comment ? ` · “${esc(c.csat.comment)}”` : ""}</div>` : ""}
    </div>
    ${canReply ? `<div class="composer-box">
      <div class="seg sm" id="mode"><button class="on" data-m="reply">Reply</button><button data-m="note">Internal note</button></div>
      <textarea class="textarea" id="reply" rows="3" placeholder="${ai ? "Replying takes over from the AI…" : "Write a reply…"}">${esc(draft || "")}</textarea>
      <div class="row wrap" style="gap:6px">
        <select class="select sm" id="macro" style="max-width:180px"><option value="">Insert macro…</option>${ws.macros.map((m) => `<option value="${m.id}">${esc(m.title)}</option>`).join("")}</select>
        <button class="btn ghost sm" data-assist="draft">✦ Draft reply</button><button class="btn ghost sm" data-assist="improve">✦ Improve</button><button class="btn ghost sm" data-assist="summary">✦ Summarize</button>
        <span class="spacer"></span>
        <button class="btn sm" id="sendResolve">Send &amp; resolve</button><button class="btn primary sm" id="send">Send</button>
      </div></div>` : ""}`;

  const tx = $("#tx"); tx.scrollTop = tx.scrollHeight;
  const put = (patch) => api("PUT", `/api/conversations/${c.id}`, patch).then(() => refreshConv()).catch(fail);
  if (!canReply) return;
  $("#mStatus").onchange = (e) => put({ status: e.target.value });
  $("#mAssignee").onchange = (e) => put({ assigneeId: e.target.value || null });
  $("#mTeam").onchange = (e) => put({ teamId: e.target.value || null });
  $("#mPriority").onchange = (e) => put({ priority: e.target.value });
  $$(".tag").forEach((b) => (b.onclick = () => put({ tags: c.tags.includes(b.dataset.tag) ? c.tags.filter((t) => t !== b.dataset.tag) : [...c.tags, b.dataset.tag] })));
  $("#callBtn")?.addEventListener("click", () => callDialog(c.agentId, c.contact.phone, c.contact.name));
  $("#extBtn")?.addEventListener("click", async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { const r = await api("POST", `/api/conversations/${c.id}/external-ticket`); toast(`Ticket created${r.id ? ` (#${r.id})` : ""}`); refreshConv(); } catch (err) { fail(err); b.disabled = false; }
  });
  $("#takeover")?.addEventListener("click", () => api("POST", `/api/conversations/${c.id}/takeover`).then(() => { refreshConv(); toast("You're in. The AI is paused for this conversation."); }).catch(fail));
  $("#handback")?.addEventListener("click", () => api("POST", `/api/conversations/${c.id}/handback`).then(() => { refreshConv(); toast("Handed back to the AI"); }).catch(fail));
  $("#resolve")?.addEventListener("click", () => put({ status: "resolved" }).then(() => toast("Resolved")));
  let mode = "reply";
  $("#mode").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; $$("#mode button").forEach((x) => x.classList.toggle("on", x === b)); $("#reply").placeholder = mode === "note" ? "Only your team sees notes…" : "Write a reply…"; $(".composer-box").classList.toggle("note", mode === "note"); };
  $("#macro").onchange = (e) => { const m = ws.macros.find((x) => x.id === e.target.value); if (m) { const r = $("#reply"); r.value = (r.value ? r.value + "\n" : "") + m.body; r.focus(); } e.target.value = ""; };
  $$("[data-assist]").forEach((b) => (b.onclick = async () => {
    const kind = b.dataset.assist;
    const label = b.textContent; b.disabled = true; b.innerHTML = '<span class="spin"></span>';
    try {
      const { text } = await api("POST", `/api/conversations/${c.id}/assist`, { kind, text: $("#reply").value });
      if (kind === "summary") modal({ title: "Summary", body: markdown(text) });
      else $("#reply").value = text;
    } catch (e) { fail(e); } finally { b.disabled = false; b.textContent = label; }
  }));
  const send = async (resolve) => {
    const content = $("#reply").value.trim();
    if (!content) return;
    try {
      if (mode === "note") await api("POST", `/api/conversations/${c.id}/notes`, { content });
      else await api("POST", `/api/conversations/${c.id}/reply`, { content, resolve });
      $("#reply").value = "";
      refreshConv();
    } catch (e) { fail(e); }
  };
  $("#send").onclick = () => send(false);
  $("#sendResolve").onclick = () => send(true);
  $("#reply").onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(false); };
  $$("[data-trace]").forEach((b) => (b.onclick = () => b.nextElementSibling.toggleAttribute("hidden")));
}

function helpdeskOf(c) {
  const act = (state.agentDetails?.[c.agentId] || null);
  const t = act?.target;
  return t && t !== "inbox" ? state.catalog.helpdeskTargets[t]?.label : null;
}

export function callDialog(agentId, phone = "", name = "") {
  modal({
    title: "Have the agent call",
    body: `<div class="stack">
      <div><label class="label">Agent</label><select class="select" id="cAgent">${state.agents.map((a) => `<option value="${a.id}" ${a.id === agentId ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></div>
      <div><label class="label">Phone number</label><input class="input" id="cTo" value="${esc(phone)}" placeholder="+14155550123"/><div class="hint">International format.</div></div>
      <div><label class="label">Purpose of the call</label><textarea class="textarea" id="cPurpose" rows="3" placeholder="Follow up on their refund request and confirm it arrived"></textarea><div class="hint">The agent introduces itself, explains this and handles the conversation. It can transfer to your team.</div></div></div>`,
    actions: [{ label: "Cancel" }, { label: "Start call", kind: "primary", run: async (el) => {
      const r = await api("POST", `/api/agents/${$("#cAgent", el).value}/calls`, { to: $("#cTo", el).value.trim(), purpose: $("#cPurpose", el).value.trim(), name });
      toast("Calling… follow it live in the inbox");
      location.hash = `#/inbox/${r.conversationId}`;
    } }],
  });
}

function msg(m) {
  if (m.role === "system") return `<div class="t-system">${esc(m.content)}</div>`;
  const who = m.role === "user" ? "Customer" : m.role === "human" ? esc(m.author?.name || "Teammate") : "AI";
  const t = m.trace;
  return `<div class="t-msg ${m.role}">
    <div class="b">${m.role === "user" ? esc(m.content).replace(/\n/g, "<br>") : markdown(m.content)}
      ${(m.ui || []).map((u) => `<div class="ui-summary">▣ ${esc(u.type)}${u.title ? `: ${esc(u.title)}` : ""}</div>`).join("")}</div>
    <div class="f"><span>${who} · ${new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
      ${m.sources?.length ? `<span>Sources: ${m.sources.map((s) => esc(s.title)).join(", ")}</span>` : m.role === "assistant" ? "<span>No matching knowledge</span>" : ""}
      ${m.rating ? `<span>${m.rating === "up" ? "👍" : "👎"}</span>` : ""}
      ${t ? `<button class="linkish" data-trace>trace</button><div class="trace-pop" hidden>${esc(t.provider || "")} ${esc(t.model || "")} · ${t.ms ? (t.ms / 1000).toFixed(1) + "s" : ""}${(t.tools || []).map((x) => `<div>▸ <b>${esc(x.tool)}</b> ${esc(JSON.stringify(x.args || {})).slice(0, 140)} → ${esc(String(x.result)).slice(0, 200)}</div>`).join("")}${t.error ? `<div class="error">${esc(t.error)}</div>` : ""}</div>` : ""}
    </div></div>`;
}
