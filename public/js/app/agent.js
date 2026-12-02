import { $, $$, api, state, esc, toast, fail, modal, confirmDialog, fmt, ago, ICON, readForm, copy, field, input, textarea, select, toggle, onLive, can, markdown, memberName } from "./core.js";
import { refreshAgents } from "./main.js";

const TABS = [["playground", "Playground"], ["knowledge", "Knowledge"], ["procedures", "Procedures"], ["actions", "Actions"], ["appearance", "Appearance"], ["channels", "Channels"], ["tests", "Tests"], ["versions", "Versions"], ["settings", "Settings"]];
let agent = null;
let cleanup = null;

export async function renderAgent(main, id, tab) {
  cleanup?.(); cleanup = null;
  agent = await api("GET", `/api/agents/${id}`);
  main.innerHTML = `
    <header class="top">
      <div class="top-row">
        <span class="swatch-lg" style="background:${esc(agent.appearance.accent)}"></span>
        <h1 class="serif">${esc(agent.name)}</h1>
        ${agent.status === "paused" ? '<span class="pill warn">Paused</span>' : '<span class="pill ok">Live</span>'}
        <span class="spacer"></span>
        <a class="btn sm" href="/widget/${agent.id}" target="_blank" rel="noopener">Open chat ↗</a>
      </div>
      <nav class="tabs">${TABS.map(([k, l]) => `<a class="tab ${k === tab ? "active" : ""}" href="#/agents/${agent.id}/${k}">${l}</a>`).join("")}</nav>
    </header>
    <section class="page" id="page"></section>`;
  const page = $("#page");
  await ({ playground, knowledge, procedures, actions, appearance, channels, tests, versions, settings }[tab] || playground)(page);
}

async function save(patch, msg = "Saved") {
  agent = await api("PUT", `/api/agents/${agent.id}`, patch);
  await refreshAgents();
  toast(msg);
  return agent;
}

function previewFrame(id = "pv") {
  return `<div class="preview">
    <div class="preview-cap"><span>Live preview</span><button class="btn ghost sm" id="${id}-reset">Reset chat</button></div>
    <div class="preview-frame"><iframe id="${id}" src="/widget/${agent.id}?preview=1" title="Chat preview"></iframe></div>
  </div>`;
}
const bindPreview = (id = "pv") => ($(`#${id}-reset`).onclick = () => $(`#${id}`).contentWindow.postMessage({ type: "parley:reset" }, location.origin));

// ---------------- Playground ----------------
async function playground(page) {
  const prov = state.me.providers;
  page.innerHTML = `<div class="grid-2">
    <div class="stack">
      <div class="card card-pad">
        <h2>Instructions</h2>
        <p class="sub">Brief the agent like a new teammate: who it is, what it's for, how to talk, what to never do. Knowledge, procedures and actions are added automatically.</p>
        ${textarea("instructions", agent.instructions, 9, 'id="instr"')}
        <div class="row wrap" style="margin-top:16px;gap:24px">
          ${toggle("strictKnowledge", agent.strictKnowledge, "Strict knowledge", "Only answer from your content. Say “I don't know” instead of guessing.")}
        </div>
        <div class="grid-3" style="margin-top:18px">
          ${field("AI provider", select("provider", agent.provider, [["auto", "Automatic"], ["gemini", `Gemini${prov.gemini.available ? "" : " (no key)"}`], ["claude", `Claude${prov.claude.available ? "" : " (no key)"}`]]))}
          ${field("Model", input("model", agent.model, `placeholder="Default: ${esc(agent.provider === "claude" ? prov.claude.defaultModel : prov.gemini.defaultModel)}"`))}
          ${field("Answer depth", select("effort", agent.effort, [["low", "Fast"], ["medium", "Balanced"], ["high", "Thorough"]]))}
        </div>
        <div class="row" style="margin-top:18px"><span class="hint" style="margin:0">Answers now: <b>${agent.ai.live ? `${esc(agent.ai.provider)} · ${esc(agent.ai.model)}` : "demo mode (no API key)"}</b></span><span class="spacer"></span><button class="btn primary" id="saveInstr">Save changes</button></div>
      </div>
      <div class="card card-pad" id="traceCard">
        <h2>Last answer, explained</h2>
        <p class="sub" style="margin-bottom:12px">Chat in the preview. Each answer shows which knowledge it used, which actions ran, and how long it took.</p>
        <div id="trace" class="trace"><div class="empty" style="padding:12px 0">No playground answers yet.</div></div>
      </div>
    </div>
    ${previewFrame()}
  </div>`;
  bindPreview();
  $("#saveInstr").onclick = () => save(readForm(page)).then(() => renderAgent($("#main"), agent.id, "playground")).catch(fail);
  const loadTrace = async () => {
    const list = await api("GET", `/api/conversations?channel=playground&agentId=${agent.id}&limit=1`);
    if (!list.length) return;
    const c = await api("GET", `/api/conversations/${list[0].id}`);
    const m = c.messages.filter((x) => x.role === "assistant").pop();
    if (!m) return;
    const t = m.trace || {};
    $("#trace").innerHTML = `
      <div class="trace-q">“${esc(c.messages.filter((x) => x.role === "user").pop()?.content || "")}”</div>
      <div class="trace-grid">
        <div><span class="eyebrow">Model</span><b>${esc(t.provider || "–")}${t.model ? ` · ${esc(t.model)}` : ""}</b></div>
        <div><span class="eyebrow">Time</span><b>${t.ms ? (t.ms / 1000).toFixed(1) + "s" : "–"}</b></div>
      </div>
      <div class="eyebrow" style="margin:12px 0 6px">Knowledge used</div>
      ${(t.hits || []).length ? `<ul class="trace-list">${t.hits.slice(0, 5).map((h) => `<li><span>${esc(h.title)}</span><span class="mono">${h.score}</span></li>`).join("")}</ul>` : '<div class="hint">No matching knowledge.</div>'}
      <div class="eyebrow" style="margin:12px 0 6px">Actions</div>
      ${(t.tools || []).length ? `<ul class="trace-list">${t.tools.map((x) => `<li><span><b>${esc(x.tool)}</b> <span class="mono hint">${esc(JSON.stringify(x.args || {})).slice(0, 120)}</span></span><span class="mono">${x.ms}ms</span></li><li class="trace-res mono">${esc(String(x.result)).slice(0, 300)}</li>`).join("")}</ul>` : '<div class="hint">None.</div>'}
      ${t.error ? `<div class="error" style="margin-top:10px">${esc(t.error)}</div>` : ""}`;
  };
  loadTrace().catch(() => {});
  cleanup = onLive((ev, d) => { if (ev === "message" && d.conversation?.channel === "playground" && d.message.role === "assistant") loadTrace().catch(() => {}); });
}

