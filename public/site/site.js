// Parley site: theme toggle, mega menu, drawer, tabs, the pinned run, the live agent, forms.
(() => {
  const root = document.documentElement;
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];

  // ---- Theme: explicit choice wins over the system setting; saved before first paint (see <head>).
  const isDark = () => root.dataset.mode ? root.dataset.mode === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
  const labelToggles = () => $$("[data-mode-toggle]").forEach((b) => b.setAttribute("aria-label", isDark() ? "Switch to light theme" : "Switch to dark theme"));
  $$("[data-mode-toggle]").forEach((b) => b.addEventListener("click", () => {
    const next = isDark() ? "light" : "dark";
    root.dataset.mode = next;
    try { localStorage.setItem("parley:mode", next); } catch {}
    labelToggles();
  }));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", labelToggles);
  labelToggles();

  // ---- Header hairline once the page scrolls.
  const header = document.querySelector("[data-header]");
  if (header) {
    const sentinel = document.createElement("div");
    sentinel.setAttribute("aria-hidden", "true");
    header.before(sentinel);
    new IntersectionObserver(([e]) => header.classList.toggle("is-stuck", !e.isIntersecting)).observe(sentinel);
  }

  // ---- Mega menu: click or keyboard opens; hover opens after a short intent delay; Escape and outside click close.
  const items = $$(".has-mega");
  const close = (item, focus) => {
    if (!item) return;
    item.classList.remove("is-open");
    const btn = item.querySelector(".nav-link");
    btn.setAttribute("aria-expanded", "false");
    if (focus) btn.focus();
  };
  const open = (item) => {
    items.forEach((i) => i !== item && close(i));
    item.classList.add("is-open");
    item.querySelector(".nav-link").setAttribute("aria-expanded", "true");
  };
  const hoverable = matchMedia("(hover: hover) and (pointer: fine)");
  items.forEach((item) => {
    const btn = item.querySelector(".nav-link");
    let timer;
    btn.addEventListener("click", () => (item.classList.contains("is-open") ? close(item) : open(item)));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); open(item); item.querySelector(".mega a")?.focus(); }
    });
    item.addEventListener("pointerenter", () => { if (!hoverable.matches) return; clearTimeout(timer); timer = setTimeout(() => open(item), 120); });
    item.addEventListener("pointerleave", () => { if (!hoverable.matches) return; clearTimeout(timer); timer = setTimeout(() => close(item), 200); });
    item.addEventListener("focusout", (e) => { if (!item.contains(e.relatedTarget)) close(item); });
    item.addEventListener("keydown", (e) => { if (e.key === "Escape" && item.classList.contains("is-open")) { e.stopPropagation(); close(item, true); } });
  });
  document.addEventListener("click", (e) => items.forEach((i) => !i.contains(e.target) && close(i)));

  // ---- Mobile drawer: a modal dialog; without script the menu button is a link to the footer sitemap.
  const drawer = document.querySelector("[data-drawer]");
  const opener = document.querySelector("[data-drawer-open]");
  if (drawer && opener && typeof drawer.showModal === "function") {
    opener.setAttribute("role", "button");
    opener.addEventListener("click", (e) => { e.preventDefault(); drawer.showModal(); });
    drawer.querySelector("[data-drawer-close]").addEventListener("click", () => drawer.close());
    drawer.addEventListener("click", (e) => { if (e.target === drawer) drawer.close(); });
    drawer.addEventListener("close", () => opener.focus());
    $$("a", drawer).forEach((a) => a.addEventListener("click", () => drawer.close()));
    matchMedia("(min-width: 64.0625rem)").addEventListener("change", (m) => m.matches && drawer.open && drawer.close());
  }

  // ---- Tabs: arrow keys move between tabs; without script every panel shows in order.
  $$("[data-switch]").forEach((sw) => {
    const tabs = $$('[role="tab"]', sw);
    const select = (t, focus) => {
      tabs.forEach((x) => {
        const on = x === t;
        x.setAttribute("aria-selected", String(on));
        x.tabIndex = on ? 0 : -1;
        document.getElementById(x.getAttribute("aria-controls")).hidden = !on;
      });
      if (focus) t.focus();
    };
    tabs.forEach((t, i) => {
      t.addEventListener("click", () => select(t));
      t.addEventListener("keydown", (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
        if (e.key === "Home") { e.preventDefault(); select(tabs[0], true); }
        if (e.key === "End") { e.preventDefault(); select(tabs[tabs.length - 1], true); }
      });
    });
    select(tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0]);
  });

  // ---- Pinned run: the screenshot on the right follows the step being read.
  const stage = document.querySelector("[data-run-stage]");
  if (stage) {
    const steps = $$("[data-run-step]");
    const shots = $$(".shot", stage);
    const show = (i) => {
      shots.forEach((s, j) => s.classList.toggle("is-active", i === j));
      steps.forEach((s, j) => s.classList.toggle("is-active", i === j));
    };
    show(0);
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && show(steps.indexOf(e.target))), { rootMargin: "-45% 0px -45% 0px" });
    steps.forEach((s) => io.observe(s));
  }

  // ---- The live agent: loads Parley's own chat bubble on demand (or on idle on the home page).
  let agentState = "idle";
  const agentButtons = $$("[data-ask-agent]");
  const status = document.querySelector("[data-agent-status]");
  const say = (msg) => { if (status) status.textContent = msg; };
  function loadAgent(openAfter) {
    if (window.Parley && window.Parley.__loaded) { if (openAfter) window.Parley.open(); return; }
    if (agentState === "loading") return;
    agentState = "loading";
    agentButtons.forEach((b) => b.setAttribute("aria-busy", "true"));
    const slow = setTimeout(() => say("Loading the agent…"), 300);
    fetch("/api/public-demo").then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then(({ agentId }) => {
        if (!agentId) throw new Error("none");
        const s = document.createElement("script");
        s.src = "/embed.js"; s.dataset.agent = agentId; s.defer = true;
        s.onload = () => { agentState = "ready"; clearTimeout(slow); say(""); agentButtons.forEach((b) => b.removeAttribute("aria-busy")); if (openAfter && window.Parley.open) window.Parley.open(); };
        s.onerror = () => { agentState = "idle"; clearTimeout(slow); agentButtons.forEach((b) => b.removeAttribute("aria-busy")); say("The live agent is not available right now. Try again in a minute, or use the contact page."); };
        document.body.appendChild(s);
      })
      .catch(() => {
        agentState = "idle"; clearTimeout(slow);
        agentButtons.forEach((b) => b.removeAttribute("aria-busy"));
        say("The live agent is not available right now. Try again in a minute, or use the contact page.");
      });
  }
  agentButtons.forEach((b) => b.addEventListener("click", () => loadAgent(true)));
  if (document.body.classList.contains("page-home") && matchMedia("(min-width: 60rem)").matches) {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 2500));
    addEventListener("load", () => idle(() => loadAgent(false), { timeout: 4000 }));
  }

  // ---- Forms with no endpoint yet say so plainly; nothing claims to be sent.
  $$("form[data-endpoint]").forEach((form) => {
    const help = form.querySelector("[data-form-status]");
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const bad = $$("[required]", form).find((f) => !f.checkValidity());
      $$("[required]", form).forEach((f) => f.setAttribute("aria-invalid", String(!f.checkValidity())));
      if (bad) { help.classList.add("is-error"); help.textContent = "Fill in the highlighted field. An email address looks like name@example.com."; bad.focus(); return; }
      help.classList.remove("is-error");
      if (!form.dataset.endpoint) { help.textContent = "Nothing was sent: this form is not connected yet. Use the agent or the email address on this page."; return; }
      const btn = form.querySelector('[type="submit"]');
      btn.setAttribute("aria-busy", "true"); btn.disabled = true;
      try {
        const r = await fetch(form.dataset.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
        help.textContent = r.ok ? "Your message reached the team. Replies go to the address you gave." : "That did not go through. Try again in a minute.";
        if (!r.ok) help.classList.add("is-error");
      } catch { help.classList.add("is-error"); help.textContent = "That did not go through. Check your connection and try again."; }
      btn.removeAttribute("aria-busy"); btn.disabled = false;
    });
  });
})();
