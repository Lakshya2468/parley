import { markdown, esc } from "./md.js";

const agentId = location.pathname.split("/").filter(Boolean).pop();
const params = new URLSearchParams(location.search);
const embedded = params.get("embed") === "1";
const preview = params.get("preview") === "1";
const channel = preview ? "playground" : "web";
if (embedded) document.body.classList.add("embedded");

const $ = (id) => document.getElementById(id);
const log = $("log"), form = $("form"), input = $("input"), send = $("send");
const storeKey = `parley:${agentId}:${channel}`;

// ---------- i18n ----------
const I18N = {
  en: { placeholder: "Type your question…", online: "Online · replies instantly", demo: "Demo mode · retrieval only", human: "Talk to a person", waiting: "A teammate will reply here.", rate: "How did we do?", thanks: "Thanks for your feedback!", comment: "Anything to add? (optional)", submit: "Send", confirm: "Confirm", cancel: "Cancel", confirmed: "Confirmed", cancelled: "Cancelled", powered: "Powered by", sent: "Sent", teammate: "Teammate", newChat: "New conversation", error: "Couldn't reach the assistant.", listening: "Listening…" },
  es: { placeholder: "Escribe tu pregunta…", online: "En línea · responde al instante", human: "Hablar con una persona", waiting: "Un compañero responderá aquí.", rate: "¿Qué tal lo hicimos?", thanks: "¡Gracias por tu opinión!", comment: "¿Algo más? (opcional)", submit: "Enviar", confirm: "Confirmar", cancel: "Cancelar", confirmed: "Confirmado", cancelled: "Cancelado", powered: "Con tecnología de", sent: "Enviado", teammate: "Agente", listening: "Escuchando…" },
  fr: { placeholder: "Posez votre question…", online: "En ligne · répond instantanément", human: "Parler à une personne", waiting: "Un collègue va répondre ici.", rate: "Comment avons-nous fait ?", thanks: "Merci pour votre avis !", comment: "Un commentaire ? (facultatif)", submit: "Envoyer", confirm: "Confirmer", cancel: "Annuler", confirmed: "Confirmé", cancelled: "Annulé", powered: "Propulsé par", sent: "Envoyé", teammate: "Conseiller", listening: "J'écoute…" },
  de: { placeholder: "Ihre Frage…", online: "Online · antwortet sofort", human: "Mit einer Person sprechen", waiting: "Ein Teammitglied antwortet hier.", rate: "Wie war's?", thanks: "Danke für Ihr Feedback!", comment: "Noch etwas? (optional)", submit: "Senden", confirm: "Bestätigen", cancel: "Abbrechen", confirmed: "Bestätigt", cancelled: "Abgebrochen", powered: "Bereitgestellt von", sent: "Gesendet", teammate: "Mitarbeiter", listening: "Ich höre zu…" },
  hi: { placeholder: "अपना सवाल लिखें…", online: "ऑनलाइन · तुरंत जवाब", human: "किसी व्यक्ति से बात करें", waiting: "हमारी टीम यहीं जवाब देगी।", rate: "हमारी सेवा कैसी रही?", thanks: "आपकी प्रतिक्रिया के लिए धन्यवाद!", comment: "कुछ और? (वैकल्पिक)", submit: "भेजें", confirm: "पुष्टि करें", cancel: "रद्द करें", confirmed: "पुष्टि हुई", cancelled: "रद्द", powered: "द्वारा संचालित", sent: "भेजा गया", teammate: "टीम सदस्य", listening: "सुन रहे हैं…" },
  pt: { placeholder: "Digite sua pergunta…", online: "Online · responde na hora", human: "Falar com uma pessoa", waiting: "Um colega vai responder aqui.", rate: "Como foi o atendimento?", thanks: "Obrigado pelo feedback!", comment: "Algo a acrescentar? (opcional)", submit: "Enviar", confirm: "Confirmar", cancel: "Cancelar", confirmed: "Confirmado", cancelled: "Cancelado", powered: "Desenvolvido por", sent: "Enviado", teammate: "Atendente", listening: "Ouvindo…" },
};
const lang = (navigator.language || "en").slice(0, 2);
const t = (k) => I18N[lang]?.[k] || I18N.en[k];

// ---------- state ----------
let cfg = null, appearance = null, identity = null, busy = false, events = null, waitingShown = false;
let state = load() || { conversationId: null, token: null };
let messages = []; // [{ role, content, ui, sources, id, rating, author }]

