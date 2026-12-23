// Site navigation: one source for the mega menu, the mobile drawer and the footer sitemap.
export type MenuLink = { href: string; label: string; note: string };
export type MenuItem =
  | { id: string; label: string; href: string; groups?: undefined; feature?: undefined }
  | { id: string; label: string; href?: undefined; groups: { title: string; links: MenuLink[] }[]; feature?: MenuLink };

export const MENU: MenuItem[] = [
  {
    id: "product", label: "Product",
    groups: [
      { title: "Build", links: [
        { href: "/product/knowledge", label: "Knowledge", note: "Train it on docs, files, sites and Notion" },
        { href: "/product/actions", label: "Procedures and actions", note: "Refunds, bookings and order lookups" },
      ] },
      { title: "Run", links: [
        { href: "/product/helpdesk", label: "Helpdesk", note: "Inbox, live takeover, routing, CSAT" },
        { href: "/product/promises", label: "Promises", note: "What you told customers, tracked until done" },
        { href: "/product/testing", label: "Testing", note: "Test questions and simulated customers" },
        { href: "/product/analytics", label: "Analytics", note: "Resolution rate, topics, knowledge gaps" },
      ] },
      { title: "Deploy", links: [
        { href: "/channels", label: "Channels", note: "Website, WhatsApp, Slack, email, phone" },
        { href: "/integrations", label: "Integrations", note: "Google Calendar, Shopify, Stripe, helpdesks" },
        { href: "/security", label: "Security", note: "Roles, SSO, audit log, PII redaction" },
      ] },
    ],
    feature: { href: "/product", label: "How Beyond works", note: "The whole product on one page, from first upload to first handoff." },
  },
  {
    id: "solutions", label: "Solutions",
    groups: [
      { title: "By business", links: [
        { href: "/solutions/ecommerce", label: "Online shops", note: "Order status, returns, delivery questions" },
        { href: "/solutions/saas", label: "Software companies", note: "Onboarding, billing, account changes" },
        { href: "/solutions/agencies", label: "Agencies", note: "One workspace per client, your brand" },
      ] },
    ],
    feature: { href: "/pricing", label: "Plans and credits", note: "Start on the free plan and move up when the agent earns it." },
  },
  {
    id: "developers", label: "Developers",
    groups: [
      { title: "Build on Beyond", links: [
        { href: "/developers#api", label: "REST API", note: "Chat, conversations, leads, analytics" },
        { href: "/developers#mcp", label: "MCP server", note: "Run your agents from Claude or ChatGPT" },
        { href: "/developers#webhooks", label: "Webhooks", note: "Signed events for every conversation" },
        { href: "/developers#widget", label: "Widget API", note: "Open, close and identify visitors" },
      ] },
      { title: "Learn", links: [
        { href: "/docs", label: "Getting started", note: "Your first agent, step by step" },
        { href: "/changelog", label: "Changelog", note: "What changed, and when" },
      ] },
    ],
  },
  { id: "pricing", label: "Pricing", href: "/pricing" },
  {
    id: "resources", label: "Resources",
    groups: [
      { title: "Help", links: [
        { href: "/faq", label: "Questions and answers", note: "Plain answers about Beyond" },
        { href: "/docs", label: "Docs", note: "Set up, train, deploy" },
        { href: "/contact", label: "Contact", note: "Talk to the team" },
      ] },
      { title: "Company", links: [
        { href: "/about", label: "About", note: "Why Beyond exists" },
        { href: "/changelog", label: "Changelog", note: "Release notes" },
      ] },
    ],
  },
];

export const FOOTER: { title: string; links: [string, string][] }[] = [
  { title: "Product", links: [["/product", "Overview"], ["/product/knowledge", "Knowledge"], ["/product/actions", "Procedures and actions"], ["/product/helpdesk", "Helpdesk"], ["/product/promises", "Promises"], ["/product/testing", "Testing"], ["/product/analytics", "Analytics"]] },
  { title: "Deploy", links: [["/channels", "Channels"], ["/integrations", "Integrations"], ["/security", "Security"], ["/pricing", "Pricing"]] },
  { title: "Solutions", links: [["/solutions/ecommerce", "Online shops"], ["/solutions/saas", "Software companies"], ["/solutions/agencies", "Agencies"]] },
  { title: "Developers", links: [["/developers", "API and MCP"], ["/docs", "Getting started"], ["/changelog", "Changelog"]] },
  { title: "Company", links: [["/about", "About"], ["/contact", "Contact"], ["/faq", "Questions"]] },
  { title: "Legal", links: [["/legal/privacy", "Privacy"], ["/legal/terms", "Terms"], ["/legal/dpa", "Data processing"], ["/legal/cookies", "Cookies"]] },
];
