import { featurePage } from "./feature.js";

const P = [["/product", "Product"]];

export const helpdesk = featurePage({
  path: "/product/helpdesk", slug: "helpdesk", section: "product", group: "Product", crumbs: P,
  title: "Helpdesk", h1: "Your team, one click behind the agent",
  description: "Parley includes a helpdesk: a shared inbox with live takeover, routing rules, teams, macros, tags, notes, AI-drafted replies, CSAT and business hours, plus tickets in nine external helpdesks.",
  lede: "When the agent should step back, the conversation lands in a shared inbox with the whole transcript.",
  rows: [
    { title: "Take over any conversation", text: "Reply as a person and the AI pauses on that conversation. Hand it back when you are done.", panel: [["Views", "Needs a human, assigned to me, unassigned, handled by AI, resolved"], ["Takeover", "Live, from any channel"], ["Drafts", "AI-written replies you edit and send"], ["Notes", "Private to your team"]] },
    { title: "Route it to the right person", text: "Rules send conversations to teams by channel, topic or tag. Business hours decide when people are promised a human.", panel: [["Routing rules", "By channel, tag or content"], ["Teams", "Group agents by skill"], ["Macros", "Saved replies"], ["Custom statuses", "Match your workflow"], ["CSAT", "A rating after each conversation"]] },
    { title: "Already on another helpdesk?", text: "Handoffs can open a ticket where your team already works, with the transcript attached.", panel: [["Zendesk", "Tickets"], ["Freshdesk", "Tickets"], ["HubSpot", "Tickets"], ["Salesforce", "Cases"], ["Intercom, Zoho Desk, Gorgias, Help Scout, Odoo", "Tickets"]] },
  ],
  faq: [
    ["Does a human reply stop the AI?", "Yes. When a teammate replies, the agent pauses on that conversation until someone hands it back."],
    ["Can handoffs go to Zendesk or Freshdesk?", "Yes. A handoff can open a ticket in Zendesk, Freshdesk, HubSpot, Salesforce, Intercom, Zoho Desk, Gorgias, Help Scout or Odoo, with the transcript attached."],
    ["What happens outside business hours?", "Set your hours per workspace. If a customer asks for a person when nobody is on, the agent says the team is offline and asks for an email so a teammate can reply later."],
  ],
  close: { title: "Keep the hard cases human.", line: "Turn on handoff, invite a teammate, and watch the inbox." },
});

export const testing = featurePage({
  path: "/product/testing", slug: "testing", section: "product", group: "Product", crumbs: P,
  title: "Testing", h1: "Know what it will say before customers do",
  description: "Test a Parley agent before publishing: test questions with expected answers, simulated customers with goals, an AI judge that grades both, answer traces and version history with rollback.",
  lede: "Write test questions and simulated customers, then let an AI judge grade every change before it goes live.",
  rows: [
    { title: "Tests that read like tickets", text: "A test is a question and the answer you expect. A simulation is a customer with a goal and a personality, played out over several turns.", panel: [["Test questions", "Question plus expected answer"], ["Simulations", "A persona and a goal, up to eight turns"], ["AI judge", "Grades each run, with reasons"], ["Free to run", "Test runs use no message credits"]] },
    { title: "Every change, versioned", text: "Each save is a version. Compare, restore an earlier one, and read the trace behind any answer: which sources it used and which actions it ran.", panel: [["Versions", "Every save, restorable"], ["Answer trace", "Sources, actions, model, timing"], ["Playground", "Chat with the draft first"]] },
  ],
  close: { title: "Change it, then check it.", line: "Write five test questions before your first launch." },
});

export const analytics = featurePage({
  path: "/product/analytics", slug: "analytics", section: "product", group: "Product", crumbs: P,
  title: "Analytics", h1: "See what customers ask, and what was missing",
  description: "Parley analytics show conversation volume, AI resolution rate, handoffs, response times, CSAT, AI-labelled topics and sentiment, and knowledge gaps. Backstage is an AI analyst you can question in plain English.",
  lede: "Volume, resolution rate, handoffs and CSAT, plus the questions your knowledge could not answer.",
  rows: [
    { title: "The numbers support leads ask for", text: "Filter by agent, channel and date. Open any figure to read the conversations behind it.", panel: [["Volume", "Conversations and messages"], ["AI resolution rate", "Solved without a person"], ["Handoffs", "How many, and why"], ["Response time", "Human and AI"], ["CSAT", "Ratings and comments"]] },
    { title: "Backstage, your AI analyst", text: "Ask about your customers in plain English. It finds knowledge gaps, proposes fixes, and you test and approve each one. A daily audit runs on its own.", panel: [["Topics and sentiment", "Labelled by AI"], ["Knowledge gaps", "Questions with no good source"], ["Suggested fixes", "You test and approve"], ["Daily audit", "A summary each morning"]] },
  ],
  close: { title: "Fix the gaps it finds.", line: "Analytics fill in from your first real conversation." },
});
