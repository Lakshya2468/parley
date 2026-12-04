// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function SecurityPage({ act }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/security" aria-current="page">Security</a></li></ol></nav>
            <h1>Controls a support lead can explain to IT</h1>
            <p className="lead">Roles, single sign-on, an audit log, PII redaction and retention rules, set per workspace.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Who can do what</h2><p>Five built-in roles and custom ones, per workspace.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Roles</dt><dd>Owner, Admin, Builder, Support agent, Viewer</dd></div><div><dt>Custom roles</dt><dd>Pick permissions one by one</dd></div><div><dt>Single sign-on</dt><dd>Okta, Entra ID, Google Workspace and any OpenID Connect provider</dd></div><div><dt>Audit log</dt><dd>Every change, who made it, when</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>What it keeps, and for how long</h2><p>Redact personal data from transcripts and delete conversations after a set number of days.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>PII redaction</dt><dd>Masks personal data in transcripts</dd></div><div><dt>Retention</dt><dd>Automatic deletion after a set time</dd></div><div><dt>Masked secrets</dt><dd>API keys and tokens never shown in full</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Who can reach the agent</h2><p>Lock the widget to your own domains and rate-limit visitors.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Allowed domains</dt><dd>Enforced by the browser</dd></div><div><dt>Rate limits</dt><dd>Per visitor and per API key</dd></div><div><dt>Signed webhooks</dt><dd>Verify every event</dd></div><div><dt>Verified users</dt><dd>HMAC-signed identity</dd></div></dl></div></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Before you spend a credit</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>Is Parley SOC 2 or HIPAA certified?</h3></summary><div className="qa-answer"><p>Certifications belong to the company running the service. Parley’s status here is not yet published; ask the team on the contact page.</p></div></details><details className="qa-item"><summary><h3>Does Parley support single sign-on?</h3></summary><div className="qa-answer"><p>Yes. Any OpenID Connect provider works, including Okta, Microsoft Entra ID and Google Workspace.</p></div></details><details className="qa-item"><summary><h3>Can I delete conversations automatically?</h3></summary><div className="qa-answer"><p>Yes. Set a retention period per workspace and older conversations are deleted on schedule.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Bring your security questions.</h2>
          <div className="close-act"><p>The contact page reaches the team directly.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
