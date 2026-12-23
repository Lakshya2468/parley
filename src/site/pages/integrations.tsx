import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function IntegrationsPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/integrations" aria-current="page">Integrations</a></li></ol></nav>
            <h1>Connect the tools behind your answers</h1>
            <p className="lead">Actions reach into the tools you already run, so the agent can look things up and change them.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="integrations" eager alt="The Integrations page with WhatsApp, Instagram, Messenger, Slack and Google Calendar connected" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Google Calendar and Google Meet</h2><p>Sign in with Google, pick a calendar and set your limits. The agent offers times that are really free, books, moves and cancels.</p></div>
          <div className="row-proof"><Shot name="calendar" alt="Google Calendar settings: account, calendar, meeting length, notice period and Google Meet" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>WhatsApp, Instagram and Messenger</h2><p>Sign in with Facebook and choose the number, account or Page. Beyond sets up the webhook, and tells you if anything stops working.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Native controls</dt><dd>Tappable buttons, lists and quick replies</dd></div><div><dt>24-hour rule</dt><dd>Late replies on WhatsApp go out as your approved template</dd></div><div><dt>Delivery</dt><dd>Failed messages are flagged in the conversation</dd></div><div><dt>Test connection</dt><dd>One click, with the fix if there is one</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Commerce and billing</h2><p>Look up orders and manage subscriptions without leaving the chat.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Shopify</dt><dd>Order lookups and product search</dd></div><div><dt>Stripe</dt><dd>Subscriptions and billing</dd></div><div><dt>HubSpot</dt><dd>Contacts and tickets</dd></div><div><dt>Calendly</dt><dd>Real open slots for bookings</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Your own systems</h2><p>Describe an endpoint and when to call it. Secrets stay on the server and show masked in the dashboard.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Custom API</dt><dd>Any HTTPS endpoint</dd></div><div><dt>Webhooks</dt><dd>Signed events out</dd></div><div><dt>REST API and MCP</dt><dd>Run agents from your code</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Helpdesks for handoff</h2><p>Handoffs can open tickets where your team already works.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Zendesk, Freshdesk, HubSpot</dt><dd>Tickets</dd></div><div><dt>Salesforce</dt><dd>Cases</dd></div><div><dt>Intercom, Zoho Desk, Gorgias</dt><dd>Tickets</dd></div><div><dt>Help Scout, Odoo</dt><dd>Tickets</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Plug in one tool, then the next.</h2>
          <div className="close-act"><p>Every integration is an action you can switch off.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
