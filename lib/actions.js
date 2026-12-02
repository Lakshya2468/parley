// Agent actions: tools the AI can call to *do* things, plus rich UI blocks.
import * as S from "./store.js";
import { safeFetch, emit } from "./platform.js";
import { escalate, saveLead } from "./helpdesk.js";

// Catalog shown in the dashboard.
export const ACTION_TYPES = {
  escalate: { label: "Hand off to a human", description: "Creates a ticket in your inbox (or Zendesk, Freshdesk, HubSpot) and pauses the AI until a teammate replies.", fields: ["when", "target"] },
  collect_lead: { label: "Collect leads", description: "Shows a short form to capture name, email and phone, saved under Leads.", fields: ["when", "fields", "title"] },
  book_meeting: { label: "Book a meeting", description: "Offers real open time slots from Calendly (with a token), or shares any booking link (Calendly, Cal.com…) as a card.", fields: ["when", "url", "label", "calendlyToken"] },
  custom_http: { label: "Custom API action", description: "Calls your own API with values the AI collects from the conversation.", fields: ["name", "description", "parameters", "method", "url", "headers", "body", "responsePath", "requireConfirmation"] },
  slack_notify: { label: "Notify Slack", description: "Posts a message to a Slack channel via an incoming webhook.", fields: ["when", "webhookUrl"] },
  shopify: { label: "Shopify", description: "Looks up orders and searches products in your Shopify store.", fields: ["shop", "token"] },
  stripe: { label: "Stripe billing", description: "Looks up a verified customer's subscription and can cancel it (with confirmation).", fields: ["secretKey", "allowCancel"] },
  hubspot_contact: { label: "HubSpot contact", description: "Creates or updates a contact in HubSpot CRM.", fields: ["token"] },
};

// Channels that can render rich UI blocks.
export const UI_CHANNELS = new Set(["web", "playground", "test"]);

const UI_TOOL = {
  name: "show_ui",
  description:
    "Show an interactive UI block in the chat instead of (or alongside) plain text. Use for: quick-reply buttons, a card with a link, a list of products/options, a short form to collect structured details, or a status/progress tracker. Keep text in your reply short when you show UI.",
  parameters: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["buttons", "card", "list", "form", "status"], description: "Kind of block." },
      title: { type: "string" },
      text: { type: "string", description: "Short supporting text." },
      image: { type: "string", description: "Image URL for a card." },
      url: { type: "string", description: "Link for a card." },
      buttons: { type: "array", description: "For buttons/card: options the visitor can tap.", items: { type: "object", properties: { label: { type: "string" }, url: { type: "string" } }, required: ["label"] } },
      items: { type: "array", description: "For list: entries.", items: { type: "object", properties: { title: { type: "string" }, subtitle: { type: "string" }, price: { type: "string" }, image: { type: "string" }, url: { type: "string" } }, required: ["title"] } },
      fields: { type: "array", description: "For form: inputs.", items: { type: "object", properties: { name: { type: "string" }, label: { type: "string" }, type: { type: "string", enum: ["text", "email", "tel", "number", "date", "textarea", "select"] }, options: { type: "array", items: { type: "string" } }, required: { type: "boolean" } }, required: ["name", "label"] } },
      steps: { type: "array", description: "For status: progress steps.", items: { type: "object", properties: { label: { type: "string" }, done: { type: "boolean" } }, required: ["label"] } },
      submitLabel: { type: "string" },
    },
    required: ["type"],
  },
};

const slug = (s) => String(s || "action").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40) || "action";

