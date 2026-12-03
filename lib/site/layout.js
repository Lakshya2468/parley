// The site's shell: <head>, sticky header with mega menu, mobile drawer, footer sitemap.
import { MENU, FOOTER } from "./nav.js";

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Icons: one stroke set (Lucide geometry), 24 grid, currentColor.
const svg = (d, size = 20) => `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  chevron: svg('<path d="m6 9 6 6 6-6"/>', 16),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  close: svg('<path d="M18 6 6 18M6 6l12 12"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>'),
  moon: svg('<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>'),
  check: svg('<path d="M20 6 9 17l-5-5"/>', 18),
};

export const MARK = `<svg class="mark" width="28" height="28" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" class="mark-bg"/><path class="mark-fg" d="M9 11.5a3.5 3.5 0 0 1 3.5-3.5h7A3.5 3.5 0 0 1 23 11.5v5a3.5 3.5 0 0 1-3.5 3.5H15l-4.5 4v-4.3A3.5 3.5 0 0 1 9 16.5z"/></svg>`;

// The one action every page offers, by sign-in state.
export function primaryAction(state) {
  if (state.user) return { href: "/app", label: "Open dashboard" };
  if (state.needsSetup) return { href: "/setup", label: "Start free" };
  return { href: "/signup", label: "Start free" };
}

function megaPanel(item) {
  const groups = item.groups.map((g, gi) => {
    const gid = `m-${item.id}-${gi}`;
    return `<div class="mega-group"><p class="mega-title" id="${gid}">${esc(g.title)}</p><ul aria-labelledby="${gid}">${g.links.map((l) => `<li><a href="${l.href}"><span class="mega-label">${esc(l.label)}</span><span class="mega-note">${esc(l.note)}</span></a></li>`).join("")}</ul></div>`;
  }).join("");
  const feature = item.feature ? `<a class="mega-feature stock" href="${item.feature.href}"><span class="mega-label">${esc(item.feature.label)}</span><span class="mega-note">${esc(item.feature.note)}</span></a>` : "";
  return `<div class="mega" id="mega-${item.id}" data-mega><div class="container mega-inner">${groups}${feature}</div></div>`;
}

function header(page, state) {
  const act = primaryAction(state);
  const items = MENU.map((item) => {
    const current = page.section === item.id ? ' aria-current="true"' : "";
    if (item.href) return `<li class="nav-item"><a class="nav-link" href="${item.href}"${page.path === item.href ? ' aria-current="page"' : ""}>${esc(item.label)}</a></li>`;
    return `<li class="nav-item has-mega"><button class="nav-link" type="button" aria-expanded="false" aria-controls="mega-${item.id}"${current}>${esc(item.label)}${ICON.chevron}</button>${megaPanel(item)}</li>`;
  }).join("");
  const account = state.user
    ? `<a class="nav-quiet nav-account" href="/app" aria-label="Signed in as ${esc(state.user.name)}. Open dashboard"><span class="avatar" aria-hidden="true">${esc((state.user.name || "?").trim().charAt(0).toUpperCase())}</span></a>`
    : `<a class="nav-quiet" href="/login">Sign in</a>`;
  return `<a class="skip" href="#main">Skip to content</a>
<header class="site-header" data-header>
  <div class="container header-row">
    <a class="wordmark" href="/" aria-label="Parley home">${MARK}<span>Parley</span></a>
    <nav class="primary-nav" aria-label="Main"><ul class="nav-list">${items}</ul></nav>
    <div class="header-actions">
      <button class="icon-btn" type="button" data-mode-toggle aria-label="Switch to dark theme"><span class="when-light">${ICON.moon}</span><span class="when-dark">${ICON.sun}</span></button>
      ${account}
      <a class="btn btn--card btn--nav" href="${act.href}">${esc(act.label)}</a>
      <a class="icon-btn menu-btn" href="#sitemap" data-drawer-open aria-label="Open menu" aria-haspopup="dialog">${ICON.menu}</a>
    </div>
  </div>
</header>
<dialog class="drawer" data-drawer aria-label="Menu">
  <div class="drawer-head"><a class="wordmark" href="/" aria-label="Parley home">${MARK}<span>Parley</span></a><button class="icon-btn" type="button" data-drawer-close aria-label="Close menu">${ICON.close}</button></div>
  <nav class="drawer-nav" aria-label="Mobile">
    ${MENU.map((item) => item.href
      ? `<a class="drawer-link" href="${item.href}">${esc(item.label)}</a>`
      : `<details class="drawer-group"><summary>${esc(item.label)}${ICON.chevron}</summary>${item.groups.map((g) => `<p class="mega-title">${esc(g.title)}</p><ul>${g.links.map((l) => `<li><a href="${l.href}">${esc(l.label)}</a></li>`).join("")}</ul>`).join("")}${item.feature ? `<ul><li><a href="${item.feature.href}">${esc(item.feature.label)}</a></li></ul>` : ""}</details>`).join("")}
  </nav>
  <div class="drawer-foot">
    ${state.user ? "" : `<a class="btn btn--card" href="/login">Sign in</a>`}
    <a class="btn btn--ink" href="${act.href}">${esc(act.label)}</a>
  </div>
</dialog>`;
}

