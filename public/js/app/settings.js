import { $, $$, api, state, esc, toast, fail, modal, confirmDialog, ago, ICON, readForm, copy, field, input, textarea, select, toggle, can, fmt, memberName } from "./core.js";

const SECTIONS = [["general", "General", "settings.manage"], ["members", "Members & roles", "inbox.view"], ["helpdesk", "Helpdesk", "settings.manage"], ["api", "API & MCP", "api.manage"], ["webhooks", "Webhooks", "api.manage"], ["billing", "Plan & usage", "billing.manage"], ["audit", "Audit log", "audit.view"], ["profile", "Profile", null]];

export async function renderSettings(main, section) {
  const allowed = SECTIONS.filter(([, , p]) => !p || can(p));
  if (!allowed.some(([k]) => k === section)) section = allowed[0]?.[0] || "profile";
  main.innerHTML = `<header class="top"><div class="top-row"><h1 class="serif">Settings</h1></div>
    <nav class="tabs">${allowed.map(([k, l]) => `<a class="tab ${k === section ? "active" : ""}" href="#/settings/${k}">${l}</a>`).join("")}</nav></header>
    <section class="page" id="page"></section>`;
  await ({ general, members, helpdesk, api: apiSection, webhooks, billing, audit, profile }[section])($("#page"));
}

const ws = () => state.me.workspace;
async function saveWs(patch, msg = "Saved") {
  const w = await api("PUT", "/api/workspace", patch);
  state.me.workspace = w;
  window.dispatchEvent(new Event("parley:refresh-me"));
  toast(msg);
  return w;
}

// ---------------- General ----------------
const DAYS = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
async function general(page) {
  const w = ws();
  const tzs = ["UTC", ...(Intl.supportedValuesOf?.("timeZone") || []).filter((z) => z !== "UTC")]; // browsers omit plain "UTC"
  page.innerHTML = `<div class="stack narrow">
    <div class="card card-pad stack"><h2>Workspace</h2>
      ${field("Name", input("name", w.name))}
    </div>
    <div class="card card-pad stack"><h2>Branding</h2>
      ${toggle("whiteLabel", w.whiteLabel, "Remove “Powered by Parley”", "Show your own brand in the chat footer instead (Standard plan and up when billing is on).")}
      <div class="grid-2 even">${field("Brand name", input("branding.name", w.branding?.name, 'placeholder="Acme"'))}${field("Brand link", input("branding.url", w.branding?.url, 'placeholder="https://acme.com"'))}</div>
    </div>
    <div class="card card-pad stack"><h2>Business hours</h2>
      <p class="sub" style="margin:0">Outside these hours, handoffs become offline tickets: the visitor leaves an email and the team replies later.</p>
      ${toggle("schedule.enabled", w.schedule.enabled, "Use business hours", "When off, handoffs go live whenever a teammate is online.")}
      ${field("Time zone", `<select class="select" data-k="schedule.timezone">${tzs.map((z) => `<option ${z === w.schedule.timezone ? "selected" : ""}>${z}</option>`).join("")}</select>`)}
      <div class="hours">${DAYS.map(([d, l]) => { const r = w.schedule.days[d]?.[0]; return `<div class="hour-row"><label class="chk"><input type="checkbox" data-day="${d}" ${r ? "checked" : ""}/> ${l}</label><input class="input sm" type="time" data-from="${d}" value="${r?.[0] || "09:00"}"/><span>–</span><input class="input sm" type="time" data-to="${d}" value="${r?.[1] || "17:00"}"/></div>`; }).join("")}</div>
    </div>
    <div class="card card-pad stack"><h2>Notifications</h2>
      ${field("Slack webhook for new handoffs", input("notifications.slackWebhook", w.notifications?.slackWebhook, 'placeholder="https://hooks.slack.com/services/…"'), "Your team gets a Slack message whenever a conversation needs a human.")}
    </div>
    <div class="card card-pad stack"><h2>Privacy & data</h2>
      ${toggle("privacy.redactPII", w.privacy?.redactPII, "Redact personal data in transcripts", "Emails, phone numbers and card numbers in customer messages are masked before they're stored. Leads you capture are kept.")}
      ${field("Delete conversations after", select("privacy.retentionDays", w.privacy?.retentionDays || 0, [[0, "Never"], [30, "30 days"], [90, "90 days"], [180, "180 days"], [365, "1 year"]]))}
      ${toggle("auditsEnabled", w.auditsEnabled !== false, "Daily knowledge audits", "Backstage checks yesterday's unanswered questions and drafts Q&A suggestions for review.")}
    </div>
    <div class="card card-pad stack"><h2>Single sign-on (SSO)</h2>
      ${state.me.ssoConfigured ? `<p class="sub" style="margin:0">OIDC SSO is configured on this server. Let people from your company domain join automatically.</p>
        ${toggle("sso.enabled", w.sso?.enabled, "Allow SSO sign-up for this workspace")}
        <div class="grid-2 even">${field("Company email domain", input("sso.allowedDomain", w.sso?.allowedDomain, 'placeholder="acme.com"'))}${field("Default role", select("sso.defaultRole", w.sso?.defaultRole || "member", Object.entries(state.me.roles).filter(([k]) => k !== "owner").map(([k, r]) => [k, r.name])))}</div>`
      : `<p class="sub" style="margin:0">Set <code>OIDC_ISSUER</code>, <code>OIDC_CLIENT_ID</code> and <code>OIDC_CLIENT_SECRET</code> in <code>parley/.env</code> to enable SSO with Okta, Microsoft Entra ID, Google Workspace, Auth0 or any OpenID Connect provider. Redirect URI: <code>${esc(location.origin)}/auth/sso/callback</code></p>`}
    </div>
    <div class="row sticky-save"><span class="spacer"></span><button class="btn primary" id="save">Save settings</button></div>
    ${state.me.role === "owner" ? `<div class="card card-pad danger-zone row wrap"><div style="flex:1;min-width:240px"><h2>Delete workspace</h2><p class="sub" style="margin:0">Deletes all agents, conversations, leads and members.</p></div><button class="btn danger" id="delWs">Delete workspace</button></div>` : ""}
  </div>`;
  $("#save").onclick = () => {
    const f = readForm(page);
    f.privacy.retentionDays = Number(f.privacy.retentionDays);
    f.schedule.days = Object.fromEntries(DAYS.map(([d]) => [d, $(`[data-day=${d}]`).checked ? [[$(`[data-from=${d}]`).value, $(`[data-to=${d}]`).value]] : []]));
    saveWs(f, "Settings saved").catch(fail);
  };
  $("#delWs")?.addEventListener("click", () => modal({ title: "Delete workspace", body: `<p style="margin:0 0 12px">Type <b>${esc(ws().name)}</b> to confirm.</p><input class="input" id="dn"/>`, actions: [{ label: "Cancel" }, { label: "Delete everything", kind: "danger", run: async (el) => { if ($("#dn", el).value !== ws().name) throw new Error("Name doesn't match"); await api("DELETE", "/api/workspace"); localStorage.removeItem("parley:ws"); location.replace("/app"); } }] }));
}