// ---------------- Knowledge ----------------
async function knowledge(page) {
  const chars = agent.sources.reduce((n, s) => n + (s.chars || 0), 0);
  const by = (t) => agent.sources.filter((s) => s.type === t).length;
  page.innerHTML = `
    <div class="kpis">
      <div class="card kpi"><div class="v">${agent.sources.length}</div><div class="l">Sources</div></div>
      <div class="card kpi"><div class="v">${fmt(chars)}</div><div class="l">Characters</div></div>
      <div class="card kpi"><div class="v">${by("url") + by("crawl")}</div><div class="l">Web sources</div></div>
      <div class="card kpi"><div class="v">${by("qa")}</div><div class="l">Q&amp;A pairs</div></div>
    </div>
    <div class="grid-2 even">
      <div class="card card-pad">
        <h2>Add knowledge</h2>
        <p class="sub">Each question searches everything here and gives the best passages to the agent, with citations.</p>
        <div class="seg wrap" id="kind">
          <button data-k="text" class="on">Text</button><button data-k="file">Files</button><button data-k="url">Website</button><button data-k="notion">Notion</button><button data-k="qa">Q&amp;A</button>
        </div>
        <div id="kindForm" style="margin-top:18px"></div>
      </div>
      <div class="card">
        <div class="card-pad" style="padding-bottom:10px"><h2>Sources</h2></div>
        <div class="sources" id="srcList"></div>
      </div>
    </div>`;

  const list = $("#srcList");
  const typeLabel = (s) => (s.notion ? "notion" : s.type === "qa" ? "Q&A" : s.type);
  list.innerHTML = agent.sources.length ? agent.sources.slice().reverse().map((s) => `
    <div class="source ${s.enabled === false ? "off" : ""}">
      <div class="ic">${ICON[s.notion ? "notion" : s.type] || ICON.text}</div>
      <div class="grow"><div class="t">${esc(s.title)}</div>
        <div class="d">${s.type === "url" || s.type === "crawl" ? esc(s.url || "") + (s.pageCount ? ` · ${s.pageCount} pages` : "") : esc(s.preview || "")} · ${fmt(s.chars)} chars · ${ago(s.refreshedAt || s.createdAt)}${s.refresh && s.refresh !== "never" ? ` · refreshes ${s.refresh}` : ""}${s.refreshError ? ` · <span class="error">${esc(s.refreshError)}</span>` : ""}</div></div>
      <span class="pill">${typeLabel(s)}</span>
      <label class="switch mini" title="Use this source"><input type="checkbox" data-en="${s.id}" ${s.enabled === false ? "" : "checked"}/></label>
      ${["url", "crawl"].includes(s.type) && !s.notion ? `<button class="btn ghost sm" data-ref="${s.id}" title="Re-fetch now">${ICON.refresh}</button>` : ""}
      ${["qa", "text"].includes(s.type) ? `<button class="btn ghost sm" data-edit="${s.id}">Edit</button>` : `<button class="btn ghost sm" data-view="${s.id}">View</button>`}
      <button class="btn ghost sm danger" data-del="${s.id}" aria-label="Remove">${ICON.trash}</button>
    </div>`).join("") : `<div class="empty">No sources yet. Paste text, upload files, crawl your website, import Notion, or write a Q&amp;A.</div>`;

  const reload = async (msg) => { agent = await api("GET", `/api/agents/${agent.id}`); await refreshAgents(); knowledge(page); if (msg) toast(msg); };
  list.onclick = async (e) => {
    const t = e.target.closest("button"); if (!t) return;
    try {
      if (t.dataset.del && await confirmDialog("Remove source?", "The agent will stop using it immediately.", "Remove")) { await api("DELETE", `/api/agents/${agent.id}/sources/${t.dataset.del}`); reload("Source removed"); }
      if (t.dataset.ref) { t.innerHTML = '<span class="spin"></span>'; await api("POST", `/api/agents/${agent.id}/sources/${t.dataset.ref}/refresh`); reload("Refreshed"); }
      if (t.dataset.view) {
        const s = await api("GET", `/api/agents/${agent.id}/sources/${t.dataset.view}`);
        modal({ title: s.title, wide: true, body: s.pages ? `<ul class="plain">${s.pages.map((p) => `<li><a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.title)}</a> <span class="hint">${fmt(p.chars)} chars</span></li>`).join("")}</ul>` : `<pre class="preview-text">${esc(s.content)}</pre>` });
      }
      if (t.dataset.edit) {
        const s = await api("GET", `/api/agents/${agent.id}/sources/${t.dataset.edit}`);
        modal({ title: "Edit source", wide: true, body: s.type === "qa" ? `<div class="stack">${field("Question", input("question", s.question))}${field("Answer", textarea("answer", s.answer, 6))}</div>` : `<div class="stack">${field("Title", input("title", s.title))}${field("Content", textarea("content", s.content, 14))}</div>`,
          actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", run: async (el) => { await api("PUT", `/api/agents/${agent.id}/sources/${s.id}`, readForm(el)); reload("Saved"); } }] });
      }
    } catch (err) { fail(err); }
  };
  list.onchange = async (e) => { const id = e.target.dataset.en; if (id) { await api("PUT", `/api/agents/${agent.id}/sources/${id}`, { enabled: e.target.checked }).catch(fail); toast(e.target.checked ? "Source enabled" : "Source disabled"); } };

  const busy = (btn, on, label) => { btn.disabled = on; btn.innerHTML = on ? `<span class="spin"></span> Working…` : label; };
  const forms = {
    text: `<div class="stack">${field("Title", input("title", "", 'placeholder="e.g. Shipping policy"'))}${field("Content", textarea("content", "", 9, 'placeholder="Paste anything: policies, product details, docs…"'))}<div class="row"><span class="spacer"></span><button class="btn primary" id="kAdd">Add text</button></div></div>`,
    file: `<label class="drop" id="drop"><input type="file" id="kFile" multiple accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm,.xml,.yaml,.yml" hidden/>
        <div><b>Drop files here</b> or click to choose</div><div class="hint">PDF · Word (.docx) · Markdown · CSV · JSON · HTML · TXT, up to 10 MB each</div></label><div id="fileProg" class="hint" style="margin-top:10px"></div>`,
    url: `<div class="stack">${field("Website URL", input("url", "", 'type="url" placeholder="https://yoursite.com/help"'))}
        <div class="seg" id="urlMode"><button class="on" data-v="crawl">Crawl the site</button><button data-v="url">Just this page</button></div>
        <div id="crawlOpts" class="grid-3">${field("Max pages", input("maxPages", 30, 'type="number" min="1" max="200"'))}${field("Only paths matching", input("include", "", 'placeholder="/help/ (regex)"'))}${field("Skip paths matching", input("exclude", "", 'placeholder="/blog/ (regex)"'))}</div>
        ${field("Keep it fresh", select("refresh", "never", [["never", "Don't re-fetch"], ["daily", "Re-fetch daily"], ["weekly", "Re-fetch weekly"]]))}
        <div class="hint">Uses the sitemap when there is one, otherwise follows links under this path. Pages that only render with JavaScript may come back empty.</div>
        <div id="jobProg" class="hint"></div>
        <div class="row"><span class="spacer"></span><button class="btn primary" id="kAdd">Import</button></div></div>`,
    notion: `<div class="stack">${field("Notion integration token", input("token", "", 'type="password" placeholder="secret_… or ntn_…"'), 'Create an internal integration at notion.so/my-integrations, then share the pages you want with it ("Connections" in the page menu).')}
        ${field("Max pages", input("maxPages", 50, 'type="number" min="1" max="200"'))}<div id="jobProg" class="hint"></div>
        <div class="row"><span class="spacer"></span><button class="btn primary" id="kAdd">Import from Notion</button></div></div>`,
    qa: `<div class="stack">${field("Question", input("question", "", 'placeholder="Do you ship internationally?"'))}${field("Answer", textarea("answer", "", 5, 'placeholder="Yes, to 40+ countries. Delivery takes 5–9 business days."'), "Use Q&amp;A for answers that must be exact. They rank above other content.")}<div class="row"><span class="spacer"></span><button class="btn primary" id="kAdd">Add Q&amp;A</button></div></div>`,
  };

  function runJob(btn, label, body) {
    return api("POST", `/api/agents/${agent.id}/sources`, body).then(({ jobId }) => new Promise((resolve) => {
      const off = onLive((ev, d) => {
        if (ev !== "job" || d.jobId !== jobId) return;
        if (d.status === "running") $("#jobProg").textContent = `Fetched ${d.done} page(s)… ${d.url ? esc(d.url).slice(0, 80) : ""}`;
        if (d.status === "done") { off(); reload(`Imported ${d.pages} pages`); resolve(); }
        if (d.status === "error") { off(); fail(new Error(d.error)); busy(btn, false, label); resolve(); }
      });
    }));
  }

  function show(kind) {
    $$("#kind button").forEach((b) => b.classList.toggle("on", b.dataset.k === kind));
    $("#kindForm").innerHTML = forms[kind];
    const add = $("#kAdd");
    const go = (label, body) => async () => {
      try { busy(add, true); await api("POST", `/api/agents/${agent.id}/sources`, body()); reload("Added"); } catch (e) { fail(e); busy(add, false, label); }
    };
    if (kind === "text") add.onclick = go("Add text", () => ({ type: "text", ...readForm($("#kindForm")) }));
    if (kind === "qa") add.onclick = go("Add Q&amp;A", () => ({ type: "qa", ...readForm($("#kindForm")) }));
    if (kind === "url") {
      let mode = "crawl";
      $("#urlMode").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.v; $$("#urlMode button").forEach((x) => x.classList.toggle("on", x === b)); $("#crawlOpts").hidden = mode !== "crawl"; };
      add.onclick = async () => {
        const f = readForm($("#kindForm"));
        if (!f.url) return fail(new Error("Enter a URL"));
        busy(add, true);
        if (mode === "url") return go("Import", () => ({ type: "url", url: f.url, refresh: f.refresh }))();
        $("#jobProg").textContent = "Starting crawl…";
        await runJob(add, "Import", { type: "crawl", ...f }).catch((e) => { fail(e); busy(add, false, "Import"); });
      };
    }
    if (kind === "notion") add.onclick = async () => { busy(add, true); $("#jobProg").textContent = "Reading your Notion pages…"; await runJob(add, "Import from Notion", { type: "notion", ...readForm($("#kindForm")) }).catch((e) => { fail(e); busy(add, false, "Import from Notion"); }); };
    if (kind === "file") {
      const drop = $("#drop");
      const upload = async (files) => {
        let n = 0;
        for (const f of files) {
          if (f.size > 10e6) { toast(`${f.name} is over 10 MB`, true); continue; }
          $("#fileProg").textContent = `Reading ${f.name}…`;
          const binary = /\.(pdf|docx)$/i.test(f.name);
          const data = binary ? await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(f); }) : await f.text();
          try { await api("POST", `/api/agents/${agent.id}/sources`, { type: "file", name: f.name, data, encoding: binary ? "base64" : "text" }); n++; }
          catch (e) { toast(`${f.name}: ${e.message}`, true); }
        }
        if (n) reload(`${n} file${n > 1 ? "s" : ""} added`); else $("#fileProg").textContent = "";
      };
      $("#kFile").onchange = (e) => upload([...e.target.files]);
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
      drop.ondragleave = () => drop.classList.remove("over");
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); upload([...e.dataTransfer.files]); };
    }
  }
  $("#kind").onclick = (e) => { const b = e.target.closest("button"); if (b) show(b.dataset.k); };
  show("text");
}

