import { esc, primaryAction } from "../layout.js";
import { shot, questions, faqSchema, close, code } from "../parts.js";
import { PLANS } from "../../platform.js";

export const HOME_FAQ = [
  ["What is Parley?", "Parley is an AI customer-support agent. You train it on your own content, and it answers customers on your website and messaging channels, takes actions such as refunds and bookings, and hands the conversation to your team when it should."],
  ["Does the agent make things up?", "With strict knowledge on, it answers only from the content you gave it and says when it does not know. Every answer lists the sources it used."],
  ["What happens when it cannot help?", "It hands the conversation to a person. The chat lands in Parley’s inbox, or as a ticket in Zendesk, Freshdesk, HubSpot or six other helpdesks, with the whole transcript attached."],
  ["Which AI models does Parley use?", "Each agent runs on Google Gemini or Anthropic Claude. You pick the model per agent."],
  ["What is a message credit?", "One reply written by the agent uses one credit. Test runs in the dashboard do not use credits."],
];

const CHANNELS = [
  ["Website", "Chat bubble, inline chat or a share link", "One script tag"],
  ["WhatsApp", "Replies to customer messages", "A Meta app"],
  ["Messenger", "Answers your Facebook Page", "A Page token"],
  ["Instagram", "Answers direct messages", "A professional account"],
  ["Slack", "DMs and mentions, in threads", "A Slack app"],
  ["Telegram", "Runs your bot", "A BotFather token"],
  ["Email", "Replies in the same thread", "IMAP and SMTP, or a webhook"],
  ["Phone", "Takes calls, transfers to a person", "A Twilio number"],
  ["SMS", "Answers texts", "The same Twilio number"],
];

