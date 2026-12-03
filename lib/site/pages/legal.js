// Legal pages: drafts that say plainly they need the owner's text. Facts listed come from what the code processes.
import { crumbs, fill } from "../parts.js";

const PROCESSORS = [
  ["Google (Gemini API)", "Writes agent replies, when the agent uses Gemini"],
  ["Anthropic (Claude API)", "Writes agent replies, when the agent uses Claude"],
  ["Meta", "WhatsApp, Messenger and Instagram messages, when connected"],
  ["Twilio", "Phone calls and SMS, when connected"],
  ["Slack, Telegram", "Messages on those channels, when connected"],
  ["Stripe", "Billing, when paid plans are on"],
  ["Your helpdesk", "Handoff tickets, when connected"],
];

function legal({ path, slug, title, description, covers, extra = "" }) {
  return {
    path, slug, title, description, group: "Legal", crumbs: [], noindex: true,
    render() {
      const body = `
<section class="opener"><div class="container">${crumbs(this)}<h1>${title}</h1>
  <p class="lead">${fill(slug, "Draft: this page needs your legal text before launch.")}</p></div></section>
<section class="prose-wrap"><div class="container prose-grid"><div></div><div class="prose">
  <p class="note">This page is a placeholder. The points below list what it has to cover, drawn from what Parley stores and sends today. It is not legal advice.</p>
  <h2>What this page must cover</h2>
  <ul>${covers.map((c) => `<li>${c}</li>`).join("")}</ul>
  ${extra}
  <h2>Last updated</h2><p>${fill(`${slug}-date`, "Date of the published version")}</p>
</div></div></section>`;
      return { body };
    },
  };
}

const processorList = `<h2>Services that may process data</h2><div class="table-wrap"><table class="index-table"><thead><tr><th scope="col">Service</th><th scope="col">Why</th></tr></thead><tbody>${PROCESSORS.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join("")}</tbody></table></div>`;

export const privacy = legal({
  path: "/legal/privacy", slug: "privacy", title: "Privacy policy",
  description: "How Parley collects, uses and protects personal data. Draft awaiting the owner's text.",
  covers: ["Who runs the service and how to reach them", "Data Parley stores: account details, workspace members, conversations and transcripts, contact details customers share, captured leads, knowledge you upload, audit logs", "Why each is kept, and the legal basis", "How long data is kept, including the retention setting per workspace", "PII redaction in transcripts", "People’s rights: access, correction, deletion, export", "Cookies: a session cookie after sign-in; the site stores the theme choice in the browser"],
  extra: processorList,
});
export const terms = legal({
  path: "/legal/terms", slug: "terms", title: "Terms of service",
  description: "The terms for using Parley. Draft awaiting the owner's text.",
  covers: ["Who the agreement is with", "Plans, message credits, top-ups and auto-recharge", "Acceptable use, including what agents may not be used for", "Your responsibility for agent answers and actions you configure", "Availability, support and changes to the service", "Cancellation, refunds and what happens to your data", "Liability and governing law"],
});
export const dpa = legal({
  path: "/legal/dpa", slug: "dpa", title: "Data processing agreement",
  description: "Parley's data processing terms for customers. Draft awaiting the owner's text.",
  covers: ["Roles: the customer as controller, Parley as processor", "Categories of data and of people", "Security measures: roles and permissions, SSO, audit log, masked secrets, PII redaction, retention", "Sub-processors and how customers are told of changes", "International transfers", "Breach notification", "Deletion or return of data at the end of the contract"],
  extra: processorList,
});
export const cookies = legal({
  path: "/legal/cookies", slug: "cookies", title: "Cookie policy",
  description: "Which cookies and browser storage Parley uses. Draft awaiting the owner's text.",
  covers: ["A session cookie set when you sign in to the dashboard", "Browser storage for the chosen theme (light or dark) on this site", "Browser storage in the chat widget to keep a visitor’s conversation open", "Third-party fonts loaded from Fontshare and Google Fonts", "No advertising or analytics cookies are set by this site today"],
});