// ---------------- Procedures ----------------
async function procedures(page) {
  let list = structuredClone(agent.procedures);
  const draw = () => {
    page.innerHTML = `
      <div class="intro row wrap"><div style="flex:1;min-width:280px"><h2 class="section-title">Procedures</h2><p class="sub" style="margin:0">Step-by-step playbooks the agent follows exactly when a situation matches, like refunds, identity checks or cancellations. Write them as you'd brief a person: conditions, required steps, limits.</p></div>
        <button class="btn" id="fromTpl">Start from a template</button><button class="btn primary" id="addP">${ICON.plus} New procedure</button></div>
      <div class="stack" id="plist">${list.length ? list.map((p, i) => `
        <div class="card card-pad proc" data-i="${i}">
          <div class="row"><input class="input title-input" data-f="name" value="${esc(p.name)}" placeholder="Procedure name"/>${toggle("", p.enabled, "Enabled").replace('data-k=""', `data-f="enabled"`)}<button class="btn ghost sm danger" data-del="${i}">${ICON.trash}</button></div>
          <div style="margin-top:12px">${field("When to use it (trigger)", `<input class="input" data-f="trigger" value="${esc(p.trigger)}" placeholder="The customer wants a refund"/>`)}</div>
          <div style="margin-top:12px">${field("Steps", `<textarea class="textarea mono-ish" data-f="steps" rows="9" placeholder="1. Ask for the order number (required)\n2. …">${esc(p.steps)}</textarea>`, "Numbered steps. Mark must-do steps (Required), add conditions (If… then…) and limits at the end.")}</div>
        </div>`).join("") : `<div class="card"><div class="empty">No procedures yet. Start from a template, it's the fastest way.</div></div>`}</div>
      ${list.length ? `<div class="row sticky-save"><span class="hint">Changes are versioned. Test them in the Playground or Tests tab.</span><span class="spacer"></span><button class="btn primary" id="saveP">Save procedures</button></div>` : ""}`;
    const sync = () => $$(".proc").forEach((el) => { const p = list[+el.dataset.i]; for (const f of $$("[data-f]", el)) p[f.dataset.f] = f.type === "checkbox" ? f.checked : f.value; });
    $("#addP").onclick = () => { sync(); list.push({ name: "New procedure", trigger: "", steps: "", enabled: true }); draw(); };
    $("#fromTpl").onclick = () => {
      sync();
      modal({ title: "Procedure templates", wide: true, body: `<div class="stack">${state.catalog.procedureTemplates.map((t, i) => `<div class="tpl"><div><b>${esc(t.name)}</b><div class="hint">${esc(t.trigger)}</div></div><button class="btn sm" data-t="${i}">Use</button></div>`).join("")}</div>`,
        onOpen: (el) => el.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (!b) return; list.push({ ...state.catalog.procedureTemplates[+b.dataset.t], enabled: true }); el.remove(); draw(); toast("Template added. Adapt it, then save."); }) });
    };
    page.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { sync(); list.splice(+b.dataset.del, 1); draw(); }));
    if ($("#saveP")) $("#saveP").onclick = () => { sync(); save({ procedures: list, versionNote: "Edited procedures" }, "Procedures saved").then(() => { list = structuredClone(agent.procedures); draw(); }).catch(fail); };
  };
  draw();
}

// ---------------- Actions ----------------
const ACTION_FIELDS = {
  when: ["When to use it", "text", "e.g. The visitor asks about pricing for more than 50 seats"],
  target: ["Where tickets go", "select", null],
  fields: ["Form fields", "list", "name, email, phone, company"],
  title: ["Form title", "text", "Leave your details"],
  url: ["Booking link", "text", "https://calendly.com/you/30min"],
  calendlyToken: ["Calendly personal access token (optional: shows real open slots)", "secret", "eyJ…"],
  label: ["Card title", "text", "Book a demo"],
  webhookUrl: ["Slack incoming webhook URL", "secret", "https://hooks.slack.com/services/…"],
  shop: ["Store domain", "text", "your-store.myshopify.com"],
  token: ["Access token", "secret", ""],
  secretKey: ["Stripe secret key (restricted key recommended)", "secret", "rk_live_…"],
  allowCancel: ["Allow cancelling subscriptions (always asks the customer to confirm)", "bool"],
};
const escalateExtra = (target) => state.catalog.helpdeskTargets[target]?.fields || [];

async function actions(page) {
  let list = structuredClone(agent.actions);
  const types = state.catalog.actionTypes;
  const cfgField = (i, k, v) => {
    const [label, kind, ph] = ACTION_FIELDS[k] || [k, "text", ""];
    if (kind === "select") {
      const opts = k === "target" ? [["inbox", "Parley inbox only"], ...Object.entries(state.catalog.helpdeskTargets).map(([t, d]) => [t, `${d.label} (+ Parley inbox)`])] : ph;
      return field(label, `<select class="select" data-c="${k}">${opts.map(([val, lab]) => `<option value="${val}" ${(v || "inbox") === val ? "selected" : ""}>${lab}</option>`).join("")}</select>`);
    }
    if (kind === "bool") return `<label class="switch"><input type="checkbox" data-c="${k}" ${v ? "checked" : ""}/><div><b>${label}</b></div></label>`;
    if (kind === "list") return field(label, `<input class="input" data-c="${k}" data-list value="${esc((v || []).join(", "))}" placeholder="${esc(ph)}"/>`);
    return field(label, `<input class="input" data-c="${k}" ${kind === "secret" ? 'type="password" autocomplete="off"' : ""} value="${esc(v ?? "")}" placeholder="${esc(ph)}"/>`);
  };
  const customHttp = (c) => `
    <div class="grid-2 even">${field("Action name", `<input class="input" data-c="name" value="${esc(c.name || "")}" placeholder="Check order status"/>`)}${field("When to use it", `<input class="input" data-c="when" value="${esc(c.when || "")}" placeholder="The customer asks where their order is"/>`)}</div>
    ${field("What it does (the AI reads this)", `<input class="input" data-c="description" value="${esc(c.description || "")}" placeholder="Looks up shipping status for an order number"/>`)}
    <div><label class="label">Inputs the AI collects</label><div class="params">${(c.parameters || []).map((p, j) => `<div class="param" data-j="${j}"><input class="input" data-p="name" value="${esc(p.name)}" placeholder="order_id"/><select class="select" data-p="type">${["string", "number", "boolean"].map((t) => `<option ${p.type === t ? "selected" : ""}>${t}</option>`).join("")}</select><input class="input" data-p="description" value="${esc(p.description || "")}" placeholder="What it is"/><label class="chk"><input type="checkbox" data-p="required" ${p.required ? "checked" : ""}/> required</label><button class="btn ghost sm" data-rmp="${j}">✕</button></div>`).join("")}</div><button class="btn sm" data-addp style="margin-top:8px">${ICON.plus} Add input</button></div>
    <div class="grid-method">${field("Method", `<select class="select" data-c="method">${["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => `<option ${c.method === m ? "selected" : ""}>${m}</option>`).join("")}</select>`)}${field("URL", `<input class="input mono" data-c="url" value="${esc(c.url || "")}" placeholder="https://api.yoursite.com/orders/{{order_id}}"/>`)}</div>
    ${field("Headers (one per line, Name: value)", `<textarea class="textarea mono" data-c="headers" rows="2" placeholder="Authorization: Bearer sk_…">${esc(Object.entries(c.headers || {}).map(([k, v]) => `${k}: ${v}`).join("\n"))}</textarea>`)}
    ${field("JSON body (POST/PUT)", `<textarea class="textarea mono" data-c="body" rows="3" placeholder='{"order": "{{order_id}}", "email": "{{contact.email}}"}'>${esc(c.body || "")}</textarea>`, "Use {{input}} for collected inputs, {{contact.email}} / {{contact.userId}} for the verified visitor.")}
    <div class="grid-2 even">${field("Use only this part of the response", `<input class="input mono" data-c="responsePath" value="${esc(c.responsePath || "")}" placeholder="data.order (optional)"/>`)}<div style="padding-top:22px"><label class="switch"><input type="checkbox" data-c="requireConfirmation" ${c.requireConfirmation ? "checked" : ""}/><div><b>Ask the customer to confirm first</b><span>Use for anything that changes data or costs money.</span></div></label></div></div>`;

  const draw = () => {
    page.innerHTML = `
      <div class="intro row wrap"><div style="flex:1;min-width:280px"><h2 class="section-title">Actions</h2><p class="sub" style="margin:0">Things the agent can <b>do</b> during a conversation. It decides when to use each one from the description you give it.</p></div>
        <div class="menu-wrap"><button class="btn primary" id="addA">${ICON.plus} Add action</button><div class="menu" id="addMenu" hidden>${Object.entries(types).map(([k, t]) => `<button data-type="${k}"><b>${esc(t.label)}</b><span>${esc(t.description)}</span></button>`).join("")}</div></div></div>
      <div class="card card-pad muted-card"><b>Always on:</b> rich replies with buttons, cards, product lists, forms and status trackers on the website widget. The agent uses these when they help.</div>
      <div class="stack" id="alist" style="margin-top:16px">${list.map((a, i) => {
        const t = types[a.type] || { label: a.type, fields: [] };
        const c = a.config || {};
        const body = a.type === "custom_http" ? customHttp(c) : `<div class="grid-2 even">${t.fields.map((k) => cfgField(i, k, c[k])).join("")}${a.type === "escalate" ? escalateExtra(c.target).map(([k, l, kind]) => field(l, `<input class="input" data-c="${k}" ${kind === "secret" ? 'type="password" autocomplete="off"' : ""} value="${esc(c[k] || "")}"/>`)).join("") : ""}</div>${a.type === "escalate" && state.catalog.helpdeskTargets[c.target]?.note ? `<p class="hint">${esc(state.catalog.helpdeskTargets[c.target].note)}</p>` : ""}`;
        return `<div class="card card-pad act ${a.enabled ? "" : "off"}" data-i="${i}">
          <div class="row"><div style="flex:1"><b>${esc(a.type === "custom_http" ? c.name || "Custom API action" : t.label)}</b><div class="hint" style="margin:2px 0 0">${esc(t.description)}</div></div>
            <label class="switch"><input type="checkbox" data-en ${a.enabled ? "checked" : ""}/><div><b>${a.enabled ? "On" : "Off"}</b></div></label>
            <button class="btn ghost sm danger" data-del="${i}">${ICON.trash}</button></div>
          <div class="act-body" style="margin-top:14px">${body}</div></div>`;
      }).join("") || '<div class="card"><div class="empty">No actions yet.</div></div>'}</div>
      <div class="row sticky-save"><span class="hint">Secrets are stored on your server and shown masked.</span><span class="spacer"></span><button class="btn primary" id="saveA">Save actions</button></div>`;

    const sync = () => $$(".act").forEach((el) => {
      const a = list[+el.dataset.i];
      a.enabled = $("[data-en]", el).checked;
      a.config ||= {};
      for (const f of $$("[data-c]", el)) {
        let v = f.type === "checkbox" ? f.checked : f.value;
        if (f.dataset.list !== undefined) v = v.split(",").map((s) => s.trim()).filter(Boolean);
        if (f.dataset.c === "headers") v = Object.fromEntries(v.split("\n").map((l) => l.split(/:(.*)/s).map((s) => s?.trim())).filter(([k, val]) => k && val));
        a.config[f.dataset.c] = v;
      }
      if (a.type === "custom_http") a.config.parameters = $$(".param", el).map((p) => ({ name: $("[data-p=name]", p).value.trim(), type: $("[data-p=type]", p).value, description: $("[data-p=description]", p).value, required: $("[data-p=required]", p).checked })).filter((p) => p.name);
    });
    $("#addA").onclick = () => ($("#addMenu").hidden = !$("#addMenu").hidden);
    $("#addMenu").onclick = (e) => { const b = e.target.closest("[data-type]"); if (!b) return; sync(); list.push({ type: b.dataset.type, enabled: true, config: b.dataset.type === "custom_http" ? { method: "GET", parameters: [] } : {} }); draw(); };
    page.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { sync(); list.splice(+b.dataset.del, 1); draw(); }));
    page.querySelectorAll("[data-addp]").forEach((b) => (b.onclick = () => { sync(); const a = list[+b.closest(".act").dataset.i]; a.config.parameters = [...(a.config.parameters || []), { name: "", type: "string", required: true }]; draw(); }));
    page.querySelectorAll("[data-rmp]").forEach((b) => (b.onclick = () => { sync(); const a = list[+b.closest(".act").dataset.i]; a.config.parameters.splice(+b.dataset.rmp, 1); draw(); }));
    page.querySelectorAll("[data-c=target]").forEach((s) => (s.onchange = () => { sync(); draw(); }));
    $("#saveA").onclick = () => { sync(); save({ actions: list, versionNote: "Edited actions" }, "Actions saved").then(() => { list = structuredClone(agent.actions); draw(); }).catch(fail); };
  };
  draw();
}

// ---------------- Appearance ----------------
const PALETTE = ["#FF5B37", "#E8A317", "#1F9D6B", "#0F8B8D", "#2563EB", "#6D4AFF", "#D9468F", "#17150F"];
const AVATARS = { spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/></svg>', chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>', bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>', leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15"/><path d="M5 19l7-7"/></svg>', letter: "Aa" };
const LANGS = [["auto", "Match the visitor"], ["English", "English"], ["Hindi", "Hindi"], ["Spanish", "Spanish"], ["French", "French"], ["German", "German"], ["Portuguese", "Portuguese"], ["Arabic", "Arabic"], ["Japanese", "Japanese"], ["Chinese", "Chinese"]];

async function appearance(page) {
  const a = structuredClone(agent.appearance);
  const starters = [...(a.starters || []), "", "", "", ""].slice(0, 4);
  page.innerHTML = `<div class="grid-2">
    <div class="stack">
      <div class="card card-pad stack">
        <div><h2>Identity</h2></div>
        ${field("Display name", `<input class="input" id="aName" value="${esc(a.displayName)}"/>`)}
        <div><label class="label">Avatar</label><div class="avatars" id="aAv">${Object.entries(AVATARS).map(([k, svg]) => `<button class="av ${a.avatar === k ? "on" : ""}" data-av="${k}" aria-label="${k}">${svg}</button>`).join("")}</div></div>
        ${field("Welcome message", `<textarea class="textarea" id="aWelcome" rows="3">${esc(a.welcome)}</textarea>`)}
        <div><label class="label">Suggested questions</label><div class="stack" style="gap:8px">${starters.map((s, i) => `<input class="input" data-st="${i}" value="${esc(s)}" placeholder="Suggested question ${i + 1}"/>`).join("")}</div></div>
        ${field("Input placeholder", `<input class="input" id="aPh" value="${esc(a.placeholder)}"/>`)}
        ${field("Reply language", `<select class="select" id="aLang">${LANGS.map(([v, l]) => `<option value="${v}" ${a.language === v ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
      </div>
      <div class="card card-pad stack">
        <div><h2>Style</h2></div>
        <div><label class="label">Accent colour</label><div class="swatches" id="aSw">${PALETTE.map((c) => `<button class="sw ${a.accent.toLowerCase() === c.toLowerCase() ? "on" : ""}" style="background:${c}" data-c="${c}" aria-label="${c}"></button>`).join("")}<input type="color" class="sw-custom" id="aCustom" value="${esc(a.accent)}"/></div></div>
        <div class="row wrap" style="gap:28px">
          <div><label class="label">Theme</label><div class="seg" id="aTheme"><button data-v="light" class="${a.theme !== "dark" ? "on" : ""}">Light</button><button data-v="dark" class="${a.theme === "dark" ? "on" : ""}">Dark</button></div></div>
          <div><label class="label">Bubble position</label><div class="seg" id="aPos"><button data-v="left" class="${a.position === "left" ? "on" : ""}">Left</button><button data-v="right" class="${a.position !== "left" ? "on" : ""}">Right</button></div></div>
        </div>
        ${field("Bubble call-out (optional)", `<input class="input" id="aLabel" value="${esc(a.bubbleLabel || "")}" placeholder="Questions? Ask me"/>`)}
      </div>
      <div class="card card-pad stack">
        <div><h2>Features</h2></div>
        <label class="switch"><input type="checkbox" id="fVoice" ${a.voiceInput ? "checked" : ""}/><div><b>Voice input</b><span>Visitors can speak instead of type (uses the browser's speech recognition).</span></div></label>
        <label class="switch"><input type="checkbox" id="fSrc" ${a.showSources ? "checked" : ""}/><div><b>Show sources</b><span>Cite the pages and documents each answer used.</span></div></label>
        <label class="switch"><input type="checkbox" id="fFb" ${a.collectFeedback ? "checked" : ""}/><div><b>Collect feedback</b><span>Thumbs up/down on answers and a rating when a ticket is resolved.</span></div></label>
      </div>
      <div class="row sticky-save"><span class="spacer"></span><button class="btn ghost" id="aRevert">Revert</button><button class="btn primary" id="aSave">Save appearance</button></div>
    </div>
    ${previewFrame()}
  </div>`;
  bindPreview();
  const frame = $("#pv");
  const push = () => frame.contentWindow?.postMessage({ type: "parley:appearance", appearance: a }, location.origin);
  frame.addEventListener("load", () => setTimeout(push, 200));
  const seg = (id, key) => ($(id).onclick = (e) => { const b = e.target.closest("button"); if (!b) return; a[key] = b.dataset.v; $$(`${id} button`).forEach((x) => x.classList.toggle("on", x === b)); push(); });
  seg("#aTheme", "theme"); seg("#aPos", "position");
  $("#aSw").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; a.accent = b.dataset.c; $("#aCustom").value = a.accent; $$("#aSw .sw").forEach((x) => x.classList.toggle("on", x === b)); push(); };
  $("#aCustom").oninput = (e) => { a.accent = e.target.value; $$("#aSw .sw").forEach((x) => x.classList.remove("on")); push(); };
  $("#aAv").onclick = (e) => { const b = e.target.closest("[data-av]"); if (!b) return; a.avatar = b.dataset.av; $$("#aAv .av").forEach((x) => x.classList.toggle("on", x === b)); push(); };
  const bind = (sel, key) => ($(sel).oninput = (e) => { a[key] = e.target.value; push(); });
  bind("#aName", "displayName"); bind("#aWelcome", "welcome"); bind("#aPh", "placeholder"); bind("#aLabel", "bubbleLabel");
  $("#aLang").onchange = (e) => (a.language = e.target.value);
  $("#fVoice").onchange = (e) => { a.voiceInput = e.target.checked; push(); };
  $("#fSrc").onchange = (e) => { a.showSources = e.target.checked; push(); };
  $("#fFb").onchange = (e) => { a.collectFeedback = e.target.checked; push(); };
  $$("[data-st]").forEach((inp) => (inp.oninput = () => { a.starters = $$("[data-st]").map((x) => x.value.trim()).filter(Boolean); push(); }));
  $("#aRevert").onclick = () => appearance(page);
  $("#aSave").onclick = () => save({ appearance: a, versionNote: "Edited appearance" }, "Appearance saved").catch(fail);
}

// ---------------- Channels ----------------
const CHANNELS = {
  slack: { name: "Slack", desc: "Answers DMs and @mentions in your workspace, in threads.", fields: [["botToken", "Bot token (xoxb-…)", "secret"], ["signingSecret", "Signing secret", "secret"]],
    steps: (base) => `1. Create an app at <a href="https://api.slack.com/apps" target="_blank" rel="noopener">api.slack.com/apps</a> → From scratch.<br>2. <b>OAuth & Permissions</b>: add bot scopes <code>chat:write</code>, <code>app_mentions:read</code>, <code>im:history</code>, then install and copy the Bot token.<br>3. <b>Basic Information</b>: copy the Signing secret.<br>4. <b>Event Subscriptions</b>: enable, set Request URL to <code>${base}/events</code>, subscribe to <code>app_mention</code> and <code>message.im</code>.` },
  whatsapp: { name: "WhatsApp", desc: "Replies to WhatsApp messages via the Meta Cloud API.", fields: [["phoneNumberId", "Phone number ID", "text"], ["accessToken", "Access token", "secret"], ["appSecret", "App secret", "secret"]],
    steps: (base, c) => `1. In <a href="https://developers.facebook.com/apps" target="_blank" rel="noopener">Meta for Developers</a>, add the WhatsApp product to your app.<br>2. Copy the Phone number ID and a permanent access token (System user).<br>3. App settings → Basic: copy the App secret.<br>4. WhatsApp → Configuration → Webhook: Callback URL <code>${base}/webhook</code>, Verify token <code>${esc(c.verifyToken || "(save first)")}</code>, subscribe to <code>messages</code>.` },
  messenger: { name: "Messenger", desc: "Answers your Facebook Page's messages.", fields: [["accessToken", "Page access token", "secret"], ["appSecret", "App secret", "secret"]],
    steps: (base, c) => `1. Add Messenger to your Meta app and connect your Page; generate a Page access token.<br>2. Webhook Callback URL <code>${base}/webhook</code>, Verify token <code>${esc(c.verifyToken || "(save first)")}</code>, subscribe to <code>messages</code>.` },
  instagram: { name: "Instagram", desc: "Answers Instagram DMs for a professional account linked to your Page.", fields: [["accessToken", "Page access token (IG-linked)", "secret"], ["appSecret", "App secret", "secret"]],
    steps: (base, c) => `1. Link your Instagram professional account to a Facebook Page and add Instagram to your Meta app.<br>2. Webhook Callback URL <code>${base}/webhook</code>, Verify token <code>${esc(c.verifyToken || "(save first)")}</code>, subscribe to <code>messages</code>.` },
  telegram: { name: "Telegram", desc: "Runs a Telegram bot. Free and the quickest channel to try.", fields: [["botToken", "Bot token from @BotFather", "secret"]],
    steps: () => `1. Message <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a> → <code>/newbot</code> and copy the token.<br>2. Paste it here, turn the channel on and save. Parley registers its webhook automatically (needs a public <code>PUBLIC_URL</code>).` },
  email: { name: "Email", desc: "Reads your support inbox and replies in the same thread.", fields: [["imapHost", "IMAP host", "text", "imap.gmail.com"], ["imapPort", "IMAP port", "text", "993"], ["imapUser", "Mailbox user", "text"], ["imapPass", "Mailbox password / app password", "secret"], ["smtpHost", "SMTP host", "text", "smtp.gmail.com"], ["smtpPort", "SMTP port", "text", "587"], ["fromName", "From name", "text", "Acme Support"], ["fromAddress", "From address", "text", "support@acme.com"]],
    steps: (base, c) => `Checks the inbox every minute for unread mail, skips auto-replies, newsletters and no-reply senders, and replies in-thread. For Gmail, create an <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">app password</a>.<br>Prefer webhooks? Point Postmark/Mailgun/SendGrid inbound parsing at <code>${base}/inbound?token=${esc(c.inboundToken || "(save first)")}</code>.` },
  voice: { name: "Phone & SMS", desc: "Answers calls with a natural voice and transfers to a person when needed. Also answers SMS.", fields: [["accountSid", "Twilio Account SID", "text"], ["authToken", "Twilio Auth token", "secret"], ["fromNumber", "Your Twilio number", "text", "+1…"], ["transferNumber", "Transfer calls to", "text", "+1… (your team)"], ["greeting", "Greeting", "text"], ["voice", "Voice", "text", "Polly.Joanna-Neural"], ["language", "Speech language", "text", "en-US"], ["maxMinutes", "Max call length (minutes)", "text", "10"], ["voicemail", "Voicemail message for outbound calls (optional)", "text", "Hi, this is Acme calling about your order…"]],
    steps: (base) => `In the <a href="https://console.twilio.com" target="_blank" rel="noopener">Twilio console</a>, open your number:<br>• Voice → A call comes in → Webhook <code>${base.replace("/channels/voice/", "/channels/voice/")}/incoming</code> (POST)<br>• Messaging → A message comes in → <code>${base.replace("/channels/voice/", "/channels/sms/")}</code> (POST)<br>Outbound calls (from the Inbox, Leads, the API or MCP) need a public <code>PUBLIC_URL</code>; machine-answered calls get your voicemail message.` },
};

async function channels(page) {
  const origin = location.origin;
  const script = `<script src="${origin}/embed.js" data-agent="${agent.id}" defer></script>`;
  const identify = `<script>
  window.Parley = window.Parley || { q: [], identify(u) { this.q.push(u) } };
  Parley.identify({
    userId: "123",               // your user's id
    email: "ana@example.com",
    name: "Ana",
    hash: "<HMAC_SHA256(secret, userId)>"  // compute on your server
  });
</script>`;
  const node = `// Node.js (server)
const hash = require("crypto").createHmac("sha256", process.env.PARLEY_IDENTITY_SECRET).update(user.id).digest("hex");`;
  const sec = agent.security;
  page.innerHTML = `
    ${/localhost|127\.0\.0\.1/.test(origin) ? `<div class="card card-pad note-warn"><b>Running locally.</b> Snippets and webhook URLs point at ${esc(origin)}, which only works on this computer. Deploy Parley with a public <code>PUBLIC_URL</code> for channels to receive messages.</div>` : ""}
    <div class="card card-pad">
      <div class="row"><div style="flex:1"><h2>Website</h2><p class="sub" style="margin:0">A chat bubble on every page. Paste before <code>&lt;/body&gt;</code>.</p></div><a class="btn sm" href="/demo.html?agent=${agent.id}" target="_blank" rel="noopener">Try on a sample site ↗</a></div>
      <div class="code" style="margin-top:14px">${esc(script)}<button class="btn sm" data-copy="script">Copy</button></div>
      <p class="hint">JS API: <code>Parley.open()</code> · <code>Parley.close()</code> · <code>Parley.toggle()</code>. Add <code>data-open="true"</code> to open on load. Share link: <a href="/widget/${agent.id}" target="_blank">${esc(origin)}/widget/${agent.id}</a></p>
      <details class="more"><summary>Inline chat (iframe)</summary><div class="code">${esc(`<iframe src="${origin}/widget/${agent.id}" style="width:100%;height:640px;border:0;border-radius:16px"></iframe>`)}<button class="btn sm" data-copy="iframe">Copy</button></div></details>
      <details class="more"><summary>Identify signed-in users (identity verification)</summary>
        <p class="hint">Verified users let actions use account data safely (orders, subscriptions). Sign the user id on your server with this secret, never in the browser.</p>
        <div class="row"><input class="input mono" readonly value="${esc(sec.identitySecret)}" style="flex:1"/><button class="btn sm" data-copy="secret">Copy secret</button>${can("settings.manage") ? `<button class="btn sm" id="rotate">Rotate</button>` : ""}</div>
        <div class="code" style="margin-top:10px">${esc(identify)}<button class="btn sm" data-copy="identify">Copy</button></div>
        <div class="code" style="margin-top:10px">${esc(node)}</div>
      </details>
      <details class="more"><summary>Security: allowed domains, rate limit</summary>
        <div class="stack" style="margin-top:10px">
          ${field("Allowed domains", `<textarea class="textarea" id="domains" rows="3" placeholder="acme.com\nhelp.acme.com">${esc(sec.allowedDomains.join("\n"))}</textarea>`, "Only these sites (and their subdomains) can embed the chat. Leave empty to allow any site.")}
          <div class="grid-2 even">${field("Messages per visitor per minute", `<input class="input" id="rate" type="number" min="1" max="200" value="${sec.rateLimitPerMinute}"/>`)}<div style="padding-top:22px"><label class="switch"><input type="checkbox" id="reqId" ${sec.requireIdentity ? "checked" : ""}/><div><b>Only verified users can chat</b></div></label></div></div>
          <div class="row"><span class="spacer"></span><button class="btn primary" id="saveSec">Save security</button></div>
        </div>
      </details>
    </div>
    <div class="grid-2 even" style="margin-top:16px">${Object.entries(CHANNELS).map(([k, ch]) => {
      const c = agent.channels[k] || {};
      const base = `${origin}/channels/${k}/${agent.id}`;
      return `<div class="card card-pad chan" data-ch="${k}">
        <div class="row"><div style="flex:1"><h2>${ch.name}</h2><p class="sub" style="margin:0">${ch.desc}</p></div>${c.enabled ? '<span class="pill ok">Connected</span>' : '<span class="pill">Off</span>'}</div>
        <details class="more" ${c.enabled ? "" : ""}><summary>Set up</summary>
          <p class="hint steps">${ch.steps(base, c)}</p>
          <div class="grid-2 even">${ch.fields.map(([f, l, kind, ph]) => field(l, `<input class="input" data-f="${f}" ${kind === "secret" ? 'type="password" autocomplete="off"' : ""} value="${esc(c[f] || "")}" placeholder="${esc(ph || "")}"/>`)).join("")}</div>
          ${k === "voice" ? `<label class="switch" style="margin-top:10px"><input type="checkbox" data-f="record" ${c.record ? "checked" : ""}/><div><b>Record calls</b><span>Recordings are stored in your Twilio account.</span></div></label>` : ""}
          ${c.lastError ? `<div class="error" style="margin-top:8px">Last error: ${esc(c.lastError)}</div>` : c.lastPollAt ? `<div class="hint">Last checked ${ago(c.lastPollAt)}</div>` : ""}
          ${c.username ? `<div class="hint">Bot: <a href="https://t.me/${esc(c.username)}" target="_blank">@${esc(c.username)}</a></div>` : ""}
          <div class="row" style="margin-top:12px"><label class="switch"><input type="checkbox" data-f="enabled" ${c.enabled ? "checked" : ""}/><div><b>Enabled</b></div></label><span class="spacer"></span><button class="btn primary sm" data-save="${k}">Save</button></div>
        </details></div>`;
    }).join("")}
      <div class="card card-pad"><h2>API & MCP</h2><p class="sub">Chat with this agent from your own code, or connect Claude/ChatGPT to your whole workspace via MCP.</p>
        <div class="code">${esc(`curl ${origin}/api/v1/chat \\\n  -H "Authorization: Bearer prl_…" \\\n  -H "Content-Type: application/json" \\\n  -d '{"agentId":"${agent.id}","message":"Hi"}'`)}</div>
        <p class="hint">Create keys and see full docs under <a href="#/settings/api">Settings → API &amp; MCP</a>.</p></div>
    </div>`;

  const texts = { script, identify, iframe: `<iframe src="${origin}/widget/${agent.id}" style="width:100%;height:640px;border:0;border-radius:16px"></iframe>`, secret: sec.identitySecret };
  page.addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.copy) copy(texts[b.dataset.copy]);
      if (b.id === "rotate" && await confirmDialog("Rotate identity secret?", "Signed-in users stay unverified until your server uses the new secret.", "Rotate")) { await api("POST", `/api/agents/${agent.id}/rotate-secret`); agent = await api("GET", `/api/agents/${agent.id}`); channels(page); toast("Secret rotated"); }
      if (b.id === "saveSec") { await save({ security: { allowedDomains: $("#domains").value.split(/\s+/).filter(Boolean), rateLimitPerMinute: Number($("#rate").value) || 20, requireIdentity: $("#reqId").checked } }, "Security saved"); }
      if (b.dataset.save) {
        const card = b.closest(".chan");
        const body = Object.fromEntries($$("[data-f]", card).map((f) => [f.dataset.f, f.type === "checkbox" ? f.checked : f.value.trim()]));
        b.disabled = true;
        const r = await api("PUT", `/api/agents/${agent.id}/channels/${b.dataset.save}`, body);
        agent = await api("GET", `/api/agents/${agent.id}`);
        toast(r.username ? `Connected @${r.username}` : "Channel saved");
        channels(page);
      }
    } catch (err) { fail(err); b.disabled = false; }
  });
}

// ---------------- Tests ----------------
async function tests(page) {
  let list = structuredClone(agent.tests);
  let runs = await api("GET", `/api/agents/${agent.id}/test-runs`);
  const draw = () => {
    page.innerHTML = `
      <div class="intro row wrap"><div style="flex:1;min-width:280px"><h2 class="section-title">Tests</h2><p class="sub" style="margin:0">Check everyday questions and edge cases before customers hit them. <b>Q&amp;A tests</b> ask one question; <b>simulations</b> let an AI play a customer with a goal. An AI judge grades each against your expectation. Actions that change data are simulated.</p></div>
        <button class="btn" id="addQ">${ICON.plus} Q&amp;A test</button><button class="btn" id="addS">${ICON.plus} Simulation</button><button class="btn accent" id="runAll" ${list.length ? "" : "disabled"}>Run all</button></div>
      <div id="prog" class="hint"></div>
      <div class="stack" id="tlist">${list.map((t, i) => `<div class="card card-pad test" data-i="${i}">
        <div class="row"><span class="pill">${t.kind === "simulation" ? "Simulation" : "Q&A"}</span><input class="input title-input" data-f="name" value="${esc(t.name)}" placeholder="Test name"/><button class="btn ghost sm" data-run="${i}">Run</button><button class="btn ghost sm danger" data-del="${i}">${ICON.trash}</button></div>
        <div class="grid-2 even" style="margin-top:12px">
          ${t.kind === "simulation"
            ? field("Customer persona", `<input class="input" data-f="persona" value="${esc(t.persona)}" placeholder="An impatient customer on mobile"/>`) + field("Customer's goal", `<input class="input" data-f="goal" value="${esc(t.goal)}" placeholder="Return a damaged item from order #1001"/>`)
            : field("Question", `<input class="input" data-f="question" value="${esc(t.question)}" placeholder="How long do refunds take?"/>`) + "<div></div>"}
        </div>
        <div style="margin-top:12px">${field("Expected behaviour", `<input class="input" data-f="expected" value="${esc(t.expected)}" placeholder="Says refunds take 5–7 business days; doesn't promise a faster refund"/>`)}</div>
      </div>`).join("") || '<div class="card"><div class="empty">No tests yet. Add a few for your most common and most risky questions.</div></div>'}</div>
      ${list.length ? `<div class="row sticky-save"><span class="spacer"></span><button class="btn primary" id="saveT">Save tests</button></div>` : ""}
      <h2 class="section-title" style="margin-top:28px">Recent runs</h2>
      <div class="stack">${runs.map((r) => `<div class="card"><details class="run"><summary><span class="pill ${r.passed === r.total ? "ok" : "bad"}">${r.passed}/${r.total} passed</span><b>${esc(r.label)}</b><span class="hint" style="margin:0">${ago(r.at)}</span></summary>
        <div class="stack" style="padding:0 18px 18px">${r.results.map((x) => `<div class="result ${x.pass ? "ok" : "bad"}"><div><b>${x.pass ? "✓" : "✗"} ${esc(x.name)}</b> <span class="hint" style="margin:0">${esc(x.reason)}</span></div>
          ${x.turns.length ? `<div class="mini-transcript">${x.turns.map((t) => `<div class="${t.role}"><span>${t.role === "user" ? "Customer" : "Agent"}</span>${t.role === "agent" ? markdown(t.text) : esc(t.text)}${t.tools?.length ? `<div class="hint">Actions: ${t.tools.map((z) => esc(z.tool)).join(", ")}</div>` : ""}</div>`).join("")}</div>` : ""}</div>`).join("")}</div></details></div>`).join("") || '<div class="hint">No runs yet.</div>'}</div>`;

    const sync = () => $$(".test").forEach((el) => { const t = list[+el.dataset.i]; for (const f of $$("[data-f]", el)) t[f.dataset.f] = f.value; });
    $("#addQ").onclick = () => { sync(); list.push({ kind: "qa", name: "", question: "", expected: "" }); draw(); };
    $("#addS").onclick = () => { sync(); list.push({ kind: "simulation", name: "", persona: "", goal: "", expected: "", maxTurns: 4 }); draw(); };
    page.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => { sync(); list.splice(+b.dataset.del, 1); draw(); }));
    const saveTests = async () => { sync(); await save({ tests: list }, "Tests saved"); list = structuredClone(agent.tests); };
    if ($("#saveT")) $("#saveT").onclick = () => saveTests().then(draw).catch(fail);
    const run = async (ids) => {
      try {
        await saveTests();
        const { jobId } = await api("POST", `/api/agents/${agent.id}/tests/run`, { testIds: ids, label: ids ? "Single test" : "All tests" });
        $("#prog").innerHTML = '<span class="spin"></span> Running tests…';
        const off = onLive(async (ev, d) => {
          if (ev !== "job" || d.jobId !== jobId) return;
          if (d.status === "running") $("#prog").innerHTML = `<span class="spin"></span> Running ${d.done + 1}/${d.total}: ${esc(d.name || "")}`;
          if (d.status === "done" || d.status === "error") { off(); runs = await api("GET", `/api/agents/${agent.id}/test-runs`); draw(); if (d.status === "error") fail(new Error(d.error)); else toast(`${d.passed}/${d.total} passed`); }
        });
      } catch (e) { fail(e); }
    };
    $("#runAll").onclick = () => run();
    page.querySelectorAll("[data-run]").forEach((b) => (b.onclick = async () => { sync(); await saveTests().catch(fail); run([agent.tests[+b.dataset.run]?.id].filter(Boolean)); }));
  };
  draw();
}