function footer(state) {
  const year = new Date().getFullYear();
  return `<footer class="site-footer" id="sitemap">
  <div class="container">
    <div class="footer-mast">
      <a class="footer-word" href="/" aria-label="Parley home">Parley</a>
      <p class="footer-line">AI support agents that answer from your docs and finish the job.</p>
    </div>
    <nav class="footer-map" aria-label="Sitemap">
      ${FOOTER.map((col, i) => `<div><p class="footer-title" id="f-${i}">${esc(col.title)}</p><ul aria-labelledby="f-${i}">${col.links.map(([h, l]) => `<li><a href="${h}">${esc(l)}</a></li>`).join("")}</ul></div>`).join("")}
    </nav>
    <div class="footer-base">
      <p>© ${year} Parley</p>
      <p>${state.user ? `Signed in as ${esc(state.user.email || state.user.name)}. <a href="/app">Open dashboard</a>` : `<a href="/login">Sign in</a>`}</p>
      <button class="link-btn" type="button" data-mode-toggle aria-label="Switch to dark theme"><span class="when-light">Dark theme</span><span class="when-dark">Light theme</span></button>
    </div>
  </div>
</footer>`;
}

// Fonts load without blocking first paint; the system face stands in until they arrive.
const FONTS = `<link rel="preconnect" href="https://api.fontshare.com" crossorigin><link rel="preconnect" href="https://cdn.fontshare.com" crossorigin>
<link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&amp;display=swap" media="print" onload="this.media='all'">`;
const MONO = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400&amp;display=swap" media="print" onload="this.media='all'">`;

export function document(page, state, body, { base, version, jsonLd }) {
  const url = base + (page.path === "/" ? "/" : page.path);
  const title = page.path === "/" ? page.title : `${page.title} | Parley`;
  const robots = page.noindex ? `<meta name="robots" content="noindex">` : "";
  const ld = jsonLd.length ? `<script type="application/ld+json">${JSON.stringify(jsonLd.length === 1 ? jsonLd[0] : { "@context": "https://schema.org", "@graph": jsonLd.map(({ "@context": _, ...x }) => x) }).replace(/</g, "\\u003c")}</script>` : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>(function(){var d=document.documentElement;d.classList.add("js");try{var m=localStorage.getItem("parley:mode");if(m==="dark"||m==="light")d.dataset.mode=m}catch(e){}})()</script>
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.description)}">
${robots}<link rel="canonical" href="${url}">
<meta name="theme-color" content="#f6f4f1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#1b1916" media="(prefers-color-scheme: dark)">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Parley">
<meta property="og:title" content="${esc(page.ogTitle || page.title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${base}/site/og.png">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="alternate" type="text/plain" href="/llms.txt" title="LLM summary">
${FONTS}
${page.mono ? MONO : ""}
<link rel="stylesheet" href="/site/site.css?v=${version}">
${page.preload || ""}
${ld}
</head>
<body class="page-${esc(page.slug)}">
${header(page, state)}
<main id="main">
${body}
</main>
${footer(state)}
<script src="/site/site.js?v=${version}" defer></script>
</body>
</html>`;
}
