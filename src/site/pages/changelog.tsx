import type { PageProps } from "../types";

export default function ChangelogPage({ act }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/changelog" aria-current="page">Changelog</a></li></ol></nav>
            <h1>What changed, and when</h1>
            <p className="lead">Every release of Beyond, newest first.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section>
      <section className="prose-wrap"><div className="container"><article className="entry"><time dateTime="2026-12-22">22 December 2026</time><div><h2>Parley is now Beyond</h2><ul><li>Promises: commitments made to customers are tracked until they are kept</li><li>Google Calendar and Google Meet booking</li><li>One-click sign-in for WhatsApp, Instagram, Messenger and Slack, with a connection test</li><li>A new look, a Home page, an Integrations page, and a dashboard that works on phones</li><li>Password reset by email, and Google sign-in</li><li>Stored credentials can be encrypted</li></ul></div></article><article className="entry"><time dateTime="2026-12-02">2 December 2026</time><div><h2>Dashboard fixes and faster embeds</h2><ul><li>Knowledge and Settings pages no longer crash</li><li>The embed script preloads the chat for a faster first open</li><li>Times show in UTC</li></ul></div></article><article className="entry"><time dateTime="2026-12-02">2 December 2026</time><div><h2>Beyond, first release</h2><ul><li>Agents with knowledge, procedures and actions</li><li>Website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS</li><li>Built-in helpdesk, analytics, tests and Backstage</li><li>REST API, MCP server and webhooks</li></ul></div></article></div></section>
    </>
  );
}
