import { opener, questions, faqSchema, close, fill, crumbs } from "../parts.js";
import { HOME_FAQ } from "./home.js";
import { PLANS } from "../../platform.js";

const FAQ = [
  ...HOME_FAQ,
  ["How is Parley different from a chatbot?", "A chatbot answers. Parley also follows written procedures and takes actions, such as looking up an order or starting a return, and asks the customer to confirm before anything risky."],
  ["Which channels does Parley support?", "Website (bubble, inline chat or share link), WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone calls and SMS, plus a REST API and an MCP server."],
  ["How long does setup take?", "About ten minutes for a first agent on your website: add a policy page, try it in the playground, paste one script tag."],
  ["Can it speak my customers’ language?", "By default it replies in the visitor’s language. You can also fix one reply language per agent."],
  ["Can my team take over a conversation?", "Yes. Any teammate can reply from the inbox, and the agent pauses on that conversation until it is handed back."],
  ["How much does Parley cost?", `There is a free plan with ${PLANS.free.credits} message credits a month. Paid plans start at $${PLANS.hobby.price} a month. See the pricing page for every plan.`],
  ["Where is my data stored?", "Conversations, contacts and knowledge are stored by the service that runs your Parley workspace. The hosting region is not yet published; ask the team on the contact page."],
];

export const faq = {
  path: "/faq", slug: "faq", section: "resources", group: "Company", crumbs: [],
  title: "Questions and answers",
  description: "Plain answers about Parley: what it is, how it differs from a chatbot, channels, models, setup time, languages, handoff, pricing and data.",
  render(state) {
    const body = opener(this, state, { title: "Questions, answered plainly", lede: "If yours is not here, ask the agent in the corner. It is Parley, answering from these pages." })
      + questions(FAQ, { title: "Everything people ask us" }) + close(state, { title: "Still deciding?", line: "The free plan is the fastest way to find out." });
    return { body, schema: [faqSchema(FAQ)] };
  },
};

export const about = {
  path: "/about", slug: "about", section: "resources", group: "Company", crumbs: [],
  title: "About Parley",
  description: "Why Parley exists: support teams answer the same questions every day, and an agent that can read the policy and finish the task gives them that time back.",
  render(state) {
    const body = opener(this, state, {
      title: "Support teams should not answer the same question twice",
      lede: "Parley exists so an agent reads the policy, does the routine task, and leaves people the conversations that need a person.",
    }) + `
<section class="prose-wrap"><div class="container prose-grid"><div></div><div class="prose">
  <h2>What we believe</h2>
  <p>An answer is only half the job. The customer who asks about a return wants the return started. So Parley follows written procedures and takes real actions, and it asks before anything risky.</p>
  <p>The agent should show its sources, say when it does not know, and hand over gracefully. Your team should always be one click away.</p>
  <h2>Who is behind Parley</h2>
  <p>${fill("company-story", "The founding story, the team and where you are based go here.")}</p>
</div></div></section>` + close(state, { title: "Try the agent this page describes.", line: "The free plan takes about ten minutes to set up." });
    return { body };
  },
};

export const contact = {
  path: "/contact", slug: "contact", section: "resources", group: "Company", crumbs: [],
  title: "Contact",
  description: "Contact the Parley team about sales, enterprise plans, security questions or support, or ask the Parley agent on this page for an instant answer.",
  render(state) {
    const body = `
<section class="opener opener--split"><div class="container opener-grid">
    <div class="opener-text">
      ${crumbs(this)}
      <h1>Talk to the team behind Parley</h1>
      <p class="lead">For a quick answer, ask the agent. For sales, security or anything else, write to us.</p>
      <div class="actions"><button class="btn btn--card" type="button" data-ask-agent>Ask our agent</button></div>
      <p class="terms" data-agent-status aria-live="polite"></p>
      <p class="terms">Email: ${fill("contact-email", "support address to be added")}</p>
    </div>
    <form class="form stock proof-panel" data-endpoint="" novalidate>
      <div class="field"><label for="c-name">Your name</label><input class="input" id="c-name" name="name" autocomplete="name" required></div>
      <div class="field"><label for="c-email">Work email</label><input class="input" id="c-email" name="email" type="email" autocomplete="email" inputmode="email" required></div>
      <div class="field"><label for="c-topic">What is it about?</label><select class="input" id="c-topic" name="topic"><option>Sales and plans</option><option>Enterprise</option><option>Security</option><option>Support</option><option>Something else</option></select></div>
      <div class="field"><label for="c-msg">Message</label><textarea class="input" id="c-msg" name="message" required></textarea></div>
      <button class="btn btn--ink" type="submit">Send message</button>
      <p class="help" data-form-status aria-live="polite"></p>
    </form>
</div></section>`;
    return { body };
  },
};

const RELEASES = [
  ["2026-12-02", "Dashboard fixes and faster embeds", ["Knowledge and Settings pages no longer crash", "The embed script preloads the chat for a faster first open", "Times show in UTC"]],
  ["2026-12-02", "Parley, first release", ["Agents with knowledge, procedures and actions", "Website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS", "Built-in helpdesk, analytics, tests and Backstage", "REST API, MCP server and webhooks"]],
];

export const changelog = {
  path: "/changelog", slug: "changelog", section: "resources", group: "Company", crumbs: [],
  title: "Changelog",
  description: "What changed in Parley, release by release.",
  render(state) {
    const body = opener(this, state, { title: "What changed, and when", lede: "Every release of Parley, newest first." }) + `
<section class="prose-wrap"><div class="container">${RELEASES.map(([d, t, items]) => `<article class="entry"><time datetime="${d}">${new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time><div><h2>${t}</h2><ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul></div></article>`).join("")}</div></section>`;
    return { body };
  },
};
