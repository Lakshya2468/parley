import { featurePage } from "./feature.js";
import { esc, primaryAction } from "../layout.js";
import { opener, close, questions, faqSchema } from "../parts.js";

const P = [["/product", "Product"]];

export const product = {
  path: "/product", slug: "product", section: "product", group: "Product", crumbs: [],
  title: "How Parley works",
  description: "Parley turns your help content into an AI support agent: it learns from your docs, follows written procedures, takes actions, answers on every channel and hands off to your team.",
  render(state) {
    const cards = [
      ["/product/knowledge", "Knowledge", "Docs, PDFs, web pages, Notion and exact Q&A answers, searched on every question."],
      ["/product/actions", "Procedures and actions", "Written playbooks plus real actions: refunds, bookings, order lookups, your API."],
      ["/channels", "Channels", "Website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS."],
      ["/product/helpdesk", "Helpdesk", "A shared inbox where your team takes over any conversation."],
      ["/product/testing", "Testing", "Test questions and simulated customers, graded before you publish."],
      ["/product/analytics", "Analytics", "What customers ask, what the agent solved, where knowledge is missing."],
    ];
    const body = opener(this, state, {
      title: "One agent, from first upload to first handoff",
      lede: "Parley is an AI support agent you train on your own content. It answers, acts, and passes the hard cases to a person.",
    }) + `
<section class="cards">
  <div class="container">
    <div class="cards-head"><h2>Six parts, one agent</h2></div>
    <div class="card-grid">${cards.map(([h, t, d]) => `<a class="card-link stock" href="${h}"><h3 class="card-title">${t}</h3><p>${d}</p><span class="more">Read about ${t.toLowerCase()}</span></a>`).join("")}</div>
  </div>
</section>` + close(state, { title: "See it answer your own questions.", line: "Add a few pages of your help content and try the agent in the playground." });
    return { body };
  },
};

export const knowledge = featurePage({
  path: "/product/knowledge", slug: "knowledge", section: "product", group: "Product", crumbs: P,
  title: "Knowledge", h1: "Train it on what you already wrote",
  description: "Train a Parley agent on pasted text, PDF and Word files, single pages, a whole website crawl, Notion and hand-written Q&A pairs. Every answer cites its source.",
  lede: "Parley searches your docs, files, pages and Q&A pairs on every question and cites what it used.",
  shot: "knowledge",
  rows: [
    { title: "Every format your help lives in", text: "Bring what you have. Nothing needs rewriting first.", panel: [["Text", "Paste policies or product details"], ["Files", "PDF, Word, Markdown, CSV, JSON, HTML"], ["Web pages", "One page, or a whole site by sitemap or links"], ["Notion", "Import pages with an integration token"], ["Q&A pairs", "Exact answers for exact questions"]] },
    { title: "Answers that show their work", text: "Each reply lists the sources it drew from. With strict knowledge on, the agent says when it does not know instead of guessing.", panel: [["Citations", "On every answer, in the chat"], ["Strict knowledge", "Only your content, or nothing"], ["Scheduled refresh", "Re-crawls a site on a schedule"], ["Include and exclude", "Pick which paths a crawl reads"]] },
  ],
  faq: [
    ["What can I train a Parley agent on?", "Pasted text, files (PDF, Word, Markdown, CSV, JSON, HTML), single web pages, whole websites by crawl, Notion pages and hand-written Q&A pairs."],
    ["Can it read scanned PDFs?", "Not yet. A scanned PDF has no text layer, so run it through OCR first and upload the result."],
    ["How does it stay up to date?", "Website sources can refresh on a schedule, and you can refresh any source by hand from the Knowledge tab."],
  ],
  close: { title: "Your help centre, answering in minutes.", line: "Start with one policy page. Add the rest as you go." },
});

export const actions = featurePage({
  path: "/product/actions", slug: "actions", section: "product", group: "Product", crumbs: P,
  title: "Procedures and actions", h1: "Brief it once. It does the job.",
  description: "Parley procedures are numbered playbooks the agent follows, and actions let it hand off, capture leads, book meetings, call your API, and use Shopify, Stripe and HubSpot, with confirmation before anything risky.",
  lede: "Procedures tell the agent how your team works. Actions let it finish the task, after the customer says yes.",
  shot: "procedures",
  rows: [
    { title: "Playbooks in plain words", text: "Write numbered steps, required checks and limits, the way you would brief a new teammate. Start from four templates.", panel: [["Returns and refunds", "Template"], ["Identity check", "Template"], ["Plan changes", "Template"], ["Password reset", "Template"]] },
    { title: "Real actions, with a yes first", text: "Risky steps show the customer a summary and wait for confirmation. Every action run is logged on the conversation.", shot: "actions" },
    { title: "Replies with real controls", text: "On the website the agent can answer with buttons, cards, product lists, forms and order trackers instead of a wall of text.", panel: [["Hand off to a human", "Inbox or your helpdesk"], ["Collect leads", "Name, email, phone"], ["Book a meeting", "Calendly slots or any link"], ["Custom API", "Your own endpoints"], ["Shopify, Stripe, HubSpot", "Orders, subscriptions, contacts"], ["Slack alert", "Ping your team"]] },
  ],
  faq: [
    ["Can the agent issue refunds on its own?", "Only through an action you connect, and only after the customer confirms the summary it shows. Your procedure sets the limits, such as never refunding more than the order total."],
    ["What is a procedure?", "A numbered set of steps with conditions and limits that the agent follows when a situation matches, such as a return or an identity check."],
    ["Which actions can I connect?", "Hand off to a human, collect leads, book meetings through Calendly or any link, send Slack alerts, call your own API, and use Shopify, Stripe and HubSpot."],
  ],
  close: { title: "Let it finish what it starts.", line: "Turn on handoff first, then add one action at a time." },
});