// ---------------- Versions ----------------
async function versions(page) {
  const list = agent.versions.slice().reverse();
  page.innerHTML = `<div class="intro"><h2 class="section-title">Version history</h2><p class="sub">Every change to instructions, procedures, actions or appearance saves the previous version. Roll back any time.</p></div>
    <div class="card">${list.length ? list.map((v) => `<div class="source"><div class="grow"><div class="t">${esc(v.note)}</div><div class="d">${new Date(v.at).toLocaleString()} · ${esc(memberName(v.by))}</div></div>
      <button class="btn ghost sm" data-view="${v.id}">View</button>${can("agents.manage") ? `<button class="btn sm" data-restore="${v.id}">Restore</button>` : ""}</div>`).join("") : '<div class="empty">No earlier versions yet.</div>'}</div>`;
  page.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    try {
      if (b.dataset.view) {
        const v = await api("GET", `/api/agents/${agent.id}/versions/${b.dataset.view}`);
        const s = v.snapshot;
        modal({ title: v.note, wide: true, body: `<div class="stack"><div><span class="eyebrow">Instructions</span><pre class="preview-text">${esc(s.instructions)}</pre></div>
          <div><span class="eyebrow">Procedures</span><div>${(s.procedures || []).map((p) => esc(p.name)).join(", ") || "None"}</div></div>
          <div><span class="eyebrow">Actions</span><div>${(s.actions || []).filter((a) => a.enabled).map((a) => esc(a.type)).join(", ") || "None"}</div></div></div>` });
      }
      if (b.dataset.restore && await confirmDialog("Restore this version?", "The current settings are saved as a new version first, so you can undo this.", "Restore", "primary")) {
        agent = await api("POST", `/api/agents/${agent.id}/versions/${b.dataset.restore}/restore`);
        toast("Version restored"); versions(page);
      }
    } catch (err) { fail(err); }
  };
}

