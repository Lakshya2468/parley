import { $, $$, api, state, esc, toast, fail, modal, connectLive, onLive, readForm, input } from "./core.js";
import { renderAgent } from "./agent.js";
import { renderInbox } from "./inbox.js";
import { renderLeads } from "./leads.js";
import { renderAnalytics } from "./analytics.js";
import { renderBackstage } from "./backstage.js";
import { renderSettings } from "./settings.js";

const main = $("#main");

async function loadMe() {
  const me = await api("GET", "/api/me");
  if (!me.user) { location.replace("/login"); return false; }
  if (!me.workspace) { main.innerHTML = `<div class="hello"><h1 class="serif">No workspace</h1><p>You're not a member of any workspace yet. Ask an admin for an invite.</p></div>`; return false; }
  state.me = me;
  localStorage.setItem("parley:ws", me.workspace.id);
  return true;
}

export async function refreshAgents() {
  state.agents = await api("GET", "/api/agents");
  const cur = state.route[0] === "agents" ? state.route[1] : null;
  $("#agents").innerHTML = state.agents.map((a) => `<a class="agent-link ${cur === a.id ? "active" : ""}" href="#/agents/${a.id}/playground">
      <span class="swatch" style="background:${esc(a.accent)}"></span><span class="nm">${esc(a.name)}</span>${a.status === "paused" ? '<span class="ct">paused</span>' : `<span class="ct" title="Conversations">${a.conversationCount}</span>`}</a>`).join("") || `<div class="hint" style="padding:6px 10px">No agents yet.</div>`;
}

function renderChrome() {
  const me = state.me;
  $("#wsSelect").innerHTML = me.workspaces.map((w) => `<option value="${w.id}" ${w.id === me.workspace.id ? "selected" : ""}>${esc(w.name)}</option>`).join("") + `<option value="__new">+ New workspace…</option>`;
  $("#userName").textContent = me.user.name;
  $("#userInitial").textContent = (me.user.name || "?")[0].toUpperCase();
  const ai = me.ai;
  $("#engine").innerHTML = ai.live
    ? `<div class="engine live"><span class="pulse"></span><div><b>${ai.provider === "gemini" ? "Gemini" : "Claude"} connected</b>${esc(ai.model)}</div></div>`
    : `<div class="engine demo"><span class="pulse"></span><div><b>Demo mode</b>Add a Gemini or Claude key to parley/.env for written answers.</div></div>`;
  $$("#nav a").forEach((a) => (a.hidden = { inbox: "inbox.view", leads: "leads.view", analytics: "analytics.view", backstage: "analytics.view" }[a.dataset.nav] ? !state.me.permissions.includes({ inbox: "inbox.view", leads: "leads.view", analytics: "analytics.view", backstage: "analytics.view" }[a.dataset.nav]) : false));
  $("#newAgent").hidden = !state.me.permissions.includes("agents.manage");
}

export async function refreshBadges() {
  try {
    const [active, sugg] = await Promise.all([
      state.me.permissions.includes("inbox.view") ? api("GET", "/api/conversations?status=active") : [],
      api("GET", "/api/suggestions?status=pending"),
    ]);
    const unread = active.length;
    $("#inboxBadge").hidden = !unread; $("#inboxBadge").textContent = unread;
    $("#sugBadge").hidden = !sugg.length; $("#sugBadge").textContent = sugg.length;
  } catch {}
}

async function route() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  state.route = parts;
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === parts[0]));
  await refreshAgents();
  try {
    switch (parts[0]) {
      case "agents": return await renderAgent(main, parts[1], parts[2] || "playground");
      case "inbox": return await renderInbox(main, parts[1]);
      case "leads": return await renderLeads(main);
      case "analytics": return await renderAnalytics(main);
      case "backstage": return await renderBackstage(main);
      case "settings": return await renderSettings(main, parts[1] || "general");
      default:
        if (state.agents.length) location.replace(`#/agents/${state.agents[0].id}/playground`);
        else main.innerHTML = `<div class="hello"><div class="eyebrow">Welcome to Parley</div><h1 class="serif">Build your first agent</h1><p>Give it your docs and FAQs, choose how it looks, then deploy it anywhere.</p><button class="btn accent" id="helloNew">Create an agent</button></div>`, $("#helloNew") && ($("#helloNew").onclick = newAgent);
    }
  } catch (e) {
    main.innerHTML = `<div class="hello"><h1 class="serif">Couldn't load this page</h1><p>${esc(e.message)}</p></div>`;
  }
}

function newAgent() {
  modal({
    title: "New agent",
    body: `<div class="stack">${`<div><label class="label">Name</label>${input("name", "Support agent", 'maxlength="80"')}</div>`}
      <div><label class="label">Start from</label><div class="seg" id="tpl"><button class="on" data-v="blank">Blank</button><button data-v="guide">Parley demo</button></div></div></div>`,
    onOpen: (el) => { $("#tpl", el).onclick = (e) => { const b = e.target.closest("button"); if (b) $$("#tpl button", el).forEach((x) => x.classList.toggle("on", x === b)); }; },
    actions: [{ label: "Cancel" }, { label: "Create agent", kind: "accent", run: async (el) => {
      const a = await api("POST", "/api/agents", { name: readForm(el).name, template: $("#tpl .on", el).dataset.v });
      location.hash = `#/agents/${a.id}/knowledge`;
      toast("Agent created. Add some knowledge next.");
    } }],
  });
}

$("#newAgent").onclick = newAgent;
$("#logout").onclick = async () => { await api("POST", "/api/auth/logout"); location.replace("/login"); };
$("#wsSelect").onchange = async (e) => {
  if (e.target.value === "__new") {
    e.target.value = state.me.workspace.id;
    return modal({ title: "New workspace", body: `<label class="label">Name</label>${input("name", "", 'placeholder="e.g. Acme EU"')}`, actions: [{ label: "Cancel" }, { label: "Create", kind: "accent", run: async (el) => {
      const r = await api("POST", "/api/workspaces", readForm(el));
      localStorage.setItem("parley:ws", r.id); location.hash = "#/"; location.reload();
    } }] });
  }
  localStorage.setItem("parley:ws", e.target.value);
  location.hash = "#/"; location.reload();
};

window.addEventListener("hashchange", route);
window.addEventListener("parley:refresh-me", async () => { await loadMe(); renderChrome(); });

(async () => {
  if (!(await loadMe())) return;
  state.catalog = await api("GET", "/api/catalog");
  try { state.members = (await api("GET", "/api/workspace/members")).members; } catch {}
  renderChrome();
  connectLive();
  onLive((ev) => { if (ev === "conversation" || ev === "message") refreshBadgesSoon(); });
  refreshBadges();
  route();
})().catch(fail);

let badgeTimer;
function refreshBadgesSoon() { clearTimeout(badgeTimer); badgeTimer = setTimeout(refreshBadges, 600); }
