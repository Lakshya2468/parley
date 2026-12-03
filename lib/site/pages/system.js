import { esc, primaryAction } from "../layout.js";

export const NOT_FOUND = {
  path: "/404", slug: "lost", title: "Page not found", noindex: true,
  description: "This address does not match a page on the Parley site.",
  render(state) {
    const act = primaryAction(state);
    return { body: `
<section class="lost">
  <div class="container lost-grid">
    <div>
      <h1>Nothing lives at this address.</h1>
      <p class="lead">The link may be old, or the page moved. These are the places most people are looking for.</p>
      <div class="actions"><a class="btn btn--ink" href="/">Go to the home page</a><a class="btn btn--card" href="${act.href}">${esc(act.label)}</a></div>
    </div>
    <ul>
      <li><a href="/product">How Parley works</a></li>
      <li><a href="/pricing">Pricing</a></li>
      <li><a href="/docs">Getting started</a></li>
      <li><a href="/faq">Questions and answers</a></li>
      <li><a href="/contact">Contact</a></li>
    </ul>
  </div>
</section>` };
  },
};

export const SIGNUP = {
  path: "/signup", slug: "signup", title: "Create your account", noindex: true,
  description: "Create a Parley account and build your first support agent.",
  render() {
    return { body: `
<section class="lost">
  <div class="container lost-grid">
    <div>
      <h1>Sign-ups open at launch.</h1>
      <p class="lead">This Parley server already has its owner, and new accounts join by invite for now. Ask the owner for an invite, or sign in if you have one.</p>
      <div class="actions"><a class="btn btn--ink" href="/login">Sign in</a><a class="btn btn--card" href="/contact">Ask for access</a></div>
    </div>
    <div class="state">
      <h2>Have an invite link?</h2>
      <p>Open the link from your email. It creates your account and adds you to the right workspace in one step.</p>
    </div>
  </div>
</section>` };
  },
};
