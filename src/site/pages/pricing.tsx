// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function PricingPage({ act, user, needsSetup }: PageProps) {
  const planHref = (k: string) => (user ? "/app/settings/billing" : needsSetup ? "/setup" : `/signup?plan=${k}`);
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/pricing" aria-current="page">Pricing</a></li></ol></nav>
            <h1>Pay for replies, not for seats you never fill</h1>
            <p className="lead">Every plan has every channel and action. Plans differ in message credits, agents, seats and branding.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section>
      <section className="plans"><div className="container"><h2 className="visually-hidden">Plans</h2><div className="plan-grid">
            <article className="plan">
              <h3 className="plan-name">Free</h3>
              <p className="plan-price"><b>$0</b><span>a month</span></p>
              <ul><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>100 message credits a month</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>1 agent</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>1 team seat</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Every channel and action</span></li></ul>
              <a className="btn btn--ink" href={planHref("free")}>{user ? "Change plan in settings" : "Start free"}</a>
            </article>
            <article className="plan">
              <h3 className="plan-name">Hobby</h3>
              <p className="plan-price"><b>$40</b><span>a month</span></p>
              <ul><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>2,000 message credits a month</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>2 agents</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>1 team seat</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Every channel and action</span></li></ul>
              <a className="btn btn--card" href={planHref("hobby")}>{user ? "Change plan in settings" : "Choose Hobby"}</a>
            </article>
            <article className="plan">
              <h3 className="plan-name">Standard</h3>
              <p className="plan-price"><b>$150</b><span>a month</span></p>
              <ul><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>12,000 message credits a month</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>5 agents</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>3 team seats</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Every channel and action</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Your brand on the widget</span></li></ul>
              <a className="btn btn--card" href={planHref("standard")}>{user ? "Change plan in settings" : "Choose Standard"}</a>
            </article>
            <article className="plan">
              <h3 className="plan-name">Pro</h3>
              <p className="plan-price"><b>$500</b><span>a month</span></p>
              <ul><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>40,000 message credits a month</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>20 agents</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>10 team seats</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Every channel and action</span></li><li><svg className="ico" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg><span>Your brand on the widget</span></li></ul>
              <a className="btn btn--card" href={planHref("pro")}>{user ? "Change plan in settings" : "Choose Pro"}</a>
            </article></div>
          <p className="terms">Prices in US dollars, billed monthly. Need more than Pro? Enterprise starts at 1,000,000 credits a month, priced with you:{" "}<a href="/contact">talk to the team</a>.</p>
        </div></section>
      <section className="compare"><div className="container"><h2>Every plan, side by side</h2><div className="table-wrap"><table><thead><tr><th scope="col">Plan</th><th scope="col">Free</th><th scope="col">Hobby</th><th scope="col">Standard</th><th scope="col">Pro</th><th scope="col">Enterprise</th></tr></thead><tbody><tr><th scope="row">Price a month</th><td>$0</td><td>$40</td><td>$150</td><td>$500</td><td>Custom</td></tr><tr><th scope="row">Message credits a month</th><td>100</td><td>2,000</td><td>12,000</td><td>40,000</td><td>1,000,000</td></tr><tr><th scope="row">Agents</th><td>1</td><td>2</td><td>5</td><td>20</td><td>1,000</td></tr><tr><th scope="row">Team seats</th><td>1</td><td>1</td><td>3</td><td>10</td><td>1,000</td></tr><tr><th scope="row">White label</th><td>No</td><td>No</td><td>Yes</td><td>Yes</td><td>Yes</td></tr></tbody></table></div></div></section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Before you spend a credit</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>What is a message credit?</h3></summary><div className="qa-answer"><p>One reply written by the agent uses one credit. Replies your team writes, and test runs in the dashboard, use none.</p></div></details><details className="qa-item"><summary><h3>What happens when credits run out?</h3></summary><div className="qa-answer"><p>The agent tells visitors it has reached its limit until the next monthly period, unless you top up or turn on auto-recharge, which buys more credits when you fall below a threshold you set.</p></div></details><details className="qa-item"><summary><h3>Can I change plans later?</h3></summary><div className="qa-answer"><p>Yes. Move up or down from Settings, then Plan and usage, at any time.</p></div></details><details className="qa-item"><summary><h3>Do I need a card for the free plan?</h3></summary><div className="qa-answer"><p>No card details are asked for when you create a free workspace.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Start free. Upgrade when it pays.</h2>
          <div className="close-act"><p>Move between plans from your dashboard at any time.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
