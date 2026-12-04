// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function EcommercePage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/solutions/ecommerce" aria-current="page">Parley for online shops</a></li></ol></nav>
            <h1>Where is my order, answered all night</h1>
            <p className="lead">Order status, returns and delivery questions, answered from your own policies and your Shopify store.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><figure className="shot stock shot--portrait" data-slot="widget" data-kind="product" data-alt="The chat widget for a sample kitchen shop with three suggested questions">
              <img src="/site/img/widget-480.webp" srcSet="/site/img/widget-480.webp 480w, /site/img/widget-800.webp 800w" sizes="(min-width: 60rem) 58vw, 100vw" width="800" height="1218" alt="The chat widget for a sample kitchen shop with three suggested questions" fetchPriority="high" />
            </figure></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>The questions that fill the inbox</h2><p>Load your shipping and returns pages once. The agent answers from them and links the source.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Where is my order?</dt><dd>Shopify order lookup</dd></div><div><dt>Can I return this?</dt><dd>Your returns policy, step by step</dd></div><div><dt>Do you ship to…?</dt><dd>Your delivery page</dd></div><div><dt>Which size or model?</dt><dd>Product lists in the chat</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Returns without the back-and-forth</h2><p>The returns procedure checks the order, asks for the reason, shows a summary and waits for a yes.</p></div>
          <div className="row-proof"><figure className="shot stock " data-slot="procedures" data-kind="product" data-alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits">
              <img src="/site/img/procedures-900.webp" srcSet="/site/img/procedures-900.webp 900w, /site/img/procedures-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="667" alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits" loading="lazy" decoding="async" />
            </figure></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Give your team the hard tickets only.</h2>
          <div className="close-act"><p>Connect your store and paste your returns policy.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