// ---------------- Members & roles ----------------
async function members(page) {
  const { members: list, invites } = await api("GET", "/api/workspace/members");
  state.members = list;
  const roles = state.me.roles;
  const manage = can("members.manage");
  const perms = state.me.allPermissions;
  page.innerHTML = `<div class="stack">
    <div class="card"><div class="card-pad row" style="padding-bottom:10px"><h2 style="flex:1">Members</h2>${manage ? `<button class="btn primary sm" id="invite">${ICON.plus} Invite</button>` : ""}</div>
      <table class="table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th></th></tr></thead><tbody>
      ${list.map((m) => `<tr><td><b>${esc(m.user?.name)}</b>${m.userId === state.me.user.id ? ' <span class="hint">(you)</span>' : ""}</td><td>${esc(m.user?.email)}</td>
        <td>${manage ? `<select class="select sm" data-role="${m.id}">${Object.entries(roles).map(([k, r]) => `<option value="${k}" ${m.role === k ? "selected" : ""}>${esc(r.name)}</option>`).join("")}</select>` : esc(roles[m.role]?.name || m.role)}</td>
        <td>${m.online ? '<span class="pill ok">Online</span>' : '<span class="hint" style="margin:0">Offline</span>'}</td>
        <td class="actions-cell">${manage && m.userId !== state.me.user.id ? `<button class="btn ghost sm danger" data-rm="${m.id}">Remove</button>` : ""}</td></tr>`).join("")}
      ${invites.map((i) => `<tr class="muted-row"><td><i>Invited</i></td><td>${esc(i.email)}</td><td>${esc(roles[i.role]?.name || i.role)}</td><td><span class="hint" style="margin:0">expires ${ago(new Date(i.expiresAt).toISOString()).replace(" ago", "")}</span></td><td class="actions-cell">${manage ? `<button class="btn ghost sm" data-revoke="${i.id}">Revoke</button>` : ""}</td></tr>`).join("")}
      </tbody></table></div>
    <div class="card card-pad"><div class="row"><h2 style="flex:1">Roles</h2>${manage ? `<button class="btn sm" id="addRole">${ICON.plus} Custom role</button>` : ""}</div>
      <div class="table-wrap"><table class="table perm-table"><thead><tr><th>Permission</th>${Object.values(roles).map((r) => `<th>${esc(r.name)}</th>`).join("")}</tr></thead><tbody>
        ${Object.entries(perms).map(([p, label]) => `<tr><td>${esc(label)}</td>${Object.entries(roles).map(([k, r]) => `<td>${ws().customRoles.some((c) => c.id === k) && manage ? `<input type="checkbox" data-cr="${k}" data-p="${p}" ${r.permissions.includes(p) ? "checked" : ""}/>` : r.permissions.includes(p) ? "✓" : ""}</td>`).join("")}</tr>`).join("")}
      </tbody></table></div>
      ${ws().customRoles.length && manage ? `<div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn primary sm" id="saveRoles">Save custom roles</button></div>` : ""}
    </div></div>`;
  page.onchange = async (e) => {
    const s = e.target.closest("[data-role]");
    if (s) { try { await api("PUT", `/api/workspace/members/${s.dataset.role}`, { role: s.value }); toast("Role updated"); } catch (err) { fail(err); members(page); } }
  };
  page.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.rm && await confirmDialog("Remove member?", "They lose access to this workspace immediately.", "Remove")) { await api("DELETE", `/api/workspace/members/${b.dataset.rm}`); members(page); }
      if (b.dataset.revoke) { await api("DELETE", `/api/workspace/invites/${b.dataset.revoke}`); members(page); }
      if (b.id === "invite") modal({ title: "Invite a teammate", body: `<div class="stack">${field("Email", input("email", "", 'type="email" placeholder="sam@acme.com"'))}${field("Role", select("role", "support", Object.entries(roles).map(([k, r]) => [k, r.name])))}</div>`,
        actions: [{ label: "Cancel" }, { label: "Create invite link", kind: "primary", run: async (el) => {
          const r = await api("POST", "/api/workspace/invites", readForm(el));
          modal({ title: "Invite link", body: `<p class="sub">Send this link to your teammate. It works once and expires in 14 days.</p><div class="row"><input class="input mono" readonly value="${esc(r.link)}" style="flex:1"/><button class="btn" id="cp">Copy</button></div>`, onOpen: (m) => ($("#cp", m).onclick = () => copy(r.link)) });
          members(page);
        } }] });
      if (b.id === "addRole") modal({ title: "New custom role", body: field("Role name", input("name", "", 'placeholder="Tier 2 support"')), actions: [{ label: "Cancel" }, { label: "Create", kind: "primary", run: async (el) => {
        await saveWs({ customRoles: [...ws().customRoles, { name: readForm(el).name, permissions: ["agents.view", "inbox.view", "inbox.reply"] }] }, "Role created. Tick its permissions below.");
        state.me = await api("GET", "/api/me"); members(page);
      } }] });
      if (b.id === "saveRoles") {
        const custom = ws().customRoles.map((r) => ({ ...r, permissions: $$(`[data-cr="${r.id}"]`).filter((c) => c.checked).map((c) => c.dataset.p) }));
        await saveWs({ customRoles: custom }, "Roles saved"); state.me = await api("GET", "/api/me");
      }
    } catch (err) { fail(err); }
  };
}

// ---------------- Helpdesk ----------------
async function helpdesk(page) {
  const w = ws();
  let teams = structuredClone(w.teams), rules = structuredClone(w.rules), macros = structuredClone(w.macros);
  const people = state.members.filter((m) => m.role !== "viewer");
  const draw = () => {
    page.innerHTML = `<div class="stack">
      <div class="grid-2 even">
        <div class="card card-pad stack"><h2>Tags</h2>${field("Tags (comma separated)", `<input class="input" id="tags" value="${esc(w.tags.join(", "))}"/>`)}</div>
        <div class="card card-pad stack"><h2>Custom statuses</h2>${field("Extra statuses (comma separated)", `<input class="input" id="statuses" value="${esc(w.statuses.filter((s) => !["open", "pending", "resolved", "closed"].includes(s)).join(", "))}" placeholder="waiting on customer, escalated to billing"/>`, "Built in: open, pending, resolved, closed.")}</div>
      </div>
      <div class="card card-pad"><div class="row"><h2 style="flex:1">Teams</h2><button class="btn sm" id="addTeam">${ICON.plus} Team</button></div>
        <p class="sub">Routing rules can send tickets to a team. Tickets go round-robin to online members first.</p>
        <div class="stack">${teams.map((t, i) => `<div class="team" data-i="${i}"><input class="input" data-f="name" value="${esc(t.name)}" style="max-width:220px"/>
          <div class="people">${people.map((m) => `<label class="chk"><input type="checkbox" data-m="${m.userId}" ${t.memberIds.includes(m.userId) ? "checked" : ""}/> ${esc(m.user?.name)}</label>`).join("")}</div><button class="btn ghost sm danger" data-delteam="${i}">${ICON.trash}</button></div>`).join("") || '<div class="hint">No teams yet.</div>'}</div></div>
      <div class="card card-pad"><div class="row"><h2 style="flex:1">Routing rules</h2><button class="btn sm" id="addRule">${ICON.plus} Rule</button></div>
        <p class="sub">Run automatically when a conversation starts or is handed off. Rules run in order.</p>
        <div class="stack">${rules.map((r, i) => `<div class="rule" data-i="${i}">
          <div class="row wrap"><input class="input" data-f="name" value="${esc(r.name)}" style="max-width:240px" placeholder="Rule name"/><label class="chk"><input type="checkbox" data-f="enabled" ${r.enabled !== false ? "checked" : ""}/> enabled</label><span class="spacer"></span><button class="btn ghost sm danger" data-delrule="${i}">${ICON.trash}</button></div>
          <div class="rule-grid"><span class="eyebrow">When</span>${select("", r.event, [["escalated", "handed to a human"], ["created", "a conversation starts"]]).replace('data-k=""', 'data-f="event"')}
            <span class="eyebrow">and</span><select class="select" data-m="agentId"><option value="">any agent</option>${state.agents.map((a) => `<option value="${a.id}" ${r.match?.agentId === a.id ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select>
            <select class="select" data-m="channel"><option value="">any channel</option>${["web", "whatsapp", "messenger", "instagram", "slack", "telegram", "email", "voice", "sms", "api"].map((c) => `<option ${r.match?.channel === c ? "selected" : ""}>${c}</option>`).join("")}</select>
            <input class="input" data-m="keyword" value="${esc(r.match?.keyword || "")}" placeholder="message mentions… (comma separated)"/>
            <span class="eyebrow">then</span><select class="select" data-t="teamId"><option value="">no team</option>${teams.map((t) => `<option value="${t.id || ""}" ${r.then?.teamId === t.id ? "selected" : ""}>team: ${esc(t.name)}</option>`).join("")}</select>
            <select class="select" data-t="assignTo"><option value="">no assignee</option>${people.map((m) => `<option value="${m.userId}" ${r.then?.assignTo === m.userId ? "selected" : ""}>assign: ${esc(m.user?.name)}</option>`).join("")}</select>
            <select class="select" data-t="addTag"><option value="">no tag</option>${w.tags.map((t) => `<option ${r.then?.addTag === t ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>
            <select class="select" data-t="priority"><option value="">keep priority</option>${["low", "normal", "high"].map((p) => `<option ${r.then?.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select></div>
        </div>`).join("") || '<div class="hint">No rules yet. Example: when handed off and the message mentions “refund”, tag billing and send to the Billing team.</div>'}</div></div>
      <div class="card card-pad"><div class="row"><h2 style="flex:1">Macros</h2><button class="btn sm" id="addMacro">${ICON.plus} Macro</button></div>
        <p class="sub">Saved replies your team can insert from the inbox.</p>
        <div class="stack">${macros.map((m, i) => `<div class="macro" data-i="${i}"><input class="input" data-f="title" value="${esc(m.title)}" placeholder="Title"/><textarea class="textarea" data-f="body" rows="2">${esc(m.body)}</textarea><button class="btn ghost sm danger" data-delmacro="${i}">${ICON.trash}</button></div>`).join("")}</div></div>
      <div class="row sticky-save"><span class="spacer"></span><button class="btn primary" id="save">Save helpdesk settings</button></div></div>`;
    const sync = () => {
      $$(".team").forEach((el) => { const t = teams[+el.dataset.i]; t.name = $("[data-f=name]", el).value; t.memberIds = $$("[data-m]", el).filter((c) => c.checked).map((c) => c.dataset.m); });
      $$(".rule").forEach((el) => { const r = rules[+el.dataset.i]; r.name = $("[data-f=name]", el).value; r.enabled = $("[data-f=enabled]", el).checked; r.event = $("[data-f=event]", el).value; r.match = Object.fromEntries($$("[data-m]", el).map((x) => [x.dataset.m, x.value]).filter(([, v]) => v)); r.then = Object.fromEntries($$("[data-t]", el).map((x) => [x.dataset.t, x.value]).filter(([, v]) => v)); });
      $$(".macro").forEach((el) => { const m = macros[+el.dataset.i]; m.title = $("[data-f=title]", el).value; m.body = $("[data-f=body]", el).value; });
    };
    $("#addTeam").onclick = () => { sync(); teams.push({ name: "New team", memberIds: [] }); draw(); };
    $("#addRule").onclick = () => { sync(); rules.push({ name: "New rule", enabled: true, event: "escalated", match: {}, then: {} }); draw(); };
    $("#addMacro").onclick = () => { sync(); macros.push({ title: "", body: "" }); draw(); };
    page.querySelectorAll("[data-delteam]").forEach((b) => (b.onclick = () => { sync(); teams.splice(+b.dataset.delteam, 1); draw(); }));
    page.querySelectorAll("[data-delrule]").forEach((b) => (b.onclick = () => { sync(); rules.splice(+b.dataset.delrule, 1); draw(); }));
    page.querySelectorAll("[data-delmacro]").forEach((b) => (b.onclick = () => { sync(); macros.splice(+b.dataset.delmacro, 1); draw(); }));
    $("#save").onclick = async () => {
      sync();
      try {
        const w2 = await saveWs({ teams, macros, tags: $("#tags").value.split(",").map((s) => s.trim()).filter(Boolean), statuses: $("#statuses").value.split(",").map((s) => s.trim()).filter(Boolean) }, "Saved");
        teams = structuredClone(w2.teams); macros = structuredClone(w2.macros);
        // rules may reference teams that just got ids
        rules = rules.map((r) => ({ ...r, then: { ...r.then, teamId: r.then?.teamId || undefined } }));
        const w3 = await saveWs({ rules }, "Helpdesk saved");
        rules = structuredClone(w3.rules); draw();
      } catch (e) { fail(e); }
    };
  };
  draw();
}

// ---------------- API & MCP ----------------
async function apiSection(page) {
  const keys = await api("GET", "/api/workspace/keys");
  const o = location.origin;
  const agentId = state.agents[0]?.id || "agt_…";
  page.innerHTML = `<div class="stack">
    <div class="card"><div class="card-pad row" style="padding-bottom:10px"><div style="flex:1"><h2>API keys</h2><p class="sub" style="margin:0">Keys have full access to this workspace. Keep them on your server.</p></div><button class="btn primary sm" id="newKey">${ICON.plus} New key</button></div>
      <table class="table"><thead><tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th></th></tr></thead><tbody>
      ${keys.map((k) => `<tr><td><b>${esc(k.name)}</b></td><td class="mono">${esc(k.prefix)}…</td><td>${ago(k.createdAt)}</td><td>${k.lastUsedAt ? ago(k.lastUsedAt) : "never"}</td><td class="actions-cell"><button class="btn ghost sm danger" data-revoke="${k.id}">Revoke</button></td></tr>`).join("") || `<tr><td colspan="5" class="hint">No keys yet.</td></tr>`}
      </tbody></table></div>
    <div class="card card-pad"><h2>Connect Claude, ChatGPT or any MCP client</h2>
      <p class="sub">Run your customer operation from the AI you already use: ask agents, read and answer tickets, check analytics, add knowledge.</p>
      <div class="grid-2 even">
        <div><span class="eyebrow">Claude Code</span><div class="code">${esc(`claude mcp add --transport http parley ${o}/mcp \\\n  --header "Authorization: Bearer prl_YOUR_KEY"`)}</div></div>
        <div><span class="eyebrow">Any MCP client (JSON)</span><div class="code">${esc(JSON.stringify({ mcpServers: { parley: { type: "http", url: `${o}/mcp`, headers: { Authorization: "Bearer prl_YOUR_KEY" } } } }, null, 2))}</div></div>
      </div>
      <p class="hint">Tools: list_agents · ask_agent · list_conversations · get_conversation · reply_to_conversation · set_conversation_status · place_call · list_leads · get_analytics · add_knowledge. Claude.ai and ChatGPT connectors need a public HTTPS URL.</p></div>
    <div class="card card-pad"><h2>REST API</h2>
      <p class="sub">Base URL <code>${esc(o)}/api/v1</code> · Header <code>Authorization: Bearer prl_…</code> · 120 requests/minute per key.</p>
      <table class="table api-table"><tbody>
        ${[["POST", "/chat", "Send a message as a customer. Body: {agentId, message, conversationId?, contact?, stream?}. Returns {conversationId, reply, sources, ui, waitingForHuman}. stream:true returns server-sent events."],
          ["GET", "/agents", "List agents."], ["GET", "/conversations", "List conversations. Query: agentId, status, limit."], ["GET", "/conversations/:id", "Full transcript."],
          ["POST", "/conversations/:id/messages", "Reply as a human teammate. Body: {content, authorName?}."], ["PATCH", "/conversations/:id", "Update {status, tags}."],
          ["POST", "/calls", "Have an agent phone a customer (Twilio). Body: {agentId, to: \"+14155550123\", purpose, name?}. Returns {conversationId, callSid}."],
          ["GET", "/leads", "Captured leads."], ["GET", "/analytics", "Metrics. Query: agentId, days."],
          ["POST", "/agents/:id/sources", "Add knowledge: {type:'qa',question,answer} | {type:'text',title,content} | {type:'url',url}."], ["DELETE", "/agents/:id/sources/:sourceId", "Remove knowledge."]]
          .map(([m, p, d]) => `<tr><td><span class="method ${m.toLowerCase()}">${m}</span></td><td class="mono">${p}</td><td>${d}</td></tr>`).join("")}
      </tbody></table>
      <div class="code" style="margin-top:12px">${esc(`curl ${o}/api/v1/chat \\\n  -H "Authorization: Bearer prl_…" -H "Content-Type: application/json" \\\n  -d '{"agentId":"${agentId}","message":"Where is my order 1001?","contact":{"email":"ana@example.com"}}'`)}</div>
    </div></div>`;
  page.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.revoke && await confirmDialog("Revoke key?", "Apps using it stop working immediately.", "Revoke")) { await api("DELETE", `/api/workspace/keys/${b.dataset.revoke}`); apiSection(page); }
      if (b.id === "newKey") modal({ title: "New API key", body: field("Name", input("name", "", 'placeholder="Production server"')), actions: [{ label: "Cancel" }, { label: "Create key", kind: "primary", run: async (el) => {
        const r = await api("POST", "/api/workspace/keys", readForm(el));
        modal({ title: "Copy your key now", body: `<p class="sub">You won't see it again.</p><div class="row"><input class="input mono" readonly value="${esc(r.key)}" style="flex:1"/><button class="btn" id="cp">Copy</button></div>`, onOpen: (m) => ($("#cp", m).onclick = () => copy(r.key)) });
        apiSection(page);
      } }] });
    } catch (err) { fail(err); }
  };
}

// ---------------- Webhooks ----------------
async function webhooks(page) {
  const { hooks, deliveries } = await api("GET", "/api/workspace/webhooks");
  const events = state.catalog.webhookEvents;
  page.innerHTML = `<div class="stack">
    <div class="card"><div class="card-pad row" style="padding-bottom:10px"><div style="flex:1"><h2>Webhooks</h2><p class="sub" style="margin:0">Parley POSTs JSON to your URL when things happen. Verify <code>X-Parley-Signature: t=…,v1=…</code> = HMAC-SHA256(secret, "t.body"). Failed deliveries retry 3 times.</p></div><button class="btn primary sm" id="newHook">${ICON.plus} Add endpoint</button></div>
      ${hooks.map((h) => `<div class="source"><div class="grow"><div class="t mono">${esc(h.url)}</div><div class="d">${h.events.includes("*") ? "All events" : h.events.join(", ")} · secret <span class="mono">${esc(h.secret.slice(0, 12))}…</span> <button class="linkish" data-copy="${esc(h.secret)}">copy</button></div></div>
        <label class="switch mini"><input type="checkbox" data-toggle="${h.id}" ${h.enabled ? "checked" : ""}/></label><button class="btn ghost sm danger" data-del="${h.id}">${ICON.trash}</button></div>`).join("") || '<div class="empty">No endpoints yet.</div>'}</div>
    <div class="card"><div class="card-pad" style="padding-bottom:8px"><h2>Recent deliveries</h2></div>
      <table class="table"><thead><tr><th>Event</th><th>Result</th><th>Attempt</th><th>When</th></tr></thead><tbody>
      ${deliveries.map((d) => `<tr><td class="mono">${esc(d.event)}</td><td>${d.error ? `<span class="error">${esc(d.error)}</span>` : `<span class="pill ok">${d.status}</span>`}</td><td>${d.attempt}</td><td>${ago(d.at)}</td></tr>`).join("") || `<tr><td colspan="4" class="hint">Nothing sent yet.</td></tr>`}
      </tbody></table></div></div>`;
  page.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.copy) copy(b.dataset.copy);
      if (b.dataset.del && await confirmDialog("Delete endpoint?", "Parley stops sending events to it.", "Delete")) { await api("DELETE", `/api/workspace/webhooks/${b.dataset.del}`); webhooks(page); }
      if (b.id === "newHook") modal({ title: "Add webhook endpoint", body: `<div class="stack">${field("URL", input("url", "", 'placeholder="https://yourapp.com/parley-webhook"'))}<div><label class="label">Events</label><div class="stack" style="gap:6px"><label class="chk"><input type="checkbox" data-ev="*" checked/> All events</label>${Object.entries(events).map(([k, l]) => `<label class="chk"><input type="checkbox" data-ev="${k}"/> <span class="mono">${k}</span> <span class="hint" style="margin:0">${esc(l)}</span></label>`).join("")}</div></div></div>`,
        actions: [{ label: "Cancel" }, { label: "Add", kind: "primary", run: async (el) => { await api("POST", "/api/workspace/webhooks", { url: readForm(el).url, events: $$("[data-ev]", el).filter((c) => c.checked).map((c) => c.dataset.ev) }); webhooks(page); } }] });
    } catch (err) { fail(err); }
  };
  page.onchange = async (e) => { const id = e.target.dataset.toggle; if (id) await api("PUT", `/api/workspace/webhooks/${id}`, { enabled: e.target.checked }).catch(fail); };
}

