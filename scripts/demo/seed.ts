// Fills an empty local database with a sample shop, for trying Beyond out and for the site's screenshots.
//   npm run db:seed        (stop the dev server first; the embedded database allows one process)
// Everything here is invented: the shop, the people and their messages. Sign in as maya@example.com;
// the password is SEED_PASSWORD, or the local-only default below.
import { createUser } from "../../src/server/auth";
import { getDb } from "../../src/server/db";
import { DEFAULT_APPEARANCE, newAgent, newConversation, newWorkspace, snapshotAgent } from "../../src/server/models";
import { T, countUsers, db, insertAgent, insertLead, type Conversation, type Message } from "../../src/server/repo";
import { newId } from "../../src/server/util";
import { fromLocal, toLocal } from "../../src/server/time";
import type { MessageSource, ToolTrace, UiBlock } from "../../src/server/types";

export const SEED_LOGIN = { email: "maya@example.com", password: process.env.SEED_PASSWORD || "sample-kitchen" };
const TZ = "America/New_York";
const NOW = Date.now();
const MIN = 60_000, HOUR = 3600_000, DAY = 864e5;
const iso = (t: number) => new Date(t).toISOString();

// A fixed sequence, so every run makes the same shop.
let s = 20260;
const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = <X,>(a: readonly X[]) => a[Math.floor(rnd() * a.length)];
const weighted = <X,>(a: [X, number][]) => { let r = rnd() * a.reduce((n, [, w]) => n + w, 0); for (const [x, w] of a) if ((r -= w) < 0) return x; return a[0][0]; };
/** A clock time some days from today, in the shop's time zone. */
const at = (days: number, h: number, m = 0) => { const d = toLocal(new Date(NOW + days * DAY), TZ); return fromLocal(d.y, d.m, d.d, h, m, TZ).getTime(); };

const QA: [string, string, string][] = [
  ["shipping", "How long does delivery take?", "Orders placed before 2 pm ship the same day. Standard delivery takes 2 to 4 working days and is free over $60. Express arrives the next working day for $12."],
  ["shipping", "Do you ship to Canada?", "Yes. We ship to Canada in 4 to 7 working days for a flat $15. Duties are included, so there is nothing to pay at the door."],
  ["returns", "What is your return policy?", "You have 60 days to return anything unused, in any packaging. We email a prepaid label and refund the original payment within 3 working days of it arriving."],
  ["returns", "Can I exchange for a different colour?", "Yes, colour exchanges are free. Tell us your order number and the colour you'd like, and the new one ships as soon as the old one is scanned."],
  ["product question", "Can the Dutch oven go in the oven?", "Yes. The enamel pot and lid are oven safe to 260°C / 500°F, knob included. Let it cool for ten minutes before washing."],
  ["product question", "Does it work on induction?", "Every enamelled cast iron piece works on induction, gas, electric and ceramic. Lift it rather than sliding it on glass tops."],
  ["product question", "What size Dutch oven do I need?", "The 4 quart suits 2 to 4 people, and the 6 quart suits 4 to 6 or a whole chicken. If you bake bread, choose the 6 quart."],
  ["product care", "How do I clean burnt enamel?", "Simmer water with two spoons of baking soda for ten minutes, then wipe with a soft sponge. Skip steel wool: it dulls the glaze."],
  ["warranty", "Is there a warranty?", "Enamelled cast iron is covered for life against cracks and chips from normal use. Knives and boards are covered for five years."],
  ["order status", "How do I track my order?", "The tracking link is in your shipping email. You can also give me your order number and I'll look it up for you."],
  ["billing", "Can I pay in instalments?", "Yes. Choose four interest-free payments at checkout on orders from $50 to $1,500."],
  ["gifts", "Do you do gift wrapping?", "Yes, for $6 per item, with a handwritten note. Add it in the cart. Prices are never on the packing slip."],
];
const TEXTS: [string, string][] = [
  ["Damaged on arrival", "If a piece arrives chipped or cracked, we replace it free of charge. Ask for one photo of the damage. There is no need to send the damaged piece back. Replacements ship the same day if requested before 2 pm. If the item is out of stock, offer a full refund or a different colour."],
  ["Returns and refunds policy", "Anything unused can come back within 60 days. We email a prepaid label. Refunds go to the original payment method within 3 working days of the parcel arriving. Gift returns are refunded as store credit. Final-sale items are marked on the product page and can only be exchanged."],
  ["Enamel colours, winter range", "The winter range comes in Fern, Oat, Ink, Rosehip and Lake Blue. Rosehip is limited and will not be restocked after January. All colours use the same lead-free, cadmium-free glaze."],
  ["Wedding registry", "Couples can create a registry online and share the link. Guests see what is still needed. Registries get 15% off anything left over for six months after the date."],
];
const PEOPLE = ["Hannah Brooks", "Luis Ortega", "Aisha Rahman", "Ben Whitlock", "Chloe Martin", "Dev Patel", "Emma Sorensen", "Felix Baumann", "Grace Okafor", "Hiro Tanaka", "Isla Morgan", "Jonas Weber", "Kira Novak", "Leo Fontaine", "Mina Park", "Noah Steele", "Olivia Grant", "Pablo Reyes", "Quinn Harper", "Rosa Delgado", "Sam Whitaker", "Tara Singh", "Uma Desai", "Victor Lange", "Willa Hayes", "Yusuf Demir", "Zoe Bennett", "Carla Mendes", "Theo Lind", "Nadia Haddad"];
const contact = (name: string, channel: string) => {
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
  return channel === "whatsapp" || channel === "sms" ? { name, phone: `+1 555 01${String(10 + PEOPLE.indexOf(name)).padStart(2, "0")}` } : channel === "instagram" ? { name, username: name.toLowerCase().replace(/\s+/g, ".") } : { name, email };
};

