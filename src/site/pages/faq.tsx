// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function FaqPage({ act }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/faq" aria-current="page">Questions and answers</a></li></ol></nav>
            <h1>Questions, answered plainly</h1>
            <p className="lead">If yours is not here, ask the agent in the corner. It is Parley, answering from these pages.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Everything people ask us</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>What is Parley?</h3></summary><div className="qa-answer"><p>Parley is an AI customer-support agent. You train it on your own content, and it answers customers on your website and messaging channels, takes actions such as refunds and bookings, and hands the conversation to your team when it should.</p></div></details><details className="qa-item"><summary><h3>Does the agent make things up?</h3></summary><div className="qa-answer"><p>With strict knowledge on, it answers only from the content you gave it and says when it does not know. Every answer lists the sources it used.</p></div></details><details className="qa-item"><summary><h3>What happens when it cannot help?</h3></summary><div className="qa-answer"><p>It hands the conversation to a person. The chat lands in Parley’s inbox, or as a ticket in Zendesk, Freshdesk, HubSpot or six other helpdesks, with the whole transcript attached.</p></div></details><details className="qa-item"><summary><h3>Which AI models does Parley use?</h3></summary><div className="qa-answer"><p>Each agent runs on Google Gemini or Anthropic Claude. You pick the model per agent.</p></div></details><details className="qa-item"><summary><h3>What is a message credit?</h3></summary><div className="qa-answer"><p>One reply written by the agent uses one credit. Test runs in the dashboard do not use credits.</p></div></details><details className="qa-item"><summary><h3>How is Parley different from a chatbot?</h3></summary><div className="qa-answer"><p>A chatbot answers. Parley also follows written procedures and takes actions, such as looking up an order or starting a return, and asks the customer to confirm before anything risky.</p></div></details><details className="qa-item"><summary><h3>Which channels does Parley support?</h3></summary><div className="qa-answer"><p>Website (bubble, inline chat or share link), WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone calls and SMS, plus a REST API and an MCP server.</p></div></details><details className="qa-item"><summary><h3>How long does setup take?</h3></summary><div className="qa-answer"><p>About ten minutes for a first agent on your website: add a policy page, try it in the playground, paste one script tag.</p></div></details><details className="qa-item"><summary><h3>Can it speak my customers’ language?</h3></summary><div className="qa-answer"><p>By default it replies in the visitor’s language. You can also fix one reply language per agent.</p></div></details><details className="qa-item"><summary><h3>Can my team take over a conversation?</h3></summary><div className="qa-answer"><p>Yes. Any teammate can reply from the inbox, and the agent pauses on that conversation until it is handed back.</p></div></details><details className="qa-item"><summary><h3>How much does Parley cost?</h3></summary><div className="qa-answer"><p>There is a free plan with 100 message credits a month. Paid plans start at $40 a month. See the pricing page for every plan.</p></div></details><details className="qa-item"><summary><h3>Where is my data stored?</h3></summary><div className="qa-answer"><p>Conversations, contacts and knowledge are stored by the service that runs your Parley workspace. The hosting region is not yet published; ask the team on the contact page.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Still deciding?</h2>
          <div className="close-act"><p>The free plan is the fastest way to find out.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
