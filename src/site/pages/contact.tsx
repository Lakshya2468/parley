import { env } from "@/server/env";
import type { PageProps } from "../types";

export default function ContactPage({  }: PageProps) {
  const email = env("CONTACT_EMAIL");
  return (
    <>
      <section className="opener opener--split"><div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/contact" aria-current="page">Contact</a></li></ol></nav>
            <h1>Talk to the team behind Beyond</h1>
            <p className="lead">For a quick answer, ask the agent. For sales, security or anything else, write to us.</p>
            <div className="actions"><button className="btn btn--card" type="button" data-ask-agent="">Ask our agent</button></div>
            <p className="terms" data-agent-status="" aria-live="polite" />
            {email ? <p className="terms">Email:{" "}<a href={`mailto:${email}`}>{email}</a></p> : null}
          </div>
          <form className="form stock proof-panel" data-endpoint="/api/public/contact" noValidate>
            <div className="field"><label htmlFor="c-name">Your name</label><input className="input" id="c-name" name="name" autoComplete="name" required /></div>
            <div className="field"><label htmlFor="c-email">Work email</label><input className="input" id="c-email" name="email" type="email" autoComplete="email" inputMode="email" required /></div>
            <div className="field"><label htmlFor="c-topic">What is it about?</label><select className="input" id="c-topic" name="topic"><option>Sales and plans</option><option>Enterprise</option><option>Security</option><option>Support</option><option>Something else</option></select></div>
            <div className="field"><label htmlFor="c-msg">Message</label><textarea className="input" id="c-msg" name="message" required /></div>
            <button className="btn btn--ink" type="submit">Send message</button>
            <p className="help" data-form-status="" aria-live="polite" />
          </form>
        </div></section>
    </>
  );
}
