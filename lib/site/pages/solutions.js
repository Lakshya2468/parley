import { featurePage } from "./feature.js";

export const ecommerce = featurePage({
  path: "/solutions/ecommerce", slug: "ecommerce", section: "solutions", group: "Solutions", crumbs: [],
  title: "Parley for online shops", h1: "Where is my order, answered all night",
  description: "Parley for online shops: an AI agent that answers order status, returns and delivery questions from your policies, looks up Shopify orders, and starts returns after the customer confirms.",
  lede: "Order status, returns and delivery questions, answered from your own policies and your Shopify store.",
  shot: "widget",
  rows: [
    { title: "The questions that fill the inbox", text: "Load your shipping and returns pages once. The agent answers from them and links the source.", panel: [["Where is my order?", "Shopify order lookup"], ["Can I return this?", "Your returns policy, step by step"], ["Do you ship to…?", "Your delivery page"], ["Which size or model?", "Product lists in the chat"]] },
    { title: "Returns without the back-and-forth", text: "The returns procedure checks the order, asks for the reason, shows a summary and waits for a yes.", shot: "procedures" },
  ],
  close: { title: "Give your team the hard tickets only.", line: "Connect your store and paste your returns policy." },
});

export const saas = featurePage({
  path: "/solutions/saas", slug: "saas", section: "solutions", group: "Solutions", crumbs: [],
  title: "Parley for software companies", h1: "Answers from your docs, inside your product",
  description: "Parley for software companies: an AI agent trained on your docs that answers in-app and in Slack, verifies signed-in users, manages Stripe subscriptions and opens tickets in your helpdesk.",
  lede: "Train it on your docs and changelog. Put it in your app, your Slack community and your support inbox.",
  shot: "knowledge",
  rows: [
    { title: "It knows who is asking", text: "Pass the signed-in user with Parley.identify and a signed hash, so the agent can act on the right account.", panel: [["Verified users", "HMAC-signed identity"], ["Plan changes", "Stripe subscriptions, with confirmation"], ["Password resets", "A ready procedure"], ["In-app chat", "Open it from your own buttons"]] },
    { title: "Escalations land in your helpdesk", text: "Bugs and billing disputes go to a person, as a ticket in the tool your team already uses.", panel: [["Zendesk, Intercom, HubSpot", "And six more"], ["Slack alert", "For urgent ones"], ["Full transcript", "Attached to every ticket"]] },
  ],
  close: { title: "Let the docs answer the docs questions.", line: "Crawl your help centre and embed the widget in your app." },
});

export const agencies = featurePage({
  path: "/solutions/agencies", slug: "agencies", section: "solutions", group: "Solutions", crumbs: [],
  title: "Parley for agencies", h1: "One workspace per client, your name on it",
  description: "Parley for agencies: separate workspaces per client, roles for your team and theirs, white-label chat without Parley branding, and version history to roll back changes.",
  lede: "Build agents for clients in separate workspaces, with your brand on the chat instead of ours.",
  rows: [
    { title: "Clients kept apart", text: "Each client gets a workspace with its own agents, inbox, members and audit log.", panel: [["Workspaces", "One per client"], ["Roles", "Your builders, their support agents"], ["Audit log", "Per workspace"]] },
    { title: "Your brand on the widget", text: "Remove “Powered by Parley” on the Standard plan and up, and set the client’s name, colours and avatar.", panel: [["White label", "Standard plan and up"], ["Appearance", "Name, colours, avatar, welcome"], ["Versions", "Roll back a client change"]] },
  ],
  close: { title: "Add Parley to your service list.", line: "Start with one client on the free plan." },
});
