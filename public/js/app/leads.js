import { $, api, state, esc, fail, toast, ago, ICON, confirmDialog, CHANNEL_LABEL, onLive } from "./core.js";
import { callDialog } from "./inbox.js";

let cleanup = null;
export async function renderLeads(main) {
  cleanup?.();
  let agentId = "";
  const draw = async () => {
    const leads = await api("GET", `/api/leads${agentId ? `?agentId=${agentId}` : ""}`);
    main.innerHTML = `<header class="top"><div class="top-row"><h1 class="serif">Leads</h1><span class="pill">${leads.length}</span><span class="spacer"></span>
        <select class="select sm" id="lAgent" style="max-width:220px"><option value="">All agents</option>${state.agents.map((a) => `<option value="${a.id}" ${agentId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
        <a class="btn sm" href="/api/leads?format=csv${agentId ? `&agentId=${agentId}` : ""}" id="csv">Export CSV</a></div></header>
      <section class="page">${leads.length ? `<div class="card table-wrap"><table class="table"><thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Company / notes</th><th>Agent</th><th>Channel</th><th>When</th><th></th></tr></thead><tbody>
        ${leads.map((l) => `<tr><td><b>${esc(l.name || "–")}</b></td><td>${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : "–"}</td><td>${esc(l.phone || "–")}</td><td class="clip">${esc([l.company, l.notes].filter(Boolean).join(" · ") || "–")}</td>
          <td>${esc(state.agents.find((a) => a.id === l.agentId)?.name || "–")}</td><td>${CHANNEL_LABEL[l.channel] || esc(l.channel || "")}</td><td title="${esc(l.createdAt)}">${ago(l.createdAt)}</td>
          <td class="actions-cell">${l.phone ? `<button class="btn ghost sm" data-call="${l.id}">Call</button>` : ""}<a class="btn ghost sm" href="#/inbox/${l.conversationId}">Chat</a><button class="btn ghost sm danger" data-del="${l.id}">${ICON.trash}</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div class="card"><div class="empty">No leads yet. Turn on the <b>Collect leads</b> action for an agent, and it will capture contact details when visitors show interest.</div></div>`}</section>`;
    $("#lAgent").onchange = (e) => { agentId = e.target.value; draw(); };
    // Download with the workspace header.
    $("#csv").onclick = async (e) => {
      e.preventDefault();
      const r = await api("GET", e.currentTarget.getAttribute("href"), undefined, { raw: true });
      const blob = await r.blob();
      const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "parley-leads.csv" });
      a.click();
    };
    main.querySelectorAll("[data-call]").forEach((b) => (b.onclick = () => { const l = leads.find((x) => x.id === b.dataset.call); callDialog(l.agentId, l.phone, l.name); }));
    main.querySelectorAll("[data-del]").forEach((b) => (b.onclick = async () => { if (await confirmDialog("Delete lead?", "This can't be undone.", "Delete")) { await api("DELETE", `/api/leads/${b.dataset.del}`).catch(fail); toast("Lead deleted"); draw(); } }));
  };
  await draw();
  cleanup = onLive((ev) => { if (ev === "lead") draw(); });
}
