import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function PromisesPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/promises" aria-current="page">Promises</a></li></ol></nav>
            <h1>If you said it, it happens</h1>
            <p className="lead">Beyond notices what your AI and your team tell customers they will do, and makes sure it gets done on time.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="promises" eager alt="The Promises page: open promises with owners and deadlines, and a score for promises kept on time" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>It listens so nobody has to write it down</h2><p>“We’ll send a replacement by Friday” becomes an entry with an owner and a deadline the moment it is sent, on any channel.</p></div>
          <div className="row-proof"><Shot name="promise-heard" alt="A teammate’s reply with the promise to refund $148 pinned above the conversation" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>What it does with a promise</h2><p>The follow-through runs on its own. You can change the deadline, the owner or the wording at any time.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Reminds</dt><dd>The owner, before the deadline, by email or Slack</dd></div><div><dt>Notices</dt><dd>When a later reply shows the job is done, and closes it</dd></div><div><dt>Flags</dt><dd>Anything overdue, and raises it in the inbox</dd></div><div><dt>Updates</dt><dd>The customer if a deadline slips, when you turn that on</dd></div><div><dt>Scores</dt><dd>How often you keep your word, on time</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>The customer sees it too</h2><p>On your website, a small note under the reply says when it will be done, then turns green. Fewer “any news?” messages.</p></div>
          <div className="row-proof"><Shot name="promise-seen" alt="The customer’s chat with a due-by note under the teammate’s reply" /></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Good questions</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>Do I have to set anything up?</h3></summary><div className="qa-answer"><p>No. It is on for every workspace. Settings let you change the reminder time, hide the note from customers, or turn it off.</p></div></details><details className="qa-item"><summary><h3>Does it track the AI’s promises as well?</h3></summary><div className="qa-answer"><p>Yes. Replies from the agent and from teammates are treated the same way.</p></div></details><details className="qa-item"><summary><h3>Does it need an AI key?</h3></summary><div className="qa-answer"><p>Clear promises with a time in them are found without one. With an AI key it also understands looser wording.</p></div></details><details className="qa-item"><summary><h3>Can I use the data elsewhere?</h3></summary><div className="qa-answer"><p>Yes, through the REST API, the MCP server, and webhooks when a promise is made, kept or missed.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Be the company that calls back.</h2>
          <div className="close-act"><p>Promises is part of every plan.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