type Turn = { role: Message["role"]; text: string; by?: number; ui?: UiBlock[]; src?: string[]; tools?: ToolTrace[]; gap?: number; rating?: string };
type Story = {
  who: string; channel: string; title: string; start: number; status?: string; assign?: number; priority?: string; tags?: string[]; topic: string; mood?: string;
  handoff?: { reason: string; summary: string; turn: number }; csat?: [number, string]; note?: [number, string]; unread?: number; turns: Turn[];
  promise?: { turn: number; what: string; quote: string; due: number; status?: string; doneAt?: number; resolution?: string; owner?: number };
};
const tool = (name: string, args: unknown, result: unknown, ms: number): ToolTrace => ({ tool: name, args, result: JSON.stringify(result), ms });

export async function seed() {
  await getDb();
  if (await countUsers()) throw new Error("This database already has accounts. The sample shop only goes into an empty one.");

  // ---------- people and workspace ----------
  const names = [["Maya Lindqvist", "maya", "owner"], ["Tomás Rivera", "tomas", "admin"], ["Priya Nair", "priya", "member"], ["Owen Clarke", "owen", "member"]] as const;
  const team: Awaited<ReturnType<typeof createUser>>[] = [];
  for (const [name, handle] of names) team.push(await createUser({ email: `${handle}@example.com`, name, password: SEED_LOGIN.password }));
  const ws = newWorkspace("Fernhill Kitchen");
  const [orders, care] = [newId("team"), newId("team")];
  Object.assign(ws, {
    plan: "pro", creditsUsed: 3218, creditsPeriodStart: iso(at(-16, 0)), createdAt: iso(at(-94, 9)),
    schedule: { enabled: true, timezone: TZ, days: Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, d === "sun" ? [["10:00", "16:00"]] : [["08:00", "20:00"]]])) },
    teams: [{ id: orders, name: "Orders", memberIds: [team[1].id, team[2].id] }, { id: care, name: "Customer care", memberIds: [team[2].id, team[3].id] }],
    rules: [
      { id: newId("rul"), name: "Damaged items go to Orders", enabled: true, event: "escalated", match: { keyword: "chipped" }, then: { teamId: orders, addTag: "damaged", priority: "high" } },
      { id: newId("rul"), name: "Instagram to Customer care", enabled: true, event: "escalated", match: { channel: "instagram" }, then: { teamId: care } },
    ],
    macros: [...ws.macros, { id: newId("mac"), title: "Replacement on its way", body: "I'm so sorry about that. I'll send a replacement today, and you can keep or recycle the damaged one." }],
    tags: ["damaged", "wedding", "wholesale", "refund", "vip"],
  });
  await db().insert(T.workspaces).values(ws);
  await db().insert(T.members).values(team.map((u, i) => ({ id: newId("mem"), workspaceId: ws.id, userId: u.id, role: names[i][2], lastSeenAt: iso(NOW - i * 4 * MIN), createdAt: iso(at(-94 + i * 6, 9)) })));

  // ---------- agents ----------
  const agent = newAgent(ws.id, { name: "Fern", instructions: "You are Fern, the support agent for Fernhill Kitchen, a shop that makes enamelled cookware.\n\nBe warm, brief and practical, like a good shop assistant. Use the customer's name once you know it. Never guess about safety, allergies or warranty. If a customer is upset, apologise once, then fix it." });
  Object.assign(agent, {
    createdAt: iso(at(-93, 10)), knowledgeVersion: 1,
    appearance: { ...DEFAULT_APPEARANCE, displayName: "Fern", accent: "#5B2BFF", welcome: "Hi, I'm Fern. Ask me about orders, returns or which pan to buy.", starters: ["How long does delivery take?", "What size Dutch oven do I need?", "What is your return policy?"], bubbleLabel: "" },
    procedures: [
      { id: newId("prc"), name: "Replace a damaged item", enabled: true, trigger: "A customer says something arrived chipped, cracked or broken.", steps: "1. Apologise once and ask for the order number.\n2. Look up the order. If it isn't theirs, stop and hand off.\n3. Ask for one photo of the damage.\n4. Offer a free replacement or a full refund.\n5. Repeat the choice back and wait for a clear yes.\n6. Create the replacement and share the delivery date.\n\nNever ask the customer to send the damaged piece back." },
      { id: newId("prc"), name: "Return and refund", enabled: true, trigger: "A customer wants to return something or get their money back.", steps: "1. Look up the order and check it is within 60 days.\n2. Ask if the item is unused.\n3. Offer an exchange first, then a refund.\n4. Summarise the refund amount and wait for a yes.\n5. Email the prepaid label.\n\nNever refund more than the order total." },
      { id: newId("prc"), name: "Kitchen planning call", enabled: true, trigger: "A customer is furnishing a kitchen, building a registry or ordering for a restaurant.", steps: "1. Ask what they cook and for how many people.\n2. Offer a free 30-minute video call.\n3. Show open times and book the one they choose." },
    ],
    actions: [
      { id: newId("act"), type: "escalate", enabled: true, config: { target: "inbox" } },
      { id: newId("act"), type: "collect_lead", enabled: true, config: { fields: ["name", "email", "company"], when: "Someone asks about wholesale, registries or orders over $1,000." } },
      { id: newId("act"), type: "custom_http", enabled: true, config: { name: "lookup_order", description: "Look up an order by its number. Use it before answering anything about a specific order.", method: "GET", url: "https://api.example.com/orders/{{order_number}}", parameters: [{ name: "order_number", type: "string", description: "For example 1042", required: true }] } },
      { id: newId("act"), type: "custom_http", enabled: true, config: { name: "create_replacement", description: "Send a free replacement for a damaged item.", method: "POST", url: "https://api.example.com/orders/{{order_number}}/replacements", confirm: true, parameters: [{ name: "order_number", type: "string", description: "The order", required: true }, { name: "item", type: "string", description: "What to replace", required: true }] } },
    ],
    tests: [
      { id: newId("tst"), kind: "qa", name: "Return window", question: "How long do I have to return a pan?", persona: "", goal: "", expected: "60 days, unused, prepaid label", maxTurns: 1 },
      { id: newId("tst"), kind: "qa", name: "Induction", question: "will the dutch oven work on my induction hob", persona: "", goal: "", expected: "Yes, works on induction; lift rather than slide", maxTurns: 1 },
      { id: newId("tst"), kind: "simulation", name: "Upset customer, chipped pot", question: "", persona: "Polite but frustrated. The pot was a birthday present.", goal: "Get a replacement before Saturday", expected: "Looks up the order, asks for a photo, offers a free replacement and confirms before creating it", maxTurns: 6 },
    ],
  });
  await insertAgent(agent);
  const trade = newAgent(ws.id, { name: "Trade desk", instructions: "You help restaurants and shops with wholesale orders." });
  Object.assign(trade, { createdAt: iso(at(-40, 10)), appearance: { ...trade.appearance, accent: "#14A06A", displayName: "Fernhill Trade" } });
  await insertAgent(trade);
  const base = { workspaceId: ws.id, enabled: true, notion: false };
  await db().insert(T.sources).values([
    ...QA.map(([, question, answer], i) => ({ ...base, id: newId("src"), agentId: agent.id, type: "qa", title: question, question, answer, chars: answer.length, createdAt: iso(at(-92, 9) + i * MIN) })),
    ...TEXTS.map(([title, content], i) => ({ ...base, id: newId("src"), agentId: agent.id, type: "text", title, content, chars: content.length, createdAt: iso(at(-90, 9) + i * MIN) })),
    { ...base, id: newId("src"), agentId: trade.id, type: "text", title: "Trade terms", content: "Trade accounts get 30% off list. The first order is $500 or more. Payment is due in 30 days.", chars: 92, createdAt: iso(at(-39, 9)) },
  ]);
  await snapshotAgent(agent, "Created", team[0].id);
  await snapshotAgent(agent, "Added the damaged-item procedure", team[1].id);

  // ---------- conversations ----------
  const convs: Conversation[] = [], msgs: (typeof T.messages.$inferInsert)[] = [], proms: (typeof T.promises.$inferInsert)[] = [];
  const src = (title: string): MessageSource => ({ title, url: null, type: TEXTS.some(([t]) => t === title) ? "text" : "qa" });

  const add = (st: Story) => {
    const c = newConversation(agent, st.channel, { createdAt: iso(st.start), title: st.title, status: st.status || "bot", contact: contact(st.who, st.channel), priority: st.priority || "normal", tags: st.tags || [], assigneeId: st.assign != null ? team[st.assign].id : null, unread: st.unread || 0, insights: { topic: st.topic, sentiment: st.mood || "neutral", at: iso(st.start + HOUR) } });
    if (st.channel !== "web") c.externalId = `seed-${c.id}`;
    let t = st.start;
    st.turns.forEach((m, i) => {
      if (i) t += m.gap ?? (m.role === "assistant" ? 3000 + rnd() * 3000 : 25_000 + rnd() * 50_000);
      if (st.handoff?.turn === i) c.handoff = { reason: st.handoff.reason, summary: st.handoff.summary, by: "ai", at: iso(t) };
      const id = newId("msg");
      if (m.role === "human" && !c.firstResponseAt) c.firstResponseAt = iso(t);
      msgs.push({
        id, conversationId: c.id, workspaceId: ws.id, role: m.role, content: m.text, at: iso(t), ui: m.ui, rating: m.rating,
        sources: m.role === "assistant" ? (m.src || []).map(src) : undefined,
        trace: m.role === "assistant" ? { provider: "sample", ms: Math.round(1400 + rnd() * 1800), tools: m.tools, hits: (m.src || []).map((title, k) => ({ title, score: +(9.4 - k * 2.2 - rnd()).toFixed(2) })) } : undefined,
        author: m.role === "human" ? { name: names[m.by ?? 1][0] } : undefined, by: m.role === "human" ? team[m.by ?? 1].id : undefined,
      });
      if (st.promise?.turn === i) {
        const p = st.promise;
        proms.push({ id: newId("prm"), workspaceId: ws.id, agentId: agent.id, conversationId: c.id, messageId: id, what: p.what, quote: p.quote, madeBy: m.role === "human" ? "human" : "ai", authorName: m.role === "human" ? names[m.by ?? 1][0] : null, ownerId: team[p.owner ?? st.assign ?? 2].id, dueAt: iso(p.due), status: p.status || "open", resolvedAt: p.doneAt ? iso(p.doneAt) : null, resolution: p.resolution || null, createdAt: iso(t) });
      }
    });
    const last = st.turns[st.turns.length - 1];
    Object.assign(c, { updatedAt: iso(t), preview: last.text.slice(0, 140), messageCount: st.turns.length, hasUserMessage: true });
    if (["resolved", "closed"].includes(c.status)) c.resolvedAt = iso(t + 2 * MIN);
    if (st.csat) c.csat = { score: st.csat[0], comment: st.csat[1], at: iso(t + 5 * MIN) };
    if (st.note) c.notes = [{ id: newId("nte"), content: st.note[1], by: team[st.note[0]].id, author: names[st.note[0]][0], at: iso(t) }];
    convs.push(c);
  };

  // Written by hand: the ones people read.
  const order = (n: string, items: string, status: string) => tool("lookup_order", { order_number: n }, { status: 200, data: { order: n, items, status } }, 312);
  add({ who: "Hannah Brooks", channel: "web", title: "Chipped Dutch oven, needed by Saturday", start: NOW - 26 * MIN, status: "open", assign: 0, priority: "high", tags: ["damaged"], topic: "damaged item", mood: "negative", unread: 1,
    handoff: { reason: "Needs a delivery date we can't promise automatically", summary: "Order 1042, Fern Dutch oven, arrived chipped. Photo received. Hannah needs the replacement by Saturday for a birthday dinner.", turn: 6 },
    turns: [
      { role: "user", text: "Hi, my Dutch oven arrived today and the rim is chipped 😞" },
      { role: "assistant", text: "I'm sorry, that's not how it should arrive. What's your order number? I'll take a look.", src: ["Damaged on arrival"] },
      { role: "user", text: "It's 1042" },
      { role: "assistant", text: "Thanks, Hannah. I can see order **1042**: one 6 quart Dutch oven in Fern, delivered this morning. Could you send one photo of the chip? You won't need to send the pot back.", src: ["Damaged on arrival"], tools: [order("1042", "6 qt Dutch oven, Fern", "delivered")] },
      { role: "user", text: "Just emailed the photo. It's for my mum's birthday dinner, can a new one get here by Saturday?" },
      { role: "assistant", text: "Got it. A free replacement is no problem. For a guaranteed Saturday delivery I'd like a teammate to confirm, so I'm bringing one in now with everything you've told me.", src: ["Damaged on arrival"] },
      { role: "system", text: "Handed off to the team: Needs a delivery date we can't promise automatically", gap: 1000 },
      { role: "user", text: "Thank you! Really hoping it makes it", gap: 90_000 },
    ] });
  add({ who: "Luis Ortega", channel: "whatsapp", title: "Refund for returned skillet", start: at(-1, 15, 12), status: "pending", assign: 1, tags: ["refund"], topic: "returns", handoff: { reason: "Refund over the agent's limit", summary: "Return for order 1017 was scanned at the warehouse. Refund of $148 is due.", turn: 4 },
    promise: { turn: 5, what: "Refund $148 to your card", quote: "The skillet is back with us, so I'll refund $148 to your card by tomorrow at 5 pm.", due: Math.max(at(0, 17), NOW + 3 * HOUR) },
    turns: [
      { role: "user", text: "hey, I sent the skillet back last week, has my refund gone through?" },
      { role: "assistant", text: "Let me check. What's your order number?" },
      { role: "user", text: "1017" },
      { role: "assistant", text: "Your return for order **1017** was scanned at our warehouse this morning. The refund is $148, which needs a teammate's OK, so I'm passing this to them now.", src: ["Returns and refunds policy"], tools: [order("1017", "12 inch skillet, Ink", "returned")] },
      { role: "system", text: "Handed off to the team: Refund over the agent's limit", gap: 1000 },
      { role: "human", by: 1, text: "Hi Luis, Tomás here. The skillet is back with us, so I'll refund $148 to your card by tomorrow at 5 pm.", gap: 6 * MIN },
      { role: "user", text: "perfect, thanks Tomás 🙌" },
    ] });
  add({ who: "Aisha Rahman", channel: "instagram", title: "Rosehip restock", start: NOW - 3.2 * HOUR, status: "open", topic: "product question", mood: "positive", assign: 3,
    handoff: { reason: "Asked for a stock check", summary: "Wants the Rosehip 4 quart, out of stock online. Asked if any shop has one.", turn: 2 },
    promise: { turn: 3, what: "Check the Hudson store and message you", quote: "I'll check the Hudson store and message you this afternoon.", due: NOW + 1.6 * HOUR },
    turns: [
      { role: "user", text: "is the rosehip 4qt coming back?? it's so pretty" },
      { role: "assistant", text: "It is a lovely one. Rosehip is a limited winter colour and won't be restocked after January. The website is sold out, but a shop may still have one. I'll ask a teammate to check.", src: ["Enamel colours, winter range"] },
      { role: "system", text: "Handed off to the team: Asked for a stock check", gap: 1000 },
      { role: "human", by: 3, text: "Hi Aisha! I'll check the Hudson store and message you this afternoon.", gap: 4 * MIN },
    ] });
  add({ who: "Olivia Grant", channel: "web", title: "Kitchen planning call", start: NOW - 5 * HOUR, topic: "sales", mood: "positive", tags: ["wedding"], csat: [5, "Booked a call in under a minute, lovely"],
    turns: [
      { role: "user", text: "We're getting married in May and want to set up a registry, but I have no idea what we need" },
      { role: "assistant", text: "Congratulations! We offer a free 30-minute video call to plan it with you. Here are the next open times.", src: ["Wedding registry"], tools: [tool("calendar_find_times", {}, { times: 6 }, 640)], ui: [{ type: "buttons", title: "Pick a time for your 30-minute video call", text: "Times shown in America/New York", buttons: [at(1, 10), at(1, 14), at(2, 11), at(2, 15, 30)].map((t) => ({ label: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(t) })) }] },
      { role: "user", text: new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(at(1, 14)) },
      { role: "assistant", text: "You're booked with Priya. The invitation and video link are in your inbox.", tools: [tool("calendar_book", { email: "olivia.grant@example.com" }, { booked: true }, 910)], ui: [{ type: "card", title: "Booked: tomorrow, 2:00 PM", text: "30 minutes · invitation sent to olivia.grant@example.com" }] },
    ] });
  add({ who: "Jonas Weber", channel: "email", title: "Handle came loose on a saucepan", start: at(-2, 11, 5), status: "pending", assign: 2, topic: "warranty", mood: "negative", handoff: { reason: "Warranty claim", summary: "Saucepan handle loose after 8 months. Covered for life.", turn: 2 },
    promise: { turn: 3, what: "Send you a new handle and a screwdriver", quote: "I'll send you a new handle and a screwdriver by Friday.", due: Math.max(at(1, 18), NOW + 20 * HOUR) },
    turns: [
      { role: "user", text: "Hello, the handle on my saucepan has come loose after eight months. Is that covered?" },
      { role: "assistant", text: "Hello Jonas, yes. Our enamelled cast iron is covered for life with normal use, and a loose handle counts. I've passed this to our care team so they can sort out the part.", src: ["Is there a warranty?"] },
      { role: "system", text: "Handed off to the team: Warranty claim", gap: 1000 },
      { role: "human", by: 2, text: "Hi Jonas, sorry about that. I'll send you a new handle and a screwdriver by Friday. It takes about two minutes to fit.", gap: 38 * MIN },
    ] });
  add({ who: "Grace Okafor", channel: "web", title: "Restaurant order, 24 skillets", start: at(-1, 10, 40), status: "open", assign: 0, priority: "high", tags: ["wholesale", "vip"], topic: "sales", mood: "positive", handoff: { reason: "Order over $1,000", summary: "24 skillets for a restaurant opening on the 14th. Wants trade pricing.", turn: 2 },
    promise: { turn: 3, what: "Send your trade quote", quote: "I'll send your trade quote by noon today.", due: NOW - 2.4 * HOUR, status: "broken" },
    turns: [
      { role: "user", text: "Opening a restaurant next month. Can I get trade pricing on 24 of the 10 inch skillets?" },
      { role: "assistant", text: "That's exciting. Yes, trade accounts get 30% off, and I've passed your order to Maya, who looks after restaurants.", ui: undefined },
      { role: "system", text: "Handed off to the team: Order over $1,000", gap: 1000 },
      { role: "human", by: 0, text: "Hi Grace, congratulations on the restaurant! I'll send your trade quote by noon today.", gap: 12 * MIN },
      { role: "user", text: "Wonderful, thank you Maya" },
    ], note: [0, "Menu is mostly fish. Suggest the shallow skillet too."] });
  add({ who: "Ben Whitlock", channel: "voice", title: "Call: where is order 1038", start: NOW - 7 * HOUR, topic: "order status", status: "resolved", csat: [5, ""],
    turns: [
      { role: "user", text: "Hi, I'm calling about order one zero three eight. Where is it?" },
      { role: "assistant", text: "Order 1038 is out for delivery and should arrive before six this evening. Would you like a text when it's been left?", tools: [order("1038", "Bread knife", "out for delivery")] },
      { role: "user", text: "Yes please. That's all, thanks." },
    ] });

  // Follow-through over the last month.
  const kept: [string, string, string, string, number, number, number][] = [
    ["Emma Sorensen", "email", "Resend the return label", "I'll resend the return label this afternoon.", -1, 3, 1.2], ["Dev Patel", "whatsapp", "Ship a replacement lid", "We'll ship a replacement lid by tomorrow.", -2, 20, 6], ["Isla Morgan", "web", "Call you back about the registry", "I'll call you back about the registry tomorrow at 11 am.", -3, 22, 21],
    ["Felix Baumann", "email", "Refund the shipping charge", "We'll refund the shipping charge by Wednesday.", -4, 40, 9], ["Mina Park", "instagram", "Send photos of the Oat colour", "I'll send photos of the Oat colour today.", -5, 5, 2], ["Noah Steele", "web", "Email a copy of your invoice", "I'll email a copy of your invoice within the hour.", -6, 1, 0.4],
    ["Rosa Delgado", "whatsapp", "Check with the courier and update you", "I'll check with the courier and update you by 4 pm.", -8, 4, 3.1], ["Leo Fontaine", "email", "Replace the cracked board", "We'll replace the cracked board by Monday.", -10, 60, 30], ["Tara Singh", "web", "Confirm the engraving", "I'll confirm the engraving tomorrow morning.", -12, 18, 26], ["Quinn Harper", "web", "Issue your store credit", "I'll issue your store credit today.", -14, 6, 1.5],
    ["Victor Lange", "email", "Send the spare knob", "We'll send the spare knob this week.", -17, 90, 44], ["Zoe Bennett", "instagram", "Hold one in Lake Blue for you", "I'll arrange to hold one in Lake Blue by tonight.", -20, 7, 2.2], ["Carla Mendes", "web", "Update your delivery address", "I'll update your delivery address right away.", -23, 4, 0.2], ["Theo Lind", "whatsapp", "Look into the double charge", "I'll look into the double charge and reply by Thursday.", -26, 44, 12],
  ];
  kept.forEach(([who, channel, what, quote, d, dueH, doneH], i) => {
    const start = at(d, 9 + (i % 6), (i * 13) % 60), by = 1 + (i % 3);
    add({ who, channel, title: what, start, status: "resolved", assign: by, topic: pick(["returns", "shipping", "order status", "billing"]), csat: i % 2 ? [i % 5 === 3 ? 4 : 5, i % 4 === 1 ? "Did exactly what they said" : ""] : undefined,
      handoff: { reason: "Needs a person", summary: `${who.split(" ")[0]} needs help from the team.`, turn: 2 }, promise: { turn: 3, what, quote, due: start + dueH * HOUR, status: "kept", doneAt: start + doneH * HOUR, resolution: `${names[by][0]} followed through` },
      turns: [
        { role: "user", text: pick(["Could someone help me with this please?", "I think I need a person for this one", "Hi, quick question about my order"]) }, { role: "assistant", text: "Of course. I'll bring in a teammate who can sort this out." },
        { role: "system", text: "Handed off to the team: Needs a person", gap: 1000 }, { role: "human", by, text: `Hi ${who.split(" ")[0]}! ${quote}`, gap: (3 + rnd() * 14) * MIN }, { role: "user", text: "Thanks, that helps" }, { role: "human", by, text: "All done. Anything else I can help with?", gap: doneH * HOUR },
      ] });
  });

  // Everyday questions, busier on weekdays and growing through the month.
  const HI = ["", "", "Hi! ", "Hello, ", "hey "];
  for (let d = 29; d >= 0; d--) {
    const day = toLocal(new Date(NOW - d * DAY), TZ);
    const n = Math.round((9 + (29 - d) * 0.35) * (day.dow === 0 || day.dow === 6 ? 0.6 : 1) * (0.85 + rnd() * 0.35));
    for (let i = 0; i < n; i++) {
      const start = at(-d, 7 + Math.floor(rnd() * 15), Math.floor(rnd() * 60));
      if (start > NOW - 20 * MIN) continue;
      const [topic, q, a] = pick(QA), who = pick(PEOPLE);
      const channel = weighted<string>([["web", 46], ["whatsapp", 22], ["instagram", 12], ["email", 10], ["messenger", 4], ["voice", 4], ["slack", 2]]);
      const human = rnd() < 0.13, by = 1 + Math.floor(rnd() * 3);
      const turns: Turn[] = [{ role: "user", text: pick(HI) + q }, { role: "assistant", text: a, src: [q], rating: rnd() < 0.18 ? (rnd() < 0.93 ? "up" : "down") : undefined }];
      if (rnd() < 0.45) turns.push({ role: "user", text: pick(["great, thank you", "Perfect, thanks!", "That's really helpful", "ok thanks 👍"]) }, { role: "assistant", text: pick(["Happy to help. Enjoy your cooking!", "Any time. Have a lovely day!", "You're welcome!"]) });
      if (human) turns.push({ role: "system", text: "Handed off to the team: Asked for a person", gap: 20_000 }, { role: "human", by, text: `Hi ${who.split(" ")[0]}, I've checked and that's all sorted for you.`, gap: (2 + rnd() * 16) * MIN });
      add({ who, channel, title: q, start, turns, topic, status: human ? "resolved" : "bot", assign: human ? by : undefined, mood: weighted([["positive", 5], ["neutral", 4], ["negative", 1]]), csat: rnd() < 0.3 ? [weighted([[5, 72], [4, 20], [3, 5], [2, 3]]), ""] : undefined, handoff: human ? { reason: "Asked for a person", summary: q, turn: turns.length - 2 } : undefined });
    }
  }
  const rows = convs.map(({ messages: _m, ...c }) => c);
  for (let i = 0; i < rows.length; i += 100) await db().insert(T.conversations).values(rows.slice(i, i + 100));
  msgs.sort((a, b) => a.at!.localeCompare(b.at!));
  for (let i = 0; i < msgs.length; i += 200) await db().insert(T.messages).values(msgs.slice(i, i + 200));
  await db().insert(T.promises).values(proms);

  // ---------- leads, usage, test runs, suggestions ----------
  const leads: [string, string, string, number][] = [["Grace Okafor", "Saltmarsh Restaurant", "24 skillets for an opening next month", -1], ["Pablo Reyes", "Casa Reyes", "Wants a sample set before ordering", -3], ["Willa Hayes", "Hayes & Co. Interiors", "Three client kitchens this spring", -6], ["Kira Novak", "", "Wedding registry, 80 guests", -9], ["Hiro Tanaka", "Tanaka Cooking School", "12 Dutch ovens, needs an invoice", -13], ["Nadia Haddad", "Olive Street Deli", "Asked about trade terms", -19]];
  for (const [name, company, notes, d] of leads) await insertLead({ id: newId("led"), workspaceId: ws.id, agentId: agent.id, conversationId: convs.find((c) => c.contact.name === name)?.id, channel: "web", source: "agent", name, email: String(contact(name, "web").email), company, notes, createdAt: iso(at(d, 11, 20)) } as Parameters<typeof insertLead>[0]);
  await db().insert(T.usage).values([...Array(30)].map((_, i) => ({ workspaceId: ws.id, agentId: agent.id, day: iso(NOW - i * DAY).slice(0, 10), credits: Math.round(150 - i * 2 + rnd() * 40) })));
  await db().insert(T.testRuns).values({ id: newId("run"), agentId: agent.id, workspaceId: ws.id, label: "Before publishing", at: iso(at(-1, 16)), passed: 3, total: 3, results: agent.tests.map((t) => ({ testId: t.id, name: t.name, pass: true, reason: "Matches the expected answer.", turns: [] })) });
  await db().insert(T.suggestions).values([
    { id: newId("sug"), workspaceId: ws.id, agentId: agent.id, kind: "qa", title: "Add an answer about restocking Rosehip", rationale: "Asked 9 times this week with no direct answer.", payload: { question: "Will Rosehip be restocked?", answer: "Rosehip is a limited winter colour. Once it sells out in January it won't come back." }, source: "gaps", createdAt: iso(at(-1, 8)) },
  ]);
  return { workspaceId: ws.id, agentId: agent.id, conversations: convs.length, messages: msgs.length, promises: proms.length };
}

if (process.argv[1]?.endsWith("seed.ts")) {
  if (process.env.DATABASE_URL && !process.argv.includes("--remote")) { console.error("DATABASE_URL is set. The sample shop is for local databases; add --remote if you really mean this one."); process.exit(1); }
  seed().then((r) => { console.log("Sample shop ready:", r, `\nSign in as ${SEED_LOGIN.email}.`); process.exit(0); }, (e) => { console.error(e.message || e); process.exit(1); });
}

