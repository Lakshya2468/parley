// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function KnowledgePage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/knowledge" aria-current="page">Knowledge</a></li></ol></nav>
            <h1>Train it on what you already wrote</h1>
            <p className="lead">Parley searches your docs, files, pages and Q&amp;A pairs on every question and cites what it used.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><figure className="shot stock " data-slot="knowledge" data-kind="product" data-alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on">
              <img src="/site/img/knowledge-900.webp" srcSet="/site/img/knowledge-900.webp 900w, /site/img/knowledge-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="956" alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on" fetchPriority="high" />
            </figure></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Every format your help lives in</h2><p>Bring what you have. Nothing needs rewriting first.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Text</dt><dd>Paste policies or product details</dd></div><div><dt>Files</dt><dd>PDF, Word, Markdown, CSV, JSON, HTML</dd></div><div><dt>Web pages</dt><dd>One page, or a whole site by sitemap or links</dd></div><div><dt>Notion</dt><dd>Import pages with an integration token</dd></div><div><dt>Q&amp;A pairs</dt><dd>Exact answers for exact questions</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Answers that show their work</h2><p>Each reply lists the sources it drew from. With strict knowledge on, the agent says when it does not know instead of guessing.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Citations</dt><dd>On every answer, in the chat</dd></div><div><dt>Strict knowledge</dt><dd>Only your content, or nothing</dd></div><div><dt>Scheduled refresh</dt><dd>Re-crawls a site on a schedule</dd></div><div><dt>Include and exclude</dt><dd>Pick which paths a crawl reads</dd></div></dl></div></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Before you spend a credit</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>What can I train a Parley agent on?</h3></summary><div className="qa-answer"><p>Pasted text, files (PDF, Word, Markdown, CSV, JSON, HTML), single web pages, whole websites by crawl, Notion pages and hand-written Q&amp;A pairs.</p></div></details><details className="qa-item"><summary><h3>Can it read scanned PDFs?</h3></summary><div className="qa-answer"><p>Not yet. A scanned PDF has no text layer, so run it through OCR first and upload the result.</p></div></details><details className="qa-item"><summary><h3>How does it stay up to date?</h3></summary><div className="qa-answer"><p>Website sources can refresh on a schedule, and you can refresh any source by hand from the Knowledge tab.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Your help centre, answering in minutes.</h2>
          <div className="close-act"><p>Start with one policy page. Add the rest as you go.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