export const home = {
  path: "/", slug: "home", group: "Product", priority: "1.0", mono: true,
  title: "Parley: AI support agents that answer and act",
  ogTitle: "Parley: answers customers, then finishes the job",
  description: "Parley is an AI customer-support agent trained on your own docs. It answers on your website, WhatsApp, Slack, email and phone, takes actions like refunds, and hands off to your team.",
  preload: `<link rel="preload" as="image" href="/site/img/widget-480.webp" imagesrcset="/site/img/widget-480.webp 480w, /site/img/widget-800.webp 800w" imagesizes="(min-width: 60rem) 22vw, 40vw" fetchpriority="high">`,
  render(state, { base }) {
    const act = primaryAction(state);
    const free = PLANS.free;
    const body = `
<section class="hero">
  <div class="container hero-grid">
    <div class="hero-text">
      <h1>Answers customers. Then finishes the job.</h1>
      <p class="lead">An AI support agent trained on your docs, live on every channel.</p>
      <div class="actions">
        <a class="btn btn--ink" href="${act.href}">${esc(act.label)}</a>
        <button class="btn btn--card" type="button" id="tryLive" data-ask-agent>Ask our agent</button>
      </div>
      <p class="terms">${state.user ? "You’re signed in. Your agents are in the dashboard." : `Free plan: ${free.credits} message credits a month.`}</p>
      <p class="terms" data-agent-status aria-live="polite"></p>
    </div>
    <div class="desk-scene desk" aria-label="Parley at work: a chat widget, a refund procedure and a confirmed return" role="img">
      ${shot("steps", { cls: "sheet-back", sizes: "(min-width: 60rem) 40vw, 70vw" })}
      ${shot("widget", { cls: "sheet-front", eager: true, sizes: "(min-width: 60rem) 22vw, 40vw" })}
      <div class="index-card stock" aria-hidden="true">
        <p class="card-head">Return, order 1042</p>
        <p>Blue enamel pan, unused.</p>
        <p>The customer read the summary and said yes.</p>
        <span class="pressed">Confirmed</span>
      </div>
    </div>
  </div>
</section>

<section class="run" id="how">
  <div class="container">
    <div class="run-head">
      <h2>From pasted policy to finished refund</h2>
      <p class="lead">Four tabs in the dashboard, in the order you set them up.</p>
    </div>
    <div class="run-grid">
      <ol class="run-steps">
        <li class="run-step" data-run-step><h3>Teach it what you know</h3><p>Paste policies, upload PDFs, crawl your site or write exact answers. Every reply cites the source it used.</p>${shot("knowledge", { cls: "run-shot" })}</li>
        <li class="run-step" data-run-step><h3>Brief it like a new hire</h3><p>Procedures are numbered steps with limits: refunds, identity checks, plan changes. The agent follows them in order.</p>${shot("procedures", { cls: "run-shot" })}</li>
        <li class="run-step" data-run-step><h3>Let it act, after a yes</h3><p>Order lookups, refunds, bookings, your own API. Anything risky waits for the customer to confirm.</p>${shot("actions", { cls: "run-shot" })}</li>
        <li class="run-step" data-run-step><h3>Put it where customers write</h3><p>Switch on a channel and paste one credential. Handoffs from every channel land in one inbox.</p>${shot("channels", { cls: "run-shot" })}</li>
      </ol>
      <div class="run-stage" data-run-stage aria-hidden="true">
        ${shot("knowledge")}${shot("procedures")}${shot("actions")}${shot("channels")}
      </div>
    </div>
  </div>
</section>

<section class="index" id="features">
  <div class="container">
    <div class="index-head">
      <h2>Nine places it already answers</h2>
      <p class="lead">One agent and one inbox, whichever channel the customer picks. <a href="/channels">See every channel</a></p>
    </div>
    <div class="table-wrap">
      <table class="index-table">
        <thead><tr><th scope="col">Channel</th><th scope="col">What it does</th><th scope="col">What you connect</th></tr></thead>
        <tbody>${CHANNELS.map(([c, w, n]) => `<tr><td>${c}</td><td>${w}</td><td>${n}</td></tr>`).join("")}</tbody>
      </table>
    </div>
  </div>
</section>

<section class="switch-sec" id="embed">
  <div class="container switch-grid">
    <div>
      <h2>One line on your site</h2>
      <p class="lead">Or call the same agent from your code, or from Claude and ChatGPT over MCP.</p>
    </div>
    <div data-switch>
      <div class="seg" role="tablist" aria-label="Ways to connect">
        <button type="button" role="tab" id="t-web" aria-controls="p-web" aria-selected="true">Website</button>
        <button type="button" role="tab" id="t-api" aria-controls="p-api" aria-selected="false" tabindex="-1">REST API</button>
        <button type="button" role="tab" id="t-mcp" aria-controls="p-mcp" aria-selected="false" tabindex="-1">MCP</button>
      </div>
      <div class="panels">
        <div role="tabpanel" id="p-web" aria-labelledby="t-web" tabindex="0">${code("index.html, before &lt;/body&gt;", `<script src="${base}/embed.js"\n        data-agent="agt_your_agent_id" defer></script>`)}</div>
        <div role="tabpanel" id="p-api" aria-labelledby="t-api" tabindex="0">${code("Terminal", `curl ${base}/api/v1/chat \\\n  -H "Authorization: Bearer $PARLEY_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"agentId": "agt_your_agent_id", "message": "Where is order 1042?"}'`)}</div>
        <div role="tabpanel" id="p-mcp" aria-labelledby="t-mcp" tabindex="0">${code("MCP client config", `{\n  "mcpServers": {\n    "parley": {\n      "url": "${base}/mcp",\n      "headers": { "Authorization": "Bearer YOUR_API_KEY" }\n    }\n  }\n}`)}</div>
      </div>
    </div>
  </div>
</section>

<section class="price-band board" aria-labelledby="price-h">
  <div class="container price-grid">
    <div>
      <p class="price-figure"><b>$${free.price}</b><span>a month</span></p>
      <h2 id="price-h">Start on the free plan. Upgrade when the agent earns it.</h2>
    </div>
    <div>
      <ul class="price-list">
        <li><span>Message credits a month</span><span>${free.credits}</span></li>
        <li><span>Agents</span><span>${free.agents}</span></li>
        <li><span>Team seats</span><span>${free.members}</span></li>
      </ul>
      <div class="price-act"><a class="btn btn--paper" href="${act.href}">${esc(act.label)}</a><a href="/pricing">Compare every plan</a></div>
    </div>
  </div>
</section>

${questions(HOME_FAQ)}
${close(state, { title: "Stop answering the same question twice.", line: "Setup takes about ten minutes, and the free plan needs no sales call." })}`;
    return { body, schema: [faqSchema(HOME_FAQ), {
      "@context": "https://schema.org", "@type": "SoftwareApplication", name: "Parley", applicationCategory: "BusinessApplication", operatingSystem: "Web",
      description: "AI customer-support agent trained on your own content, with actions, a helpdesk and deployment to web, messaging, email and phone.",
      offers: Object.values(PLANS).filter((p) => p.price !== null).map((p) => ({ "@type": "Offer", name: p.name, price: String(p.price), priceCurrency: "USD" })),
    }] };
  },
};
