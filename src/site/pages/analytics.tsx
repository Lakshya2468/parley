import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function AnalyticsPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/analytics" aria-current="page">Analytics</a></li></ol></nav>
            <h1>See what customers ask, and what was missing</h1>
            <p className="lead">Volume, resolution rate, handoffs and CSAT, plus the questions your knowledge could not answer.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="analytics" eager alt="Analytics: conversations per day, resolution rate, ratings, topics and channels" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>The numbers support leads ask for</h2><p>Filter by agent, channel and date. Open any figure to read the conversations behind it.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Volume</dt><dd>Conversations and messages</dd></div><div><dt>AI resolution rate</dt><dd>Solved without a person</dd></div><div><dt>Handoffs</dt><dd>How many, and why</dd></div><div><dt>Response time</dt><dd>Human and AI</dd></div><div><dt>CSAT</dt><dd>Ratings and comments</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Backstage, your AI analyst</h2><p>Ask about your customers in plain English. It finds knowledge gaps, proposes fixes, and you test and approve each one. A daily audit runs on its own.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Topics and sentiment</dt><dd>Labelled by AI</dd></div><div><dt>Knowledge gaps</dt><dd>Questions with no good source</dd></div><div><dt>Suggested fixes</dt><dd>You test and approve</dd></div><div><dt>Daily audit</dt><dd>A summary each morning</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Fix the gaps it finds.</h2>
          <div className="close-act"><p>Analytics fill in from your first real conversation.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