// ---------------- Billing ----------------
async function billing(page) {
  const w = ws(), cr = w.credits, plans = state.me.plans;
  page.innerHTML = `<div class="stack">
    <div class="card card-pad"><div class="row"><div style="flex:1"><h2>Usage this period</h2><p class="sub" style="margin:0">Each AI reply uses one message credit. ${cr.metered ? "" : "<b>Metering is off</b> on this self-hosted server, so limits aren't enforced. Set <code>PARLEY_METERED=1</code> to enforce them."}</p></div><span class="pill">${esc(cr.planName)} plan</span></div>
      <div class="meter"><i style="width:${Math.min(100, (cr.used / cr.limit) * 100)}%"></i></div>
      <div class="row"><b>${fmt(cr.used)}</b><span class="hint" style="margin:0">of ${fmt(cr.limit)} credits · resets ${new Date(new Date(cr.periodStart).getTime() + 30 * 864e5).toLocaleDateString()}</span></div></div>
    <div class="plans">${Object.entries(plans).map(([k, p]) => `<div class="card card-pad plan ${w.plan === k ? "current" : ""}">
      <div class="eyebrow">${esc(p.name)}</div><div class="price">${p.price === null ? "Custom" : `$${p.price}<small>/mo</small>`}</div>
      <ul class="plain"><li>${fmt(p.credits)} message credits</li><li>${p.agents >= 1000 ? "Unlimited" : p.agents} agent${p.agents > 1 ? "s" : ""}</li><li>${p.members >= 1000 ? "Unlimited" : p.members} member${p.members > 1 ? "s" : ""}</li><li>${p.whiteLabel ? "Remove Parley branding" : "Parley branding"}</li></ul>
      ${w.plan === k ? '<button class="btn" disabled>Current plan</button>' : `<button class="btn ${k === "standard" ? "accent" : ""}" data-plan="${k}">${p.price === null ? "Switch" : "Choose"}</button>`}</div>`).join("")}</div>
    <div class="grid-2 even">
      <div class="card card-pad stack"><h2>Auto-recharge</h2>
        <p class="sub" style="margin:0">Top up automatically when credits run low, so your agents never stop answering. ${cr.stripe ? `Charged to the card on file at $${(cr.pricePer1000 / 100).toFixed(2)} per 1,000 credits.` : "This server has no Stripe key, so recharges add credits without charging."}</p>
        <label class="switch"><input type="checkbox" id="arOn" ${cr.autoRecharge.enabled ? "checked" : ""}/><div><b>Auto-recharge</b>${cr.metered ? "" : "<span>Only runs when metering is on (PARLEY_METERED=1).</span>"}</div></label>
        <div class="grid-3"><div><label class="label">When below</label><input class="input" id="arTh" type="number" min="0" value="${cr.autoRecharge.threshold}"/></div><div><label class="label">Add credits</label><input class="input" id="arCr" type="number" min="100" step="100" value="${cr.autoRecharge.credits}"/></div><div><label class="label">Max per month</label><input class="input" id="arMax" type="number" min="1" max="50" value="${cr.autoRecharge.maxPerMonth}"/></div></div>
        <div class="row"><span class="spacer"></span><button class="btn primary sm" id="arSave">Save auto-recharge</button></div>
      </div>
      <div class="card card-pad stack"><h2>Buy credits</h2>
        <p class="sub" style="margin:0">One-off top-up that never expires. ${cr.stripe ? "Opens Stripe Checkout and saves your card for auto-recharge." : ""}</p>
        <div class="row">${[1000, 5000, 20000].map((n) => `<button class="btn" data-topup="${n}">${fmt(n)}${cr.stripe ? ` · $${((n / 1000) * cr.pricePer1000 / 100).toFixed(0)}` : ""}</button>`).join("")}</div>
        <div class="eyebrow" style="margin-top:6px">History</div>
        ${cr.recharges.length ? `<table class="table"><tbody>${cr.recharges.map((x) => `<tr><td>${ago(x.at)}</td><td>+${fmt(x.credits)}</td><td>${x.reason}</td><td>${x.ok ? (x.amountCents ? `$${(x.amountCents / 100).toFixed(2)}` : '<span class="pill ok">added</span>') : `<span class="error">${esc(x.error || "failed")}</span>`}</td></tr>`).join("")}</tbody></table>` : '<div class="hint">No top-ups yet.</div>'}
      </div>
    </div>
    <p class="hint">With Stripe configured (<code>STRIPE_SECRET_KEY</code>, <code>STRIPE_PRICE_&lt;PLAN&gt;</code>, <code>STRIPE_WEBHOOK_SECRET</code>), choosing a plan opens Stripe Checkout. Without it, owners can switch plans directly.</p></div>`;
  $("#arSave").onclick = async () => {
    try { await api("PUT", "/api/workspace/billing/auto-recharge", { enabled: $("#arOn").checked, threshold: $("#arTh").value, credits: $("#arCr").value, maxPerMonth: $("#arMax").value }); state.me = await api("GET", "/api/me"); toast("Auto-recharge saved"); billing(page); } catch (err) { fail(err); }
  };
  page.querySelectorAll("[data-topup]").forEach((b) => (b.onclick = async () => {
    try { const r = await api("POST", "/api/workspace/billing/topup", { credits: Number(b.dataset.topup) }); if (r.checkoutUrl) location.href = r.checkoutUrl; else { state.me = await api("GET", "/api/me"); toast(`Added ${fmt(r.entry.credits)} credits`); billing(page); } } catch (err) { fail(err); }
  }));
  page.onclick = async (e) => {
    const b = e.target.closest("[data-plan]"); if (!b) return;
    try {
      const r = await api("POST", "/api/workspace/billing/plan", { plan: b.dataset.plan });
      if (r.checkoutUrl) location.href = r.checkoutUrl;
      else { state.me = await api("GET", "/api/me"); toast("Plan updated"); billing(page); }
    } catch (err) { fail(err); }
  };
}