/** Build the tool list for an agent on a channel. Returns [{ name, description, parameters, run }]. */
export function buildTools(agent, channel) {
  const tools = [];
  if (UI_CHANNELS.has(channel)) tools.push({ ...UI_TOOL, run: (args, ctx) => (ctx.ui(sanitizeUi(args)), "Shown to the visitor.") });

  for (const a of agent.actions.filter((x) => x.enabled)) {
    const c = a.config || {};
    const when = c.when ? ` Use when: ${c.when}` : "";
    switch (a.type) {
      case "escalate":
        tools.push({
          name: "escalate_to_human",
          description: "Hand the conversation to a human teammate. Use when the visitor asks for a person, is upset, or needs something you can't do or don't know." + when,
          parameters: { type: "object", properties: { reason: { type: "string", description: "Why a human is needed." }, summary: { type: "string", description: "One-paragraph summary of the issue for the teammate." } }, required: ["reason", "summary"] },
          run: (args, ctx) => escalate(ctx.conv, { ...args, by: "ai", action: a, test: ctx.test, ui: ctx.ui }),
        });
        break;
      case "collect_lead": {
        const fields = (c.fields?.length ? c.fields : ["name", "email"]);
        tools.push({
          name: "collect_lead",
          description: `Capture the visitor's contact details as a sales lead. If they already gave the details in chat, pass them; otherwise call with no details to show a form.${when}`,
          parameters: { type: "object", properties: { name: { type: "string" }, email: { type: "string" }, phone: { type: "string" }, company: { type: "string" }, notes: { type: "string", description: "What they're interested in." } } },
          run: async (args, ctx) => {
            if (args.email || args.phone) {
              if (!ctx.test) saveLead(ctx.conv, args, "ai");
              return { saved: true, note: "Lead saved. Thank the visitor and tell them the team will follow up." };
            }
            ctx.ui({ type: "form", formType: "lead", title: c.title || "Leave your details", text: "We'll get back to you shortly.", submitLabel: "Send", fields: fields.map((f) => ({ name: f, label: f[0].toUpperCase() + f.slice(1), type: f === "email" ? "email" : f === "phone" ? "tel" : "text", required: f === "email" || f === "name" })) });
            return "A contact form is now shown. Briefly ask the visitor to fill it in.";
          },
        });
        break;
      }
      case "book_meeting":
        if (!c.url) break;
        tools.push({
          name: "book_meeting",
          description: "Offer times to book a call or demo. Shows open slots when available, otherwise the booking link." + when,
          parameters: { type: "object", properties: { topic: { type: "string" }, timezone: { type: "string", description: "Customer's IANA time zone if known, e.g. Asia/Kolkata" } } },
          run: async (args, ctx) => {
            if (c.calendlyToken) {
              try {
                const tz = validTz(args.timezone) || validTz(ctx.workspace?.schedule?.timezone) || "UTC";
                const slots = await calendlySlots(c);
                if (slots.length) {
                  const fmtTime = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
                  ctx.ui({ type: "buttons", title: c.label || "Pick a time", text: `Times shown in ${tz.replace(/_/g, " ")}${args.topic ? ` · ${args.topic}` : ""}`, buttons: [...slots.slice(0, 5).map((x) => ({ label: fmtTime.format(new Date(x.start_time)), url: x.scheduling_url })), { label: "More times", url: c.url }] });
                  return { shown: slots.slice(0, 5).map((x) => fmtTime.format(new Date(x.start_time))), timezone: tz, note: "Slots shown as buttons; tapping one opens the booking page for that time." };
                }
              } catch (e) { console.warn("[parley] Calendly:", e.message); }
            }
            ctx.ui({ type: "card", title: c.label || "Book a time", text: args.topic ? `Topic: ${args.topic}` : "Pick a slot that works for you.", buttons: [{ label: "Choose a time", url: c.url }] });
            return { shared: true, url: c.url };
          },
        });
        break;
      case "slack_notify":
        if (!c.webhookUrl) break;
        tools.push({
          name: "notify_team_on_slack",
          description: "Send a short alert to the team's Slack channel." + when,
          parameters: { type: "object", properties: { message: { type: "string" } }, required: ["message"] },
          run: async (args, ctx) => {
            if (ctx.test) return { simulated: true };
            const r = await safeFetch(c.webhookUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `*${agent.name}* · ${args.message}\n_Conversation ${ctx.conv.id}_` }) });
            return { sent: r.ok };
          },
        });
        break;
      case "custom_http": {
        const props = {}, required = [];
        for (const p of c.parameters || []) {
          if (!p.name) continue;
          props[p.name] = { type: ["number", "boolean"].includes(p.type) ? p.type : "string", description: p.description || "" };
          if (p.required) required.push(p.name);
        }
        tools.push({
          name: "act_" + slug(c.name),
          description: (c.description || c.name || "Custom action") + when,
          parameters: { type: "object", properties: props, required },
          confirm: !!c.requireConfirmation,
          label: c.name,
          run: (args, ctx) => runHttpAction(c, args, ctx),
        });
        break;
      }
      case "shopify":
        if (!c.shop || !c.token) break;
        tools.push({
          name: "shopify_find_order",
          description: "Look up a Shopify order's status, items and tracking by order number. Ask for the email used at checkout if you need to verify.",
          parameters: { type: "object", properties: { order_number: { type: "string" }, email: { type: "string" } }, required: ["order_number"] },
          run: (args, ctx) => shopifyOrder(c, args, ctx),
        });
        tools.push({
          name: "shopify_search_products",
          description: "Search the store's products and show them as a list the visitor can browse.",
          parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
          run: (args, ctx) => shopifyProducts(c, args, ctx),
        });
        break;
      case "stripe":
        if (!c.secretKey) break;
        tools.push({
          name: "stripe_get_subscription",
          description: "Get the verified visitor's current Stripe subscription (plan, status, renewal date). Only works for visitors verified by the website.",
          parameters: { type: "object", properties: {} },
          run: (args, ctx) => stripeSubscription(c, ctx),
        });
        if (c.allowCancel) tools.push({
          name: "stripe_cancel_subscription",
          description: "Cancel the verified visitor's subscription at the end of the billing period. Only after they explicitly ask to cancel.",
          parameters: { type: "object", properties: { reason: { type: "string" } } },
          confirm: true, label: "Cancel subscription",
          run: (args, ctx) => stripeCancel(c, args, ctx),
        });
        break;
      case "hubspot_contact":
        if (!c.token) break;
        tools.push({
          name: "hubspot_save_contact",
          description: "Create or update the visitor as a contact in HubSpot CRM once you have their email.",
          parameters: { type: "object", properties: { email: { type: "string" }, firstname: { type: "string" }, lastname: { type: "string" }, phone: { type: "string" }, company: { type: "string" } }, required: ["email"] },
          run: (args, ctx) => hubspotContact(c, args, ctx),
        });
        break;
    }
  }
  return tools;
}

