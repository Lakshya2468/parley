// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function DocsPage({ base }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container">
          <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/docs" aria-current="page">Getting started</a></li></ol></nav>
          <h1>Your first agent, in nine steps</h1>
          <p className="lead">From an empty workspace to a tested agent on your website. Each step is one tab in the dashboard.</p>
        </div>
      </section>
      <section className="prose-wrap">
        <div className="container prose-grid">
          <nav className="toc" aria-label="On this page"><p>On this page</p><ol><li><a href="#account">Create your account</a></li><li><a href="#knowledge">Add knowledge</a></li><li><a href="#playground">Try it in the playground</a></li><li><a href="#procedures">Write procedures</a></li><li><a href="#actions">Turn on actions</a></li><li><a href="#appearance">Make it yours</a></li><li><a href="#embed">Put it on your site</a></li><li><a href="#tests">Test before you launch</a></li><li><a href="#team">Invite your team</a></li></ol></nav>
          <div className="prose">
            <h2 id="account">1. Create your account</h2><p>Sign up and name your workspace. A first agent is waiting for you in the dashboard.</p><h2 id="knowledge">2. Add knowledge</h2><p>Open the agent and go to{" "}<b>Knowledge</b>. Paste text, upload PDF or Word files, add a page or crawl your whole site, import Notion, or write exact Q&amp;A pairs.</p><p>Turn on{" "}<b>strict knowledge</b>{" "}if the agent should only answer from your content.</p><h2 id="playground">3. Try it in the playground</h2><p>Ask the questions your customers ask. The{" "}<b>Last answer, explained</b>{" "}card shows which sources and actions each reply used.</p><h2 id="procedures">4. Write procedures</h2><p>Start from a template: refunds, identity check, plan change or password reset. Edit the steps and limits to match how your team works.</p><h2 id="actions">5. Turn on actions</h2><p>Switch on human handoff first. Then add lead capture, booking, Slack alerts, your own API, Shopify, Stripe or HubSpot. Risky actions ask the customer to confirm.</p><h2 id="appearance">6. Make it yours</h2><p>Under{" "}<b>Appearance</b>, set the name, colours, avatar, welcome message and suggested questions. The preview updates as you type.</p><h2 id="embed">7. Put it on your site</h2><p>Under{" "}<b>Channels</b>, then{" "}<b>Website</b>, copy the script tag and paste it before{" "}<code>&lt;/body&gt;</code>.</p><figure className="code"><figcaption>index.html</figcaption><pre><code>{"<script src=\"" + base + "/embed.js\" data-agent=\"agt_your_agent_id\" defer></script>"}</code></pre></figure><h2 id="tests">8. Test before you launch</h2><p>Add a few test questions under{" "}<b>Tests</b>{" "}and run them. Every save is a version you can restore.</p><h2 id="team">9. Invite your team</h2><p>Under{" "}<b>Settings</b>, then{" "}<b>Members</b>, invite teammates as Owner, Admin, Builder, Support agent or Viewer, or make a custom role.</p>
            <p className="note">Stuck on a step?{" "}<a href="/contact">Contact the team</a>, or read the{" "}<a href="/faq">questions and answers</a>.</p>
          </div>
        </div>
      </section>
    </>
  );
}