function load() { try { return JSON.parse((preview ? sessionStorage : localStorage).getItem(storeKey)); } catch { return null; } }
function persist() { (preview ? sessionStorage : localStorage).setItem(storeKey, JSON.stringify(state)); }

export const AVATARS = {
  spark: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" opacity=".7"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z"/></svg>',
  leaf: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15"/><path d="M5 19l7-7"/></svg>',
};

function contrastInk(hex) {
  const m = String(hex).replace("#", "").match(/.{2}/g);
  if (!m) return "#fff";
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#17150f" : "#ffffff";
}

function applyAppearance(a) {
  appearance = a;
  const root = document.documentElement;
  root.dataset.theme = a.theme === "dark" ? "dark" : "light";
  root.lang = lang;
  root.style.setProperty("--accent", a.accent);
  root.style.setProperty("--accent-ink", contrastInk(a.accent));
  $("name").textContent = a.displayName || "Assistant";
  document.title = a.displayName || "Chat";
  input.placeholder = a.placeholder && a.placeholder !== "Type your question…" ? a.placeholder : t("placeholder");
  const av = $("avatar");
  if (a.avatar === "letter") { av.className = "avatar letter"; av.textContent = (a.displayName || "A").trim()[0].toUpperCase(); }
  else { av.className = "avatar"; av.innerHTML = AVATARS[a.avatar] || AVATARS.spark; }
  $("mic").hidden = !(a.voiceInput && (window.SpeechRecognition || window.webkitSpeechRecognition));
  $("statusText").textContent = t("online");
  $("humanBtn").title = t("human"); $("resetBtn").title = t("newChat");
  const br = cfg?.whiteLabel ? cfg.branding : null;
  $("brand").innerHTML = br ? (br.name ? (br.url ? `<a href="${esc(br.url)}" target="_blank" rel="noopener">${esc(br.name)}</a>` : esc(br.name)) : "") : `${t("powered")} <b>Parley</b>`;
  render();
}

// ---------- rendering ----------
function render() {
  log.innerHTML = "";
  addBubble({ role: "assistant", content: appearance.welcome || "Hi! How can I help?", welcome: true });
  // Form submissions and confirmations are shown in their blocks, not as raw text.
  messages.filter((m) => !(m.role === "user" && /^\[(Form submitted|Customer pressed)/.test(m.content))).forEach((m) => addBubble(m));
  renderStarters();
  scroll();
}

function renderStarters() {
  const box = $("starters");
  box.innerHTML = "";
  if (messages.some((m) => m.role === "user")) return;
  for (const q of appearance.starters || []) {
    if (!q.trim()) continue;
    const b = document.createElement("button");
    b.className = "starter"; b.type = "button"; b.textContent = q;
    b.onclick = () => ask(q);
    box.appendChild(b);
  }
}

function addBubble(m) {
  if (m.role === "system") {
    const el = document.createElement("div");
    el.className = "sys"; el.textContent = m.content;
    log.appendChild(el);
    return el;
  }
  const el = document.createElement("div");
  el.className = `msg ${m.role === "user" ? "user" : "bot"} ${m.role === "human" ? "human" : ""}`;
  const author = m.role === "human" ? `<div class="author">${esc(m.author?.name || t("teammate"))}</div>` : "";
  const body = m.role === "user" ? esc(m.content).replace(/\n/g, "<br>") : m.content ? markdown(m.content) : '<span class="typing"><i></i><i></i><i></i></span>';
  el.innerHTML = `${author}<div class="bubble ${m.content ? "" : "pending"}">${body}</div><div class="blocks"></div><div class="meta"></div>`;
  log.appendChild(el);
  for (const b of m.ui || []) renderBlock(el.querySelector(".blocks"), b, m);
  if (!m.welcome && m.role === "assistant" && m.content) finishMeta(el, m);
  return el;
}

function finishMeta(el, m) {
  const meta = el.querySelector(".meta");
  meta.innerHTML = "";
  if (appearance.showSources !== false) for (const s of m.sources || []) {
    const chip = document.createElement(s.url ? "a" : "span");
    chip.className = "src";
    chip.textContent = (s.url ? "↗ " : "◆ ") + s.title;
    chip.title = s.title;
    if (s.url) { chip.href = s.url; chip.target = "_blank"; chip.rel = "noopener noreferrer"; }
    meta.appendChild(chip);
  }
  if (!m.id || appearance.collectFeedback === false) return;
  const rate = document.createElement("div");
  rate.className = "rate" + (m.rating ? " set" : "");
  rate.innerHTML = `
    <button data-r="up" class="${m.rating === "up" ? "on" : ""}" aria-label="Helpful"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v11H4V10zM7 10l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18 21H7"/></svg></button>
    <button data-r="down" class="${m.rating === "down" ? "on" : ""}" aria-label="Not helpful"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V3h3v11zM17 14l-4 8a3 3 0 0 1-3-3v-4H4.5a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 6 3h11"/></svg></button>`;
  rate.onclick = (e) => {
    const btn = e.target.closest("button"); if (!btn) return;
    m.rating = m.rating === btn.dataset.r ? null : btn.dataset.r;
    rate.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b.dataset.r === m.rating));
    rate.classList.toggle("set", !!m.rating);
    post("rate", { messageId: m.id, rating: m.rating });
  };
  meta.appendChild(rate);
}

