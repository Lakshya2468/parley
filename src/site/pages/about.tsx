// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function AboutPage({ act }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/about" aria-current="page">About Parley</a></li></ol></nav>
            <h1>Support teams should not answer the same question twice</h1>
            <p className="lead">Parley exists so an agent reads the policy, does the routine task, and leaves people the conversations that need a person.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section>
      <section className="prose-wrap"><div className="container prose-grid"><div /><div className="prose">
            <h2>What we believe</h2>
            <p>An answer is only half the job. The customer who asks about a return wants the return started. So Parley follows written procedures and takes real actions, and it asks before anything risky.</p>
            <p>The agent should show its sources, say when it does not know, and hand over gracefully. Your team should always be one click away.</p>
            <h2>Who is behind Parley</h2>
            <p><span className="fill" data-fill="company-story">The founding story, the team and where you are based go here.</span></p>
          </div></div></section><section className="close board">
        <div className="container close-grid">
          <h2>Try the agent this page describes.</h2>
          <div className="close-act"><p>The free plan takes about ten minutes to set up.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
