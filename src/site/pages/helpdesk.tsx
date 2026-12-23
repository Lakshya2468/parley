import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function HelpdeskPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/helpdesk" aria-current="page">Helpdesk</a></li></ol></nav>
            <h1>Your team, one click behind the agent</h1>
            <p className="lead">When the agent should step back, the conversation lands in a shared inbox with the whole transcript.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="inbox" eager alt="The inbox: conversations from every channel, with a WhatsApp refund question open" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Take over any conversation</h2><p>Reply as a person and the AI pauses on that conversation. Hand it back when you are done.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Views</dt><dd>Needs a human, assigned to me, unassigned, handled by AI, resolved</dd></div><div><dt>Takeover</dt><dd>Live, from any channel</dd></div><div><dt>Drafts</dt><dd>AI-written replies you edit and send</dd></div><div><dt>Notes</dt><dd>Private to your team</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Route it to the right person</h2><p>Rules send conversations to teams by channel, topic or tag. Business hours decide when people are promised a human.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Routing rules</dt><dd>By channel, tag or content</dd></div><div><dt>Teams</dt><dd>Group agents by skill</dd></div><div><dt>Macros</dt><dd>Saved replies</dd></div><div><dt>Custom statuses</dt><dd>Match your workflow</dd></div><div><dt>CSAT</dt><dd>A rating after each conversation</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Already on another helpdesk?</h2><p>Handoffs can open a ticket where your team already works, with the transcript attached.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Zendesk</dt><dd>Tickets</dd></div><div><dt>Freshdesk</dt><dd>Tickets</dd></div><div><dt>HubSpot</dt><dd>Tickets</dd></div><div><dt>Salesforce</dt><dd>Cases</dd></div><div><dt>Intercom, Zoho Desk, Gorgias, Help Scout, Odoo</dt><dd>Tickets</dd></div></dl></div></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Good questions</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>Does a human reply stop the AI?</h3></summary><div className="qa-answer"><p>Yes. When a teammate replies, the agent pauses on that conversation until someone hands it back.</p></div></details><details className="qa-item"><summary><h3>Can handoffs go to Zendesk or Freshdesk?</h3></summary><div className="qa-answer"><p>Yes. A handoff can open a ticket in Zendesk, Freshdesk, HubSpot, Salesforce, Intercom, Zoho Desk, Gorgias, Help Scout or Odoo, with the transcript attached.</p></div></details><details className="qa-item"><summary><h3>What happens outside business hours?</h3></summary><div className="qa-answer"><p>Set your hours per workspace. If a customer asks for a person when nobody is on, the agent says the team is offline and asks for an email so a teammate can reply later.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Keep the hard cases human.</h2>
          <div className="close-act"><p>Turn on handoff, invite a teammate, and watch the inbox.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
