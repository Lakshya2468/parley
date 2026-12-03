// Building blocks shared by the pages. Each returns HTML; copy lives in the pages.
import { esc, primaryAction } from "./layout.js";

// A product capture, framed as a sheet of cotton stock. `name` is a file pair in /site/img.
export const SHOTS = {
  knowledge: { w: 1600, h: 956, alt: "The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on" },
  procedures: { w: 1600, h: 667, alt: "The Procedures tab: the return and refund procedure written as numbered steps with its limits" },
  actions: { w: 1600, h: 755, alt: "The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it" },
  channels: { w: 1600, h: 558, alt: "The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup" },
  steps: { w: 1200, h: 363, small: 700, alt: "The return and refund procedure: its trigger and six numbered steps with limits" },
  widget: { w: 800, h: 1218, small: 480, alt: "The chat widget for a sample kitchen shop with three suggested questions" },
};

export function shot(name, { eager = false, sizes = "(min-width: 60rem) 58vw, 100vw", cls = "" } = {}) {
  const s = SHOTS[name];
  const small = s.small || 900;
  if (s.h > s.w && !cls) cls = "shot--portrait";
  return `<figure class="shot stock ${cls}" data-slot="${name}" data-kind="product" data-alt="${esc(s.alt)}">
  <img src="/site/img/${name}-${small}.webp" srcset="/site/img/${name}-${small}.webp ${small}w, /site/img/${name}-${s.w}.webp ${s.w}w" sizes="${sizes}" width="${s.w}" height="${s.h}" alt="${esc(s.alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy" decoding="async"'}>
</figure>`;
}

// The page opener used by every inner page: head, the answer in one sentence, the action.
export function opener(page, state, { title, lede, visual = "", secondary = "" }) {
  const act = primaryAction(state);
  return `<section class="opener${visual ? " opener--split" : ""}">
  <div class="container opener-grid">
    <div class="opener-text">
      ${crumbs(page)}
      <h1>${title}</h1>
      <p class="lead">${lede}</p>
      <div class="actions"><a class="btn btn--ink" href="${act.href}">${esc(act.label)}</a>${secondary}</div>
    </div>
    ${visual ? `<div class="opener-visual">${visual}</div>` : ""}
  </div>
</section>`;
}

export function crumbs(page) {
  if (!page.crumbs) return "";
  const all = [["/", "Home"], ...page.crumbs, [page.path, page.title]];
  return `<nav class="crumbs" aria-label="Breadcrumb"><ol>${all.map(([h, l], i) => i === all.length - 1 ? `<li><a href="${h}" aria-current="page">${esc(l)}</a></li>` : `<li><a href="${h}">${esc(l)}</a></li>`).join("")}</ol></nav>`;
}

// A text block beside its proof. The proof keeps its side down a page.
export function row({ id = "", title, body, proof, lead = false }) {
  return `<section class="row${lead ? " row--lead" : ""}"${id ? ` id="${id}"` : ""}>
  <div class="container row-grid">
    <div class="row-text"><h2>${title}</h2>${body}</div>
    <div class="row-proof">${proof}</div>
  </div>
</section>`;
}

// Facts as a definition list: term heavier, its line beside.
export const facts = (list) => `<dl class="facts">${list.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join("")}</dl>`;

// Questions as rows; the same pairs feed the FAQPage schema.
export function questions(list, { title = "Before you spend a credit", id = "questions" } = {}) {
  return `<section class="qa" id="${id}">
  <div class="container qa-grid">
    <h2>${title}</h2>
    <div class="qa-list">${list.map(([q, a]) => `<details class="qa-item"><summary><h3>${q}</h3></summary><div class="qa-answer"><p>${a}</p></div></details>`).join("")}</div>
  </div>
</section>`;
}

export const faqSchema = (list) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: list.map(([q, a]) => ({ "@type": "Question", name: strip(q), acceptedAnswer: { "@type": "Answer", text: strip(a) } })),
});

export const strip = (h) => String(h).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();

// The close: the page's action again, on the ink board.
export function close(state, { title, line }) {
  const act = primaryAction(state);
  return `<section class="close board">
  <div class="container close-grid">
    <h2>${title}</h2>
    <div class="close-act"><p>${line}</p><a class="btn btn--paper" href="${act.href}">${esc(act.label)}</a></div>
  </div>
</section>`;
}

// A fact nobody has given yet: reads as a blank to fill, never as a claim.
export const fill = (name, text) => `<span class="fill" data-fill="${name}">${text}</span>`;

// A code block with its real filename or command as the caption.
export const code = (caption, src) => `<figure class="code"><figcaption>${caption}</figcaption><pre><code>${esc(src)}</code></pre></figure>`;