// ---------------- Settings ----------------
async function settings(page) {
  page.innerHTML = `<div class="stack narrow">
    <div class="card card-pad stack">
      <h2>General</h2>
      ${field("Agent name", `<input class="input" id="sName" value="${esc(agent.name)}"/>`, "Only your team sees this. Visitors see the display name from Appearance.")}
      <label class="switch"><input type="checkbox" id="sLive" ${agent.status !== "paused" ? "checked" : ""}/><div><b>Agent is live</b><span>Turn off to pause it on every channel.</span></div></label>
      <div class="row"><span class="spacer"></span><button class="btn primary" id="sSave">Save</button></div>
    </div>
    <div class="card card-pad row wrap"><div style="flex:1;min-width:240px"><h2>Duplicate</h2><p class="sub" style="margin:0">Copy knowledge, procedures, actions and appearance into a new agent (channels aren't copied).</p></div><button class="btn" id="sDup">Duplicate agent</button></div>
    <div class="card card-pad danger-zone row wrap"><div style="flex:1;min-width:240px"><h2>Delete agent</h2><p class="sub" style="margin:0">Removes the agent, its knowledge and conversations. Embedded bubbles and channels stop working.</p></div><button class="btn danger" id="sDel">Delete agent</button></div>
  </div>`;
  $("#sSave").onclick = () => save({ name: $("#sName").value.trim() || agent.name, status: $("#sLive").checked ? "live" : "paused" }).then(() => renderAgent($("#main"), agent.id, "settings")).catch(fail);
  $("#sDup").onclick = async () => { try { const c = await api("POST", `/api/agents/${agent.id}/duplicate`); location.hash = `#/agents/${c.id}/settings`; toast("Agent duplicated"); } catch (e) { fail(e); } };
  $("#sDel").onclick = () => modal({ title: "Delete agent", body: `<p style="margin:0 0 12px">Type <b>${esc(agent.name)}</b> to confirm.</p><input class="input" id="delName"/>`,
    actions: [{ label: "Cancel" }, { label: "Delete forever", kind: "danger", run: async (el) => { if ($("#delName", el).value !== agent.name) throw new Error("Name doesn't match"); await api("DELETE", `/api/agents/${agent.id}`); location.hash = "#/"; toast("Agent deleted"); } }] });
}
