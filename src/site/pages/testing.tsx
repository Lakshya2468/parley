import { Shot } from "../shot";
import type { PageProps } from "../types";

export default function TestingPage({ act }: PageProps) {
  return (
    <>
      <section className="opener opener--split">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/product">Product</a></li><li><a href="/product/testing" aria-current="page">Testing</a></li></ol></nav>
            <h1>Know what it will say before customers do</h1>
            <p className="lead">Write test questions and simulated customers, then let an AI judge grade every change before it goes live.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
          <div className="opener-visual"><Shot name="tests" eager alt="The Tests tab: test questions with expected answers and a simulated customer" /></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Tests that read like tickets</h2><p>A test is a question and the answer you expect. A simulation is a customer with a goal and a personality, played out over several turns.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Test questions</dt><dd>Question plus expected answer</dd></div><div><dt>Simulations</dt><dd>A persona and a goal, up to eight turns</dd></div><div><dt>AI judge</dt><dd>Grades each run, with reasons</dd></div><div><dt>Free to run</dt><dd>Test runs use no message credits</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Every change, versioned</h2><p>Each save is a version. Compare, restore an earlier one, and read the trace behind any answer: which sources it used and which actions it ran.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Versions</dt><dd>Every save, restorable</dd></div><div><dt>Answer trace</dt><dd>Sources, actions, model, timing</dd></div><div><dt>Playground</dt><dd>Chat with the draft first</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Change it, then check it.</h2>
          <div className="close-act"><p>Write five test questions before your first launch.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
