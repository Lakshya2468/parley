import { esc } from "../layout.js";
import { ICON } from "../layout.js";
import { opener, questions, faqSchema, close } from "../parts.js";
import { PLANS } from "../../platform.js";

const n = (x) => x.toLocaleString("en-US");
const FAQ = [
  ["What is a message credit?", "One reply written by the agent uses one credit. Replies your team writes, and test runs in the dashboard, use none."],
  ["What happens when credits run out?", "The agent tells visitors it has reached its limit until the next monthly period, unless you top up or turn on auto-recharge, which buys more credits when you fall below a threshold you set."],
  ["Can I change plans later?", "Yes. Move up or down from Settings, then Plan and usage, at any time."],
  ["Do I need a card for the free plan?", "No card details are asked for when you create a free workspace."],
];

export const pricing = {
  path: "/pricing", slug: "pricing", section: "pricing", group: "Product", crumbs: [], mono: true,
  title: "Pricing",
  description: `Parley pricing: a free plan with ${PLANS.free.credits} message credits a month, then Hobby at $${PLANS.hobby.price}, Standard at $${PLANS.standard.price} and Pro at $${PLANS.pro.price} a month, plus Enterprise.`,
  render(state) {
    const tiers = ["free", "hobby", "standard", "pro"].map((k) => [k, PLANS[k]]);
    const href = (k) => state.user ? "/app#/settings/billing" : state.needsSetup ? "/setup" : `/signup?plan=${k}`;
    const label = (k, p) => state.user ? "Change plan in settings" : k === "free" ? "Start free" : `Choose ${p.name}`;
    const plans = tiers.map(([k, p]) => `
      <article class="plan">
        <h3 class="plan-name">${p.name}</h3>
        <p class="plan-price"><b>$${p.price}</b><span>a month</span></p>
        <ul>
          <li>${ICON.check}<span>${n(p.credits)} message credits a month</span></li>
          <li>${ICON.check}<span>${p.agents} ${p.agents === 1 ? "agent" : "agents"}</span></li>
          <li>${ICON.check}<span>${p.members} team ${p.members === 1 ? "seat" : "seats"}</span></li>
          <li>${ICON.check}<span>Every channel and action</span></li>
          ${p.whiteLabel ? `<li>${ICON.check}<span>Your brand on the widget</span></li>` : ""}
        </ul>
        <a class="btn ${k === "free" ? "btn--ink" : "btn--card"}" href="${href(k)}">${esc(label(k, p))}</a>
      </article>`).join("");
    const rows = [["Message credits a month", (p) => n(p.credits)], ["Agents", (p) => n(p.agents)], ["Team seats", (p) => n(p.members)], ["White label", (p) => p.whiteLabel ? "Yes" : "No"]];
    const all = ["free", "hobby", "standard", "pro", "enterprise"].map((k) => PLANS[k]);
    const body = opener(this, state, {
      title: "Pay for replies, not for seats you never fill",
      lede: "Every plan has every channel and action. Plans differ in message credits, agents, seats and branding.",
    }) + `
<section class="plans"><div class="container"><h2 class="visually-hidden">Plans</h2><div class="plan-grid">${plans}</div>
  <p class="terms">Prices in US dollars, billed monthly. Need more than Pro? Enterprise starts at ${n(PLANS.enterprise.credits)} credits a month, priced with you: <a href="/contact">talk to the team</a>.</p>
</div></section>
<section class="compare"><div class="container"><h2>Every plan, side by side</h2><div class="table-wrap"><table>
  <thead><tr><th scope="col">Plan</th>${all.map((p) => `<th scope="col">${p.name}</th>`).join("")}</tr></thead>
  <tbody>
    <tr><th scope="row">Price a month</th>${all.map((p) => `<td>${p.price === null ? "Custom" : `$${p.price}`}</td>`).join("")}</tr>
    ${rows.map(([l, f]) => `<tr><th scope="row">${l}</th>${all.map((p) => `<td>${f(p)}</td>`).join("")}</tr>`).join("")}
  </tbody></table></div></div></section>`
    + questions(FAQ) + close(state, { title: "Start free. Upgrade when it pays.", line: "Move between plans from your dashboard at any time." });
    return { body, schema: [faqSchema(FAQ), { "@context": "https://schema.org", "@type": "Product", name: "Parley", description: this.description, offers: tiers.map(([, p]) => ({ "@type": "Offer", name: p.name, price: String(p.price), priceCurrency: "USD" })) }] };
  },
};
