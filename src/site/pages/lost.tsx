// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function LostPage({ act }: PageProps) {
  return (
    <>
      <section className="lost">
        <div className="container lost-grid">
          <div>
            <h1>Nothing lives at this address.</h1>
            <p className="lead">The link may be old, or the page moved. These are the places most people are looking for.</p>
            <div className="actions"><a className="btn btn--ink" href="/">Go to the home page</a><a className="btn btn--card" href={act.href}>{act.label}</a></div>
          </div>
          <ul><li><a href="/product">How Parley works</a></li><li><a href="/pricing">Pricing</a></li><li><a href="/docs">Getting started</a></li><li><a href="/faq">Questions and answers</a></li><li><a href="/contact">Contact</a></li></ul>
        </div>
      </section>
    </>
  );
}