// ---------- executor with confirmation + tracing ----------
export function makeExecutor({ tools, ctx, trace }) {
  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));
  return async ({ name, args }) => {
    const tool = byName[name];
    const t0 = Date.now();
    if (!tool) return { error: `Unknown tool ${name}` };
    if (tool.confirm && !ctx.confirmed) {
      const pid = S.newId("pnd");
      ctx.conv.pending[pid] = { tool: name, args, at: S.now() };
      ctx.ui({ type: "confirm", id: pid, title: tool.label || name, text: describeArgs(args) });
      trace.push({ tool: name, args, result: "awaiting confirmation", ms: 0 });
      return "NOT DONE YET. A Confirm/Cancel prompt is now shown to the customer. In one sentence, say what will happen if they press Confirm. Do not say it has been done, initiated or processed.";
    }
    let result;
    try { result = await tool.run(args || {}, ctx); }
    catch (e) { result = { error: e.message }; }
    trace.push({ tool: name, args, result: truncate(result, 600), ms: Date.now() - t0, test: !!ctx.test });
    if (!ctx.test && name !== "show_ui") emit(ctx.conv.workspaceId, "action.executed", { conversationId: ctx.conv.id, agentId: ctx.conv.agentId, tool: name, args });
    return result;
  };
}

const describeArgs = (args) => Object.entries(args || {}).filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}: ${v}`).join(" · ");
const truncate = (v, n) => { const s = typeof v === "string" ? v : JSON.stringify(v); return s.length > n ? s.slice(0, n) + "…" : s; };

function sanitizeUi(b) {
  const clean = (u) => (/^https?:\/\//.test(u || "") ? u : undefined);
  return {
    type: b.type, title: b.title?.slice(0, 120), text: b.text?.slice(0, 600), image: clean(b.image), url: clean(b.url),
    buttons: (b.buttons || []).slice(0, 6).map((x) => ({ label: String(x.label).slice(0, 40), url: clean(x.url) })),
    items: (b.items || []).slice(0, 10).map((x) => ({ title: String(x.title).slice(0, 80), subtitle: x.subtitle?.slice(0, 120), price: x.price?.slice(0, 20), image: clean(x.image), url: clean(x.url) })),
    fields: (b.fields || []).slice(0, 8).map((f) => ({ name: slug(f.name), label: String(f.label).slice(0, 60), type: f.type || "text", options: f.options?.slice(0, 20), required: !!f.required })),
    steps: (b.steps || []).slice(0, 8).map((s) => ({ label: String(s.label).slice(0, 80), done: !!s.done })),
    submitLabel: b.submitLabel?.slice(0, 30),
  };
}

// ---------- Calendly ----------
const validTz = (tz) => { try { if (tz) { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return tz; } } catch {} return null; };
const calendlyCache = new Map(); // token+url -> event type uri
async function calendly(c, path) {
  const base = process.env.CALENDLY_API_BASE || "https://api.calendly.com";
  const r = await safeFetch(path.startsWith("http") ? path : `${base}${path}`, { headers: { authorization: `Bearer ${c.calendlyToken}`, accept: "application/json" } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
async function calendlySlots(c) {
  const key = c.calendlyToken.slice(-8) + c.url;
  let uri = calendlyCache.get(key);
  if (!uri) {
    const me = await calendly(c, "/users/me");
    const types = await calendly(c, `/event_types?user=${encodeURIComponent(me.resource.uri)}&active=true&count=100`);
    const norm = (x) => String(x || "").replace(/\/+$/, "").toLowerCase();
    const match = types.collection.find((t) => norm(t.scheduling_url) === norm(c.url)) || types.collection[0];
    if (!match) return [];
    uri = match.uri;
    calendlyCache.set(key, uri);
  }
  const start = new Date(Date.now() + 10 * 60000).toISOString();
  const end = new Date(Date.now() + 7 * 864e5 - 60000).toISOString();
  const d = await calendly(c, `/event_type_available_times?event_type=${encodeURIComponent(uri)}&start_time=${start}&end_time=${end}`);
  return (d.collection || []).filter((x) => x.status === "available" && x.scheduling_url);
}

// ---------- custom HTTP ----------
function render(tpl, vars, encode) {
  return String(tpl || "").replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const v = path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), vars);
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return encode ? encode(s) : s;
  });
}

async function runHttpAction(c, args, ctx) {
  const method = (c.method || "GET").toUpperCase();
  const vars = { ...args, args, contact: ctx.conv.contact || {}, conversation: { id: ctx.conv.id, channel: ctx.conv.channel } };
  const url = render(c.url, vars, encodeURIComponent);
  if (ctx.test && method !== "GET") return { simulated: true, note: `Test mode: would ${method} ${url}` };
  const headers = { accept: "application/json", "user-agent": "Parley-Actions/1.0" };
  for (const [k, v] of Object.entries(c.headers || {})) headers[k] = render(v, vars);
  let body;
  if (method !== "GET" && method !== "DELETE") {
    body = c.body ? render(c.body, vars, (s) => JSON.stringify(s).slice(1, -1)) : JSON.stringify(args);
    headers["content-type"] ||= "application/json";
  }
  const r = await safeFetch(url, { method, headers, body });
  const textBody = await r.text();
  let data;
  try { data = JSON.parse(textBody); } catch { data = textBody.slice(0, 3000); }
  if (c.responsePath && typeof data === "object") data = c.responsePath.split(".").reduce((o, k) => (o == null ? undefined : o[k]), data);
  return { status: r.status, ok: r.ok, data: truncate(data, 3500) };
}

// ---------- Shopify ----------
async function shopify(c, path) {
  const shop = c.shop.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const r = await safeFetch(`https://${shop}/admin/api/2025-10/${path}`, { headers: { "X-Shopify-Access-Token": c.token, accept: "application/json" } });
  if (!r.ok) throw new Error(`Shopify returned HTTP ${r.status}`);
  return r.json();
}
async function shopifyOrder(c, { order_number, email }, ctx) {
  const name = String(order_number).replace(/^#?/, "#");
  const { orders = [] } = await shopify(c, `orders.json?status=any&name=${encodeURIComponent(name)}&limit=1`);
  const o = orders[0];
  if (!o) return { found: false };
  const verifiedEmail = ctx.conv.contact?.verified ? ctx.conv.contact.email : email;
  if (!verifiedEmail || verifiedEmail.toLowerCase() !== String(o.email || "").toLowerCase()) return { found: true, verified: false, note: "Ask for the email used at checkout to verify before sharing details." };
  const f = o.fulfillments?.[0];
  const steps = [{ label: "Order placed", done: true }, { label: "Paid", done: o.financial_status === "paid" }, { label: "Shipped", done: !!f }, { label: "Delivered", done: f?.shipment_status === "delivered" }];
  ctx.ui({ type: "status", title: `Order ${o.name}`, text: f?.tracking_url ? "Tracking available" : `Status: ${o.fulfillment_status || "unfulfilled"}`, url: f?.tracking_url, steps });
  return { found: true, verified: true, name: o.name, total: `${o.total_price} ${o.currency}`, financial_status: o.financial_status, fulfillment_status: o.fulfillment_status, tracking_url: f?.tracking_url, items: o.line_items.map((l) => `${l.quantity}× ${l.title}`) };
}
async function shopifyProducts(c, { query }, ctx) {
  const { products = [] } = await shopify(c, `products.json?limit=8&title=${encodeURIComponent(query)}`);
  const shop = c.shop.replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const items = products.map((p) => ({ title: p.title, subtitle: p.product_type, price: p.variants?.[0]?.price, image: p.image?.src, url: `https://${shop}/products/${p.handle}` }));
  if (items.length) ctx.ui({ type: "list", title: `Results for “${query}”`, items });
  return { count: items.length, products: items.map((i) => `${i.title} (${i.price})`) };
}

// ---------- Stripe ----------
async function stripe(c, path, opts = {}) {
  const r = await safeFetch(`https://api.stripe.com/v1/${path}`, { ...opts, headers: { authorization: `Bearer ${c.secretKey}`, "content-type": "application/x-www-form-urlencoded" } });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error?.message || `Stripe HTTP ${r.status}`);
  return data;
}
async function stripeCustomerSub(c, ctx) {
  const contact = ctx.conv.contact || {};
  if (!contact.verified || !contact.email) return { error: "Visitor is not verified. Ask them to sign in on the website first." };
  const { data: customers } = await stripe(c, `customers?email=${encodeURIComponent(contact.email)}&limit=1`);
  if (!customers.length) return { error: "No Stripe customer with that email." };
  const { data: subs } = await stripe(c, `subscriptions?customer=${customers[0].id}&status=all&limit=1`);
  return { customer: customers[0], sub: subs[0] };
}
async function stripeSubscription(c, ctx) {
  const r = await stripeCustomerSub(c, ctx);
  if (r.error) return r;
  if (!r.sub) return { subscription: null };
  const s = r.sub;
  const item = s.items?.data?.[0];
  return { status: s.status, plan: item?.price?.nickname || item?.price?.id, amount: item?.price?.unit_amount / 100, currency: item?.price?.currency, renews: new Date(s.current_period_end * 1000).toDateString(), cancel_at_period_end: s.cancel_at_period_end };
}
async function stripeCancel(c, { reason }, ctx) {
  if (ctx.test) return { simulated: true };
  const r = await stripeCustomerSub(c, ctx);
  if (r.error) return r;
  if (!r.sub) return { error: "No subscription to cancel." };
  const s = await stripe(c, `subscriptions/${r.sub.id}`, { method: "POST", body: new URLSearchParams({ cancel_at_period_end: "true", "cancellation_details[comment]": reason || "Cancelled via support agent" }) });
  return { cancelled: true, ends: new Date(s.current_period_end * 1000).toDateString() };
}

// ---------- HubSpot ----------
async function hubspotContact(c, args, ctx) {
  if (ctx.test) return { simulated: true };
  const props = Object.fromEntries(Object.entries(args).filter(([, v]) => v));
  const r = await safeFetch("https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert", {
    method: "POST", headers: { authorization: `Bearer ${c.token}`, "content-type": "application/json" },
    body: JSON.stringify({ inputs: [{ idProperty: "email", id: args.email, properties: props }] }),
  });
  return { saved: r.ok, status: r.status };
}

// Run an action the visitor just confirmed.
export async function runConfirmed({ agent, conv, pendingId, ctx }) {
  const p = conv.pending[pendingId];
  if (!p) return null;
  delete conv.pending[pendingId];
  const tool = buildTools(agent, conv.channel).find((t) => t.name === p.tool);
  if (!tool) return { tool: p.tool, result: { error: "Action no longer available" } };
  let result;
  try { result = await tool.run(p.args, { ...ctx, confirmed: true }); } catch (e) { result = { error: e.message }; }
  return { tool: p.tool, label: tool.label || p.tool, args: p.args, result };
}
