// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function DpaPage({  }: PageProps) {
  return (
    <>
      <section className="opener"><div className="container"><nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/legal/dpa" aria-current="page">Data processing agreement</a></li></ol></nav><h1>Data processing agreement</h1>
          <p className="lead"><span className="fill" data-fill="dpa">Draft: this page needs your legal text before launch.</span></p></div></section>
      <section className="prose-wrap"><div className="container prose-grid"><div /><div className="prose">
            <p className="note">This page is a placeholder. The points below list what it has to cover, drawn from what Parley stores and sends today. It is not legal advice.</p>
            <h2>What this page must cover</h2>
            <ul><li>Roles: the customer as controller, Parley as processor</li><li>Categories of data and of people</li><li>Security measures: roles and permissions, SSO, audit log, masked secrets, PII redaction, retention</li><li>Sub-processors and how customers are told of changes</li><li>International transfers</li><li>Breach notification</li><li>Deletion or return of data at the end of the contract</li></ul>
            <h2>Services that may process data</h2><div className="table-wrap"><table className="index-table"><thead><tr><th scope="col">Service</th><th scope="col">Why</th></tr></thead><tbody><tr><td>Google (Gemini API)</td><td>Writes agent replies, when the agent uses Gemini</td></tr><tr><td>Anthropic (Claude API)</td><td>Writes agent replies, when the agent uses Claude</td></tr><tr><td>Meta</td><td>WhatsApp, Messenger and Instagram messages, when connected</td></tr><tr><td>Twilio</td><td>Phone calls and SMS, when connected</td></tr><tr><td>Slack, Telegram</td><td>Messages on those channels, when connected</td></tr><tr><td>Stripe</td><td>Billing, when paid plans are on</td></tr><tr><td>Your helpdesk</td><td>Handoff tickets, when connected</td></tr></tbody></table></div>
            <h2>Last updated</h2><p><span className="fill" data-fill="dpa-date">Date of the published version</span></p>
          </div></div></section>
    </>
  );
}
