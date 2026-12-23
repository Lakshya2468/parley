import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function ProductPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product" aria-current="page">How Beyond works</a></li></ol></nav>
            <h1>One agent, from first upload to first handoff</h1>
            <p className="lead">Beyond is an AI support agent you train on your own content. It answers, acts, and passes the hard cases to a person.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="home" eager alt="The Beyond home page: results for the month, who is waiting, and promises due next" /></div>
        </div>
      </section>
      <section className="cards">
        <div className="container">
          <div className="cards-head"><h2>Everything it takes to look after a customer</h2></div>
          <div className="card-grid"><a className="card-link stock" href="/product/knowledge"><h3 className="card-title">Knowledge</h3><p>Docs, PDFs, web pages, Notion and exact Q&amp;A answers, searched on every question.</p><span className="more">Read about knowledge</span></a><a className="card-link stock" href="/product/actions"><h3 className="card-title">Procedures and actions</h3><p>Written playbooks plus real actions: refunds, bookings, order lookups, your API.</p><span className="more">Read about procedures and actions</span></a><a className="card-link stock" href="/channels"><h3 className="card-title">Channels</h3><p>Website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS.</p><span className="more">Read about channels</span></a><a className="card-link stock" href="/product/helpdesk"><h3 className="card-title">Helpdesk</h3><p>A shared inbox where your team takes over any conversation.</p><span className="more">Read about helpdesk</span></a><a className="card-link stock" href="/product/promises"><h3 className="card-title">Promises</h3><p>What you told customers you would do, tracked until it is done.</p><span className="more">Read about promises</span></a><a className="card-link stock" href="/integrations"><h3 className="card-title">Integrations</h3><p>Google Calendar and Meet, Shopify, Stripe, your own API and nine helpdesks.</p><span className="more">Read about integrations</span></a><a className="card-link stock" href="/security"><h3 className="card-title">Security</h3><p>Roles, single sign-on, encrypted credentials, an audit log and data retention.</p><span className="more">Read about security</span></a><a className="card-link stock" href="/product/testing"><h3 className="card-title">Testing</h3><p>Test questions and simulated customers, graded before you publish.</p><span className="more">Read about testing</span></a><a className="card-link stock" href="/product/analytics"><h3 className="card-title">Analytics</h3><p>What customers ask, what the agent solved, where knowledge is missing.</p><span className="more">Read about analytics</span></a></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>See it answer your own questions.</h2>
          <div className="close-act"><p>Add a few pages of your help content and try the agent in the playground.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