const safeUrl = (u) => (/^https?:\/\//.test(u || "") ? u : null);
function renderBlock(container, b, owner) {
  const el = document.createElement("div");
  el.className = `block block-${b.type}`;
  const head = `${b.title ? `<div class="b-title">${esc(b.title)}</div>` : ""}${b.text ? `<div class="b-text">${esc(b.text)}</div>` : ""}`;
  const linkBtns = (btns) => (btns || []).map((x) => safeUrl(x.url) ? `<a class="b-btn" href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.label)} ↗</a>` : `<button class="b-btn" data-say="${esc(x.label)}">${esc(x.label)}</button>`).join("");
  if (b.type === "buttons") el.innerHTML = `${head}<div class="b-row">${linkBtns(b.buttons)}</div>`;
  else if (b.type === "card") el.innerHTML = `${safeUrl(b.image) ? `<img src="${esc(b.image)}" alt="" loading="lazy">` : ""}<div class="b-pad">${head}${safeUrl(b.url) && !b.buttons?.length ? `<a class="b-btn" href="${esc(b.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}<div class="b-row">${linkBtns(b.buttons)}</div></div>`;
  else if (b.type === "list") el.innerHTML = `${head}<div class="b-list">${(b.items || []).map((i) => `<${safeUrl(i.url) ? `a href="${esc(i.url)}" target="_blank" rel="noopener"` : "div"} class="b-item">${safeUrl(i.image) ? `<img src="${esc(i.image)}" alt="" loading="lazy">` : ""}<div class="b-item-main"><b>${esc(i.title)}</b>${i.subtitle ? `<span>${esc(i.subtitle)}</span>` : ""}</div>${i.price ? `<span class="price">${esc(i.price)}</span>` : ""}</${safeUrl(i.url) ? "a" : "div"}>`).join("")}</div>`;
  else if (b.type === "status") el.innerHTML = `${head}<ol class="b-steps">${(b.steps || []).map((s) => `<li class="${s.done ? "done" : ""}"><span></span>${esc(s.label)}</li>`).join("")}</ol>${safeUrl(b.url) ? `<a class="b-btn" href="${esc(b.url)}" target="_blank" rel="noopener">Track ↗</a>` : ""}`;
  else if (b.type === "form") {
    el.innerHTML = `${head}<form class="b-form">${(b.fields || []).map((f) => `<label><span>${esc(f.label)}${f.required ? " *" : ""}</span>${
      f.type === "textarea" ? `<textarea name="${esc(f.name)}" rows="2" ${f.required ? "required" : ""}></textarea>`
      : f.type === "select" ? `<select name="${esc(f.name)}" ${f.required ? "required" : ""}><option value=""></option>${(f.options || []).map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input name="${esc(f.name)}" type="${esc(f.type || "text")}" ${f.required ? "required" : ""} ${f.type === "email" ? 'autocomplete="email"' : f.name === "name" ? 'autocomplete="name"' : f.type === "tel" ? 'autocomplete="tel"' : ""}/>`}</label>`).join("")}
      <button class="b-btn primary" type="submit">${esc(b.submitLabel || t("submit"))}</button></form>`;
    if (b.done) { el.classList.add("done"); el.querySelector("form").innerHTML = `<div class="b-done">✓ ${t("sent")}</div>`; }
    el.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const values = Object.fromEntries(new FormData(e.target));
      b.done = true;
      el.querySelector("form").innerHTML = `<div class="b-done">✓ ${t("sent")}</div>`;
      ask(null, { form: { formType: b.formType || "custom", title: b.title, values } });
    });
  } else if (b.type === "confirm") {
    el.innerHTML = `<div class="b-title">${esc(b.title)}</div>${b.text ? `<div class="b-text">${esc(b.text)}</div>` : ""}<div class="b-row"><button class="b-btn" data-no>${t("cancel")}</button><button class="b-btn primary" data-yes>${t("confirm")}</button></div>`;
    if (b.answered) el.querySelector(".b-row").innerHTML = `<div class="b-done">${b.answered === "yes" ? "✓ " + t("confirmed") : t("cancelled")}</div>`;
    const answer = (yes) => { b.answered = yes ? "yes" : "no"; el.querySelector(".b-row").innerHTML = `<div class="b-done">${yes ? "✓ " + t("confirmed") : t("cancelled")}</div>`; ask(null, { confirm: { id: b.id, approved: yes } }); };
    el.querySelector("[data-yes]")?.addEventListener("click", () => answer(true));
    el.querySelector("[data-no]")?.addEventListener("click", () => answer(false));
  } else if (b.type === "csat") {
    el.innerHTML = `<div class="b-title">${t("rate")}</div><div class="stars">${[1, 2, 3, 4, 5].map((s) => `<button data-s="${s}" aria-label="${s} stars">★</button>`).join("")}</div><textarea rows="2" placeholder="${t("comment")}"></textarea><button class="b-btn primary" data-csat disabled>${t("submit")}</button>`;
    let score = 0;
    el.querySelectorAll("[data-s]").forEach((s) => (s.onclick = () => { score = +s.dataset.s; el.querySelectorAll("[data-s]").forEach((x) => x.classList.toggle("on", +x.dataset.s <= score)); el.querySelector("[data-csat]").disabled = false; }));
    el.querySelector("[data-csat]").onclick = () => { post("csat", { score, comment: el.querySelector("textarea").value }); el.innerHTML = `<div class="b-done">${t("thanks")}</div>`; };
  }
  el.querySelectorAll("[data-say]").forEach((x) => (x.onclick = () => ask(x.dataset.say)));
  container.appendChild(el);
}

