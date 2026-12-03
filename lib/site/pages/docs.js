import { crumbs, code } from "../parts.js";

const STEPS = [
  ["account", "Create your account", `<p>Sign up and name your workspace. A first agent is waiting for you in the dashboard.</p>`],
  ["knowledge", "Add knowledge", `<p>Open the agent and go to <b>Knowledge</b>. Paste text, upload PDF or Word files, add a page or crawl your whole site, import Notion, or write exact Q&amp;A pairs.</p><p>Turn on <b>strict knowledge</b> if the agent should only answer from your content.</p>`],
  ["playground", "Try it in the playground", `<p>Ask the questions your customers ask. The <b>Last answer, explained</b> card shows which sources and actions each reply used.</p>`],
  ["procedures", "Write procedures", `<p>Start from a template: refunds, identity check, plan change or password reset. Edit the steps and limits to match how your team works.</p>`],
  ["actions", "Turn on actions", `<p>Switch on human handoff first. Then add lead capture, booking, Slack alerts, your own API, Shopify, Stripe or HubSpot. Risky actions ask the customer to confirm.</p>`],
  ["appearance", "Make it yours", `<p>Under <b>Appearance</b>, set the name, colours, avatar, welcome message and suggested questions. The preview updates as you type.</p>`],
  ["embed", "Put it on your site", `<p>Under <b>Channels</b>, then <b>Website</b>, copy the script tag and paste it before <code>&lt;/body&gt;</code>.</p>`],
  ["tests", "Test before you launch", `<p>Add a few test questions under <b>Tests</b> and run them. Every save is a version you can restore.</p>`],
  ["team", "Invite your team", `<p>Under <b>Settings</b>, then <b>Members</b>, invite teammates as Owner, Admin, Builder, Support agent or Viewer, or make a custom role.</p>`],
];

export const docs = {
  path: "/docs", slug: "docs", section: "developers", group: "Developers", crumbs: [], mono: true,
  title: "Getting started",
  description: "Set up your first Parley agent: add knowledge, test it in the playground, write procedures, turn on actions, style the widget, embed it on your site, test and invite your team.",
  render(state, { base }) {
    const body = `
<section class="opener">
  <div class="container">
    ${crumbs(this)}
    <h1>Your first agent, in nine steps</h1>
    <p class="lead">From an empty workspace to a tested agent on your website. Each step is one tab in the dashboard.</p>
  </div>
</section>
<section class="prose-wrap">
  <div class="container prose-grid">
    <nav class="toc" aria-label="On this page"><p>On this page</p><ol>${STEPS.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join("")}</ol></nav>
    <div class="prose">
      ${STEPS.map(([id, t, h], i) => `<h2 id="${id}">${i + 1}. ${t}</h2>${h}${id === "embed" ? code("index.html", `<script src="${base}/embed.js" data-agent="agt_your_agent_id" defer></script>`) : ""}`).join("")}
      <p class="note">Stuck on a step? <a href="/contact">Contact the team</a>, or read the <a href="/faq">questions and answers</a>.</p>
    </div>
  </div>
</section>`;
    return { body, schema: [{ "@context": "https://schema.org", "@type": "HowTo", name: "Set up your first Parley agent", step: STEPS.map(([id, t], i) => ({ "@type": "HowToStep", position: i + 1, name: t, url: `${base}/docs#${id}` })) }] };
  },
};
