import { featurePage } from "./feature.js";

export const channels = featurePage({
  path: "/channels", slug: "channels", section: "product", group: "Product", crumbs: [["/product", "Product"]],
  title: "Channels", h1: "Answer where customers already write",
  description: "Deploy one Parley agent to your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS, with every handoff in one inbox.",
  lede: "One agent on your website, WhatsApp, Messenger, Instagram, Slack, Telegram, email, phone and SMS.",
  shot: "channels",
  rows: [
    { id: "website", title: "Website", text: "A chat bubble from one script tag, an inline chat, or a share link. Limit it to your own domains and verify signed-in users.", panel: [["Bubble", "One script tag before &lt;/body&gt;"], ["Inline", "An iframe anywhere on a page"], ["Share link", "A full-page chat"], ["Verified users", "Parley.identify with a signed hash"]] },
    { id: "messaging", title: "WhatsApp, Messenger, Instagram", text: "Connect a Meta app, paste the callback URL and verify token Parley shows you, and the agent replies in each app.", panel: [["WhatsApp", "Phone number ID, token, app secret"], ["Messenger", "Page token and app secret"], ["Instagram", "A professional account linked to your Page"]] },
    { id: "team-chat", title: "Slack and Telegram", text: "In Slack the agent answers DMs and mentions in threads. Telegram is the quickest channel to try: paste a BotFather token.", panel: [["Slack", "Bot token and signing secret"], ["In Slack", "DMs, and mentions answered in a thread"], ["Telegram", "A BotFather token"], ["Webhook", "Parley registers it for you"]] },
    { id: "email", title: "Email", text: "Parley reads your support inbox and replies in the same thread. It skips auto-replies and newsletters.", panel: [["Mailbox", "IMAP and SMTP, Gmail app passwords work"], ["Or a webhook", "Any inbound-parse service"], ["Threads", "Replies stay in the customer’s thread"], ["Filters", "Skips auto-replies and newsletters"]] },
    { id: "phone", title: "Phone and SMS", text: "With a Twilio number the agent takes calls, transfers to a person, takes voicemail, places outbound calls and answers texts.", panel: [["Inbound calls", "With transfer to a person"], ["Outbound calls", "From the API or MCP"], ["Voicemail and SMS", "On the same number"]] },
  ],
  close: { title: "Start with the channel that is loudest.", line: "Switch on the website first, then add one channel at a time." },
});

export const integrations = featurePage({
  path: "/integrations", slug: "integrations", section: "product", group: "Product", crumbs: [["/product", "Product"]],
  title: "Integrations", h1: "Connect the tools behind your answers",
  description: "Parley connects to Shopify, Stripe, HubSpot, Calendly, Slack, Notion, your own APIs and nine helpdesks including Zendesk, Freshdesk, Salesforce and Intercom.",
  lede: "Actions reach into the tools you already run, so the agent can look things up and change them.",
  rows: [
    { title: "Commerce and billing", text: "Look up orders and manage subscriptions without leaving the chat.", panel: [["Shopify", "Order lookups"], ["Stripe", "Subscriptions and billing"], ["HubSpot", "Contacts and tickets"], ["Calendly", "Real open slots for bookings"]] },
    { title: "Your own systems", text: "Describe an endpoint and when to call it. Secrets stay on the server and show masked in the dashboard.", panel: [["Custom API", "Any HTTPS endpoint"], ["Webhooks", "Signed events out"], ["REST API and MCP", "Run agents from your code"]] },
    { title: "Helpdesks for handoff", text: "Handoffs can open tickets where your team already works.", panel: [["Zendesk, Freshdesk, HubSpot", "Tickets"], ["Salesforce", "Cases"], ["Intercom, Zoho Desk, Gorgias", "Tickets"], ["Help Scout, Odoo", "Tickets"]] },
  ],
  close: { title: "Plug in one tool, then the next.", line: "Every integration is an action you can switch off." },
});

export const security = featurePage({
  path: "/security", slug: "security", section: "product", group: "Product", crumbs: [],
  title: "Security", h1: "Controls a support lead can explain to IT",
  description: "Parley security: roles and custom permissions, single sign-on over OpenID Connect, an audit log, API keys, signed webhooks, PII redaction, data retention, an embed-domain allowlist and rate limits.",
  lede: "Roles, single sign-on, an audit log, PII redaction and retention rules, set per workspace.",
  rows: [
    { title: "Who can do what", text: "Five built-in roles and custom ones, per workspace.", panel: [["Roles", "Owner, Admin, Builder, Support agent, Viewer"], ["Custom roles", "Pick permissions one by one"], ["Single sign-on", "Okta, Entra ID, Google Workspace and any OpenID Connect provider"], ["Audit log", "Every change, who made it, when"]] },
    { title: "What it keeps, and for how long", text: "Redact personal data from transcripts and delete conversations after a set number of days.", panel: [["PII redaction", "Masks personal data in transcripts"], ["Retention", "Automatic deletion after a set time"], ["Masked secrets", "API keys and tokens never shown in full"]] },
    { title: "Who can reach the agent", text: "Lock the widget to your own domains and rate-limit visitors.", panel: [["Allowed domains", "Enforced by the browser"], ["Rate limits", "Per visitor and per API key"], ["Signed webhooks", "Verify every event"], ["Verified users", "HMAC-signed identity"]] },
  ],
  faq: [
    ["Is Parley SOC 2 or HIPAA certified?", "Certifications belong to the company running the service. Parley’s status here is not yet published; ask the team on the contact page."],
    ["Does Parley support single sign-on?", "Yes. Any OpenID Connect provider works, including Okta, Microsoft Entra ID and Google Workspace."],
    ["Can I delete conversations automatically?", "Yes. Set a retention period per workspace and older conversations are deleted on schedule."],
  ],
  close: { title: "Bring your security questions.", line: "The contact page reaches the team directly." },
});