// ---------------- Audit ----------------
async function audit(page) {
  const list = await api("GET", "/api/workspace/audit");
  page.innerHTML = `<div class="card table-wrap"><table class="table"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead><tbody>
    ${list.map((a) => `<tr><td title="${esc(a.at)}">${ago(a.at)}</td><td>${esc(a.user || "system")}</td><td class="mono">${esc(a.action)}</td><td class="mono clip">${esc(a.target || "")}</td><td class="mono clip">${a.meta ? esc(JSON.stringify(a.meta)).slice(0, 120) : ""}</td><td class="mono">${esc(a.ip || "")}</td></tr>`).join("") || `<tr><td colspan="6" class="hint">Nothing yet.</td></tr>`}
  </tbody></table></div>`;
}

// ---------------- Profile ----------------
async function profile(page) {
  const u = state.me.user;
  page.innerHTML = `<div class="stack narrow"><div class="card card-pad stack"><h2>Your profile</h2>${field("Name", input("name", u.name))}${field("Email", `<input class="input" value="${esc(u.email)}" disabled/>`)}</div>
    ${u.sso ? "" : `<div class="card card-pad stack"><h2>Change password</h2>${field("Current password", input("currentPassword", "", 'type="password" autocomplete="current-password"'))}${field("New password", input("newPassword", "", 'type="password" autocomplete="new-password" minlength="8"'))}</div>`}
    <div class="row"><span class="spacer"></span><button class="btn primary" id="save">Save</button></div></div>`;
  $("#save").onclick = async () => {
    const f = readForm(page);
    if (!f.newPassword) { delete f.newPassword; delete f.currentPassword; }
    try { await api("PUT", "/api/me", f); toast("Profile saved"); window.dispatchEvent(new Event("parley:refresh-me")); } catch (e) { fail(e); }
  };
}
