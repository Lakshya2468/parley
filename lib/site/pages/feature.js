// One template for feature, channel and solution pages: opener, rows, questions, close.
import { opener, row, facts, questions, faqSchema, close, shot } from "../parts.js";

export function featurePage(def) {
  return {
    path: def.path, slug: def.slug, title: def.title, description: def.description,
    section: def.section, group: def.group, crumbs: def.crumbs, mono: def.mono,
    render(state, ctx) {
      const rows = def.rows.map((r, i) => row({
        id: r.id, lead: i === 0 && !!r.shot,
        title: r.title,
        body: `<p>${r.text}</p>${r.facts ? facts(r.facts) : ""}`,
        proof: r.shot ? shot(r.shot) : r.proof ? r.proof(ctx) : `<div class="stock proof-panel">${facts(r.panel)}</div>`,
      })).join("");
      const body = opener({ ...def, path: def.path }, state, {
        title: def.h1, lede: def.lede,
        visual: def.shot ? shot(def.shot, { eager: true }) : "",
        secondary: def.secondary || "",
      }) + rows + (def.faq ? questions(def.faq) : "") + close(state, def.close);
      return { body, schema: def.faq ? [faqSchema(def.faq)] : [] };
    },
  };
}
