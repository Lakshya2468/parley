// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function SaasPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/solutions/saas" aria-current="page">Parley for software companies</a></li></ol></nav>
            <h1>Answers from your docs, inside your product</h1>
            <p className="lead">Train it on your docs and changelog. Put it in your app, your Slack community and your support inbox.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><figure className="shot stock " data-slot="knowledge" data-kind="product" data-alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on">
              <img src="/site/img/knowledge-900.webp" srcSet="/site/img/knowledge-900.webp 900w, /site/img/knowledge-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="956" alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on" fetchPriority="high" />
            </figure></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>It knows who is asking</h2><p>Pass the signed-in user with Parley.identify and a signed hash, so the agent can act on the right account.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Verified users</dt><dd>HMAC-signed identity</dd></div><div><dt>Plan changes</dt><dd>Stripe subscriptions, with confirmation</dd></div><div><dt>Password resets</dt><dd>A ready procedure</dd></div><div><dt>In-app chat</dt><dd>Open it from your own buttons</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Escalations land in your helpdesk</h2><p>Bugs and billing disputes go to a person, as a ticket in the tool your team already uses.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Zendesk, Intercom, HubSpot</dt><dd>And six more</dd></div><div><dt>Slack alert</dt><dd>For urgent ones</dd></div><div><dt>Full transcript</dt><dd>Attached to every ticket</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Let the docs answer the docs questions.</h2>
          <div className="close-act"><p>Crawl your help centre and embed the widget in your app.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
