// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function ActionsPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/actions" aria-current="page">Procedures and actions</a></li></ol></nav>
            <h1>Brief it once. It does the job.</h1>
            <p className="lead">Procedures tell the agent how your team works. Actions let it finish the task, after the customer says yes.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><figure className="shot stock " data-slot="procedures" data-kind="product" data-alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits">
              <img src="/site/img/procedures-900.webp" srcSet="/site/img/procedures-900.webp 900w, /site/img/procedures-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="667" alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits" fetchPriority="high" />
            </figure></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Playbooks in plain words</h2><p>Write numbered steps, required checks and limits, the way you would brief a new teammate. Start from four templates.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Returns and refunds</dt><dd>Template</dd></div><div><dt>Identity check</dt><dd>Template</dd></div><div><dt>Plan changes</dt><dd>Template</dd></div><div><dt>Password reset</dt><dd>Template</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Real actions, with a yes first</h2><p>Risky steps show the customer a summary and wait for confirmation. Every action run is logged on the conversation.</p></div>
          <div className="row-proof"><figure className="shot stock " data-slot="actions" data-kind="product" data-alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it">
              <img src="/site/img/actions-900.webp" srcSet="/site/img/actions-900.webp 900w, /site/img/actions-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="755" alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it" loading="lazy" decoding="async" />
            </figure></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Replies with real controls</h2><p>On the website the agent can answer with buttons, cards, product lists, forms and order trackers instead of a wall of text.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Hand off to a human</dt><dd>Inbox or your helpdesk</dd></div><div><dt>Collect leads</dt><dd>Name, email, phone</dd></div><div><dt>Book a meeting</dt><dd>Calendly slots or any link</dd></div><div><dt>Custom API</dt><dd>Your own endpoints</dd></div><div><dt>Shopify, Stripe, HubSpot</dt><dd>Orders, subscriptions, contacts</dd></div><div><dt>Slack alert</dt><dd>Ping your team</dd></div></dl></div></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Before you spend a credit</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>Can the agent issue refunds on its own?</h3></summary><div className="qa-answer"><p>Only through an action you connect, and only after the customer confirms the summary it shows. Your procedure sets the limits, such as never refunding more than the order total.</p></div></details><details className="qa-item"><summary><h3>What is a procedure?</h3></summary><div className="qa-answer"><p>A numbered set of steps with conditions and limits that the agent follows when a situation matches, such as a return or an identity check.</p></div></details><details className="qa-item"><summary><h3>Which actions can I connect?</h3></summary><div className="qa-answer"><p>Hand off to a human, collect leads, book meetings through Calendly or any link, send Slack alerts, call your own API, and use Shopify, Stripe and HubSpot.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Let it finish what it starts.</h2>
          <div className="close-act"><p>Turn on handoff first, then add one action at a time.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
