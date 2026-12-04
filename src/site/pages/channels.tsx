// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function ChannelsPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/channels" aria-current="page">Channels</a></li></ol></nav>
            <h1>Answer where customers already write</h1>
            <p className="lead">One agent on your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><figure className="shot stock " data-slot="channels" data-kind="product" data-alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup">
              <img src="/site/img/channels-900.webp" srcSet="/site/img/channels-900.webp 900w, /site/img/channels-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="558" alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup" fetchPriority="high" />
            </figure></div>
        </div>
      </section><section className="row" id="website">
        <div className="container row-grid">
          <div className="row-text"><h2>Website</h2><p>A chat bubble from one script tag, an inline chat, or a share link. Limit it to your own domains and verify signed-in users.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Bubble</dt><dd>One script tag before &lt;/body&gt;</dd></div><div><dt>Inline</dt><dd>An iframe anywhere on a page</dd></div><div><dt>Share link</dt><dd>A full-page chat</dd></div><div><dt>Verified users</dt><dd>Parley.identify with a signed hash</dd></div></dl></div></div>
        </div>
      </section><section className="row" id="messaging">
        <div className="container row-grid">
          <div className="row-text"><h2>WhatsApp, Messenger, Instagram</h2><p>Connect a Meta app, paste the callback URL and verify token Parley shows you, and the agent replies in each app.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>WhatsApp</dt><dd>Phone number ID, token, app secret</dd></div><div><dt>Messenger</dt><dd>Page token and app secret</dd></div><div><dt>Instagram</dt><dd>A professional account linked to your Page</dd></div></dl></div></div>
        </div>
      </section><section className="row" id="team-chat">
        <div className="container row-grid">
          <div className="row-text"><h2>Slack and Telegram</h2><p>In Slack the agent answers DMs and mentions in threads. Telegram is the quickest channel to try: paste a BotFather token.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Slack</dt><dd>Bot token and signing secret</dd></div><div><dt>In Slack</dt><dd>DMs, and mentions answered in a thread</dd></div><div><dt>Telegram</dt><dd>A BotFather token</dd></div><div><dt>Webhook</dt><dd>Parley registers it for you</dd></div></dl></div></div>
        </div>
      </section><section className="row" id="email">
        <div className="container row-grid">
          <div className="row-text"><h2>Email</h2><p>Parley reads your support inbox and replies in the same thread. It skips auto-replies and newsletters.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Mailbox</dt><dd>IMAP and SMTP, Gmail app passwords work</dd></div><div><dt>Or a webhook</dt><dd>Any inbound-parse service</dd></div><div><dt>Threads</dt><dd>Replies stay in the customer’s thread</dd></div><div><dt>Filters</dt><dd>Skips auto-replies and newsletters</dd></div></dl></div></div>
        </div>
      </section><section className="row" id="phone">
        <div className="container row-grid">
          <div className="row-text"><h2>Phone and SMS</h2><p>With a Twilio number the agent takes calls, transfers to a person, takes voicemail, places outbound calls and answers texts.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Inbound calls</dt><dd>With transfer to a person</dd></div><div><dt>Outbound calls</dt><dd>From the API or MCP</dd></div><div><dt>Voicemail and SMS</dt><dd>On the same number</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Start with the channel that is loudest.</h2>
          <div className="close-act"><p>Switch on the website first, then add one channel at a time.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
