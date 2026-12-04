"use client";
// Site behaviour: theme toggle, mega menu, drawer, tabs, the pinned run, the live agent, forms.
import { useEffect } from "react";

declare global {
  interface Window { Parley?: { __loaded?: boolean; open?: () => void; close?: () => void; q?: unknown[] } }
}

export function SiteScripts({ home = false }: { home?: boolean }) {
  useEffect(() => {
    const root = document.documentElement;
    const $$ = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll<T>(s)] as T[];
    const ac = new AbortController();
    const on = (t: EventTarget, ev: string, fn: (e: any) => void, opts: AddEventListenerOptions = {}) => t.addEventListener(ev, fn, { ...opts, signal: ac.signal });
    const cleanups: (() => void)[] = [];

    // ---- Theme: an explicit choice wins over the system setting (saved before first paint, see the layout).
    const dark = matchMedia("(prefers-color-scheme: dark)");
    const isDark = () => (root.dataset.mode ? root.dataset.mode === "dark" : dark.matches);
    const labelToggles = () => $$("[data-mode-toggle]").forEach((b) => b.setAttribute("aria-label", isDark() ? "Switch to light theme" : "Switch to dark theme"));
    $$("[data-mode-toggle]").forEach((b) => on(b, "click", () => {
      const next = isDark() ? "light" : "dark";
      root.dataset.mode = next;
      try { localStorage.setItem("parley:mode", next); } catch {}
      labelToggles();
    }));
    on(dark, "change", labelToggles);
    labelToggles();

    // ---- Header hairline once the page scrolls.
    const header = document.querySelector("[data-header]");
    if (header) {
      const sentinel = document.createElement("div");
      sentinel.setAttribute("aria-hidden", "true");
      header.before(sentinel);
      const io = new IntersectionObserver(([e]) => header.classList.toggle("is-stuck", !e.isIntersecting));
      io.observe(sentinel);
      cleanups.push(() => { io.disconnect(); sentinel.remove(); });
    }

    // ---- Mega menu: click or keyboard opens; hover opens after a short intent delay; Escape and outside click close.
    const items = $$(".has-mega");
    const close = (item: HTMLElement | undefined, focus = false) => {
      if (!item) return;
      item.classList.remove("is-open");
      const btn = item.querySelector<HTMLElement>(".nav-link")!;
      btn.setAttribute("aria-expanded", "false");
      if (focus) btn.focus();
    };
    const open = (item: HTMLElement) => {
      items.forEach((i) => i !== item && close(i));
      item.classList.add("is-open");
      item.querySelector(".nav-link")!.setAttribute("aria-expanded", "true");
    };
    const hoverable = matchMedia("(hover: hover) and (pointer: fine)");
    items.forEach((item) => {
      const btn = item.querySelector<HTMLElement>(".nav-link")!;
      let timer: ReturnType<typeof setTimeout> | undefined;
      on(btn, "click", () => (item.classList.contains("is-open") ? close(item) : open(item)));
      on(btn, "keydown", (e: KeyboardEvent) => { if (e.key === "ArrowDown") { e.preventDefault(); open(item); item.querySelector<HTMLElement>(".mega a")?.focus(); } });
      on(item, "pointerenter", () => { if (!hoverable.matches) return; clearTimeout(timer); timer = setTimeout(() => open(item), 120); });
      on(item, "pointerleave", () => { if (!hoverable.matches) return; clearTimeout(timer); timer = setTimeout(() => close(item), 200); });
      on(item, "focusout", (e: FocusEvent) => { if (!item.contains(e.relatedTarget as Node)) close(item); });
      on(item, "keydown", (e: KeyboardEvent) => { if (e.key === "Escape" && item.classList.contains("is-open")) { e.stopPropagation(); close(item, true); } });
      cleanups.push(() => clearTimeout(timer));
    });
    on(document, "click", (e: MouseEvent) => items.forEach((i) => !i.contains(e.target as Node) && close(i)));

    // ---- Mobile drawer: a modal dialog; without script the menu button is a link to the footer sitemap.
    const drawer = document.querySelector<HTMLDialogElement>("[data-drawer]");
    const opener = document.querySelector<HTMLElement>("[data-drawer-open]");
    if (drawer && opener && typeof drawer.showModal === "function") {
      opener.setAttribute("role", "button");
      on(opener, "click", (e: Event) => { e.preventDefault(); drawer.showModal(); });
      on(drawer.querySelector("[data-drawer-close]")!, "click", () => drawer.close());
      on(drawer, "click", (e: Event) => { if (e.target === drawer) drawer.close(); });
      on(drawer, "close", () => opener.focus());
      $$("a", drawer).forEach((a) => on(a, "click", () => drawer.close()));
      on(matchMedia("(min-width: 64.0625rem)"), "change", (m: MediaQueryListEvent) => { if (m.matches && drawer.open) drawer.close(); });
    }

    // ---- Tabs: arrow keys move between tabs; without script every panel shows in order.
    $$("[data-switch]").forEach((sw) => {
      const tabs = $$('[role="tab"]', sw);
      const select = (t: HTMLElement, focus = false) => {
        tabs.forEach((x) => {
          const sel = x === t;
          x.setAttribute("aria-selected", String(sel));
          x.tabIndex = sel ? 0 : -1;
          const panel = document.getElementById(x.getAttribute("aria-controls") || "");
          if (panel) panel.hidden = !sel;
        });
        if (focus) t.focus();
      };
      tabs.forEach((t, i) => {
        on(t, "click", () => select(t));
        on(t, "keydown", (e: KeyboardEvent) => {
          const d = ({ ArrowRight: 1, ArrowLeft: -1 } as Record<string, number>)[e.key];
          if (d) { e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true); }
          if (e.key === "Home") { e.preventDefault(); select(tabs[0], true); }
          if (e.key === "End") { e.preventDefault(); select(tabs[tabs.length - 1], true); }
        });
      });
      if (tabs.length) select(tabs.find((t) => t.getAttribute("aria-selected") === "true") || tabs[0]);
    });

    // ---- Pinned run: the screenshot on the right follows the step being read.
    const stage = document.querySelector("[data-run-stage]");
    if (stage) {
      const steps = $$("[data-run-step]");
      const shots = $$(".shot", stage);
      const show = (i: number) => {
        shots.forEach((s, j) => s.classList.toggle("is-active", i === j));
        steps.forEach((s, j) => s.classList.toggle("is-active", i === j));
      };
      show(0);
      const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && show(steps.indexOf(e.target as HTMLElement))), { rootMargin: "-45% 0px -45% 0px" });
      steps.forEach((s) => io.observe(s));
      cleanups.push(() => io.disconnect());
    }

    // ---- The live agent: loads Parley's own chat bubble on demand (or on idle on the home page).
    let agentState = "idle";
    const agentButtons = $$("[data-ask-agent]");
    const status = document.querySelector("[data-agent-status]");
    const say = (msg: string) => { if (status) status.textContent = msg; };
    const unavailable = "The live agent is not available right now. Try again in a minute, or use the contact page.";
    function loadAgent(openAfter: boolean) {
      if (window.Parley?.__loaded) { if (openAfter) window.Parley.open?.(); return; }
      if (agentState === "loading") return;
      agentState = "loading";
      agentButtons.forEach((b) => b.setAttribute("aria-busy", "true"));
      const slow = setTimeout(() => say("Loading the agent…"), 300);
      const fail = () => { agentState = "idle"; clearTimeout(slow); agentButtons.forEach((b) => b.removeAttribute("aria-busy")); say(unavailable); };
      fetch("/api/public-demo").then((r) => (r.ok ? r.json() : Promise.reject(r)))
        .then(({ agentId }: { agentId: string | null }) => {
          if (!agentId) throw new Error("none");
          const s = document.createElement("script");
          s.src = "/embed.js"; s.dataset.agent = agentId; s.defer = true;
          s.onload = () => { agentState = "ready"; clearTimeout(slow); say(""); agentButtons.forEach((b) => b.removeAttribute("aria-busy")); if (openAfter) window.Parley?.open?.(); };
          s.onerror = fail;
          document.body.appendChild(s);
        })
        .catch(fail);
    }
    agentButtons.forEach((b) => on(b, "click", () => loadAgent(true)));
    if (home && matchMedia("(min-width: 60rem)").matches) {
      const idle = (window as any).requestIdleCallback || ((f: () => void) => setTimeout(f, 2500));
      const go = () => idle(() => loadAgent(false), { timeout: 4000 });
      if (document.readyState === "complete") go(); else on(window, "load", go);
    }

    // ---- Forms with no endpoint yet say so plainly; nothing claims to be sent.
    $$<HTMLFormElement>("form[data-endpoint]").forEach((form) => {
      const help = form.querySelector<HTMLElement>("[data-form-status]");
      on(form, "submit", async (e: Event) => {
        e.preventDefault();
        if (!help) return;
        const required = $$<HTMLInputElement>("[required]", form);
        const bad = required.find((f) => !f.checkValidity());
        required.forEach((f) => f.setAttribute("aria-invalid", String(!f.checkValidity())));
        if (bad) { help.classList.add("is-error"); help.textContent = "Fill in the highlighted field. An email address looks like name@example.com."; bad.focus(); return; }
        help.classList.remove("is-error");
        if (!form.dataset.endpoint) { help.textContent = "Nothing was sent: this form is not connected yet. Use the agent or the email address on this page."; return; }
        const btn = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
        btn.setAttribute("aria-busy", "true"); btn.disabled = true;
        try {
          const r = await fetch(form.dataset.endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
          help.textContent = r.ok ? "Your message reached the team. Replies go to the address you gave." : "That did not go through. Try again in a minute.";
          if (!r.ok) help.classList.add("is-error");
        } catch { help.classList.add("is-error"); help.textContent = "That did not go through. Check your connection and try again."; }
        btn.removeAttribute("aria-busy"); btn.disabled = false;
      });
    });

    return () => { ac.abort(); cleanups.forEach((f) => f()); };
  }, [home]);
  return null;
}