function scroll() { requestAnimationFrame(() => (log.scrollTop = log.scrollHeight)); }

// ---------- networking ----------
function post(path, body) {
  return fetch(`/api/public/${agentId}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: state.conversationId, token: state.token, ...body }) }).then((r) => r.json()).catch(() => ({}));
}

function listen() {
  if (preview && !state.conversationId) return;
  if (!state.conversationId || events) return;
  events = new EventSource(`/api/public/${agentId}/conversations/${state.conversationId}/events?token=${state.token}`);
  events.addEventListener("message", (e) => {
    const { message: m } = JSON.parse(e.data);
    if (messages.some((x) => x.id === m.id)) return;
    messages.push(m);
    addBubble(m); scroll();
    if (m.role === "human" && embedded) parent.postMessage({ type: "parley:unread" }, "*");
  });
  events.addEventListener("status", (e) => {
    const d = JSON.parse(e.data);
    if (d.csat && appearance.collectFeedback !== false) { const holder = document.createElement("div"); holder.className = "msg bot"; holder.innerHTML = '<div class="blocks"></div>'; log.appendChild(holder); renderBlock(holder.querySelector(".blocks"), { type: "csat" }); scroll(); }
  });
  events.onerror = () => { events?.close(); events = null; setTimeout(listen, 4000); };
}

async function ask(question, extra = {}) {
  if (busy) return;
  if (question !== null && !String(question || "").trim()) return;
  busy = true; send.disabled = true;
  $("starters").innerHTML = "";
  if (question) {
    const um = { role: "user", content: question };
    messages.push(um); addBubble(um);
    input.value = ""; autosize();
  }
  const bm = { role: "assistant", content: "", ui: [] };
  const el = addBubble(bm);
  const bubble = el.querySelector(".bubble");
  scroll();
  try {
    const res = await fetch(`/api/public/${agentId}/chat`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: question, conversationId: state.conversationId, token: state.token, channel, identity, page: embedded ? params.get("page") : location.href, ...extra }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let cut;
      while ((cut = buf.indexOf("\n\n")) >= 0) {
        const chunk = buf.slice(0, cut); buf = buf.slice(cut + 2);
        const ev = chunk.match(/^event: (.+)$/m)?.[1];
        const data = JSON.parse(chunk.match(/^data: (.+)$/m)?.[1] || "{}");
        if (ev === "meta") { state.conversationId = data.conversationId; state.token = data.token; persist(); listen(); }
        else if (ev === "delta") { bm.content += data.text; bubble.classList.remove("pending"); bubble.innerHTML = markdown(bm.content); scroll(); }
        else if (ev === "ui") { bm.ui.push(data.block); renderBlock(el.querySelector(".blocks"), data.block, bm); scroll(); }
        else if (ev === "tool") { if (!bm.content) bubble.innerHTML = '<span class="typing"><i></i><i></i><i></i></span><span class="working">…</span>'; }
        else if (ev === "queued") {
          el.remove();
          if (!waitingShown) { waitingShown = true; const s = { role: "system", content: t("waiting") }; addBubble(s); }
        }
        else if (ev === "done") {
          bm.id = data.messageId; bm.sources = data.sources;
          if (!bm.content && bm.ui.length) bubble.remove();
          messages.push(bm);
          finishMeta(el, bm);
          if (data.mode === "demo") $("statusText").textContent = t("demo");
        } else if (ev === "error") throw new Error(data.message);
      }
    }
  } catch (err) {
    bubble.classList.remove("pending");
    bubble.innerHTML = `<span class="error">${esc(err.message || t("error"))}</span>`;
  } finally {
    busy = false; send.disabled = !input.value.trim();
    scroll();
    if (!matchMedia("(pointer: coarse)").matches) input.focus();
  }
}

function autosize() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 120) + "px";
  send.disabled = busy || !input.value.trim();
}

// ---------- voice input ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
$("mic").onclick = () => {
  if (!SR) return;
  const rec = new SR();
  rec.lang = navigator.language || "en-US";
  rec.interimResults = true;
  $("mic").classList.add("on");
  const before = input.value;
  input.placeholder = t("listening");
  rec.onresult = (e) => { input.value = (before ? before + " " : "") + [...e.results].map((r) => r[0].transcript).join(""); autosize(); };
  rec.onend = () => { $("mic").classList.remove("on"); input.placeholder = t("placeholder"); if (input.value.trim()) form.requestSubmit(); };
  rec.start();
};

form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value.trim()); });
input.addEventListener("input", autosize);
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
$("resetBtn").onclick = () => { events?.close(); events = null; state = { conversationId: null, token: null }; messages = []; waitingShown = false; persist(); render(); input.focus(); };
$("closeBtn").onclick = () => parent.postMessage({ type: "parley:close" }, "*");
$("humanBtn").onclick = async () => {
  if (!state.conversationId) { await ask(t("human")); return; }
  const r = await post("handoff", {});
  if (r.ui?.length) { const holder = addBubble({ role: "assistant", content: "", ui: r.ui }); holder.querySelector(".bubble").remove(); scroll(); }
};

window.addEventListener("message", (e) => {
  if (preview && e.origin === location.origin) {
    if (e.data?.type === "parley:appearance") applyAppearance(e.data.appearance);
    if (e.data?.type === "parley:reset") $("resetBtn").click();
  }
  // The host page passes signed identity via embed.js.
  if (embedded && e.source === parent && e.data?.type === "parley:identify") identity = e.data.identity || null;
});

autosize();
(async () => {
  try {
    const r = await fetch(`/api/public/${agentId}`);
    if (!r.ok) throw new Error("This assistant is unavailable.");
    cfg = await r.json();
    if (cfg.status === "paused") throw new Error("This assistant is taking a break. Please check back soon.");
    if (state.conversationId) {
      const h = await fetch(`/api/public/${agentId}/conversations/${state.conversationId}?token=${state.token}`);
      if (h.ok) { const d = await h.json(); messages = d.messages; if (["resolved", "closed"].includes(d.status)) { /* keep history */ } }
      else state = { conversationId: null, token: null };
    }
    applyAppearance(cfg.appearance);
    listen();
    if (embedded) parent.postMessage({ type: "parley:ready", appearance: cfg.appearance }, "*");
  } catch (err) {
    log.innerHTML = `<p class="error" style="padding:16px">${esc(err.message)}</p>`;
  }
})();
