// "Bring your own helpdesk": create a ticket in the team's existing tool when the AI hands off.
import { env } from "../env";
import { safeFetch } from "../platform";

// Test hook: route every integration call through a mock (BEYOND_TEST_API_BASE=http://127.0.0.1:4398/x).
const u = (url: string) => {
  const base = env("TEST_API_BASE");
  if (!base) return url;
  const x = new URL(url);
  return `${base}/${x.host}${x.pathname}${x.search}`;
};
const host = (s: unknown) => String(s || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
const basic = (a: unknown, b: unknown) => "Basic " + Buffer.from(`${a}:${b}`).toString("base64");

async function call(url: string, opts: RequestInit & { form?: boolean; headers?: Record<string, string> }): Promise<{ r: Response; data: any }> {
  const { form: _f, ...init } = opts;
  const r = await safeFetch(u(url), { ...init, headers: { accept: "application/json", ...(opts.body && !opts.form ? { "content-type": "application/json" } : {}), ...opts.headers } });
  const text = await r.text();
  let data: any = null;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!r.ok) throw new Error(`HTTP ${r.status}: ${typeof data === "string" ? data.slice(0, 200) : JSON.stringify(data).slice(0, 200)}`);
  return { r, data };
}

export const HELPDESK_TARGETS: Record<string, { label: string; fields: [string, string, string][]; note?: string }> = {
  zendesk: { label: "Zendesk", fields: [["zendeskSubdomain", "Subdomain (yourco)", "text"], ["zendeskEmail", "Agent email", "text"], ["zendeskToken", "API token", "secret"]] },
  freshdesk: { label: "Freshdesk", fields: [["freshdeskDomain", "Domain (yourco.freshdesk.com)", "text"], ["freshdeskKey", "API key", "secret"]] },
  hubspot: { label: "HubSpot", fields: [["hubspotToken", "Private app token", "secret"]] },
  salesforce: { label: "Salesforce", fields: [["sfInstance", "My Domain URL (yourco.my.salesforce.com)", "text"], ["sfClientId", "Connected app consumer key", "text"], ["sfClientSecret", "Consumer secret", "secret"]], note: "Uses the OAuth Client Credentials flow: enable it on the connected app and pick a run-as user." },
  intercom: { label: "Intercom", fields: [["intercomToken", "Access token", "secret"]] },
  zoho: { label: "Zoho Desk", fields: [["zohoDc", "Data centre (com, eu, in, com.au, jp)", "text"], ["zohoOrgId", "Organization ID", "text"], ["zohoDepartmentId", "Department ID", "text"], ["zohoClientId", "Client ID", "text"], ["zohoClientSecret", "Client secret", "secret"], ["zohoRefreshToken", "Refresh token (Desk.tickets.CREATE)", "secret"]] },
  gorgias: { label: "Gorgias", fields: [["gorgiasDomain", "Subdomain (yourstore)", "text"], ["gorgiasEmail", "Account email", "text"], ["gorgiasKey", "API key", "secret"]] },
  helpscout: { label: "Help Scout", fields: [["hsClientId", "App ID", "text"], ["hsClientSecret", "App secret", "secret"], ["hsMailboxId", "Mailbox ID", "text"]] },
  odoo: { label: "Odoo Helpdesk", fields: [["odooUrl", "Odoo URL (https://yourco.odoo.com)", "text"], ["odooDb", "Database", "text"], ["odooLogin", "User login (email)", "text"], ["odooKey", "API key", "secret"], ["odooTeamId", "Helpdesk team ID (optional)", "text"]] },
};

/**
 * t: { subject, description, email, name, priority }
 * Returns { id, url? }.
 */
export type TicketInput = { subject: string; description: string; email?: string; name?: string; priority?: string };
export async function createTicket(target: string, c: Record<string, any>, t: TicketInput): Promise<{ id?: unknown; url?: string | null }> {
  const email = t.email || undefined;
  const name = t.name || (email ? email.split("@")[0] : "Visitor");
  switch (target) {
    case "zendesk": {
      const { data } = await call(`https://${host(c.zendeskSubdomain).replace(/\.zendesk\.com$/, "")}.zendesk.com/api/v2/tickets.json`, {
        method: "POST", headers: { authorization: basic(`${c.zendeskEmail}/token`, c.zendeskToken) },
        body: JSON.stringify({ ticket: { subject: t.subject, comment: { body: t.description }, requester: email ? { email, name } : undefined, priority: t.priority === "high" ? "high" : "normal", tags: ["beyond"] } }),
      });
      return { id: data.ticket?.id };
    }
    case "freshdesk": {
      const { data } = await call(`https://${host(c.freshdeskDomain)}/api/v2/tickets`, {
        method: "POST", headers: { authorization: basic(c.freshdeskKey, "X") },
        body: JSON.stringify({ subject: t.subject, description: `<pre>${esc(t.description)}</pre>`, email: email || "unknown@visitor.invalid", name, status: 2, priority: t.priority === "high" ? 3 : 2, tags: ["beyond"] }),
      });
      return { id: data.id };
    }
    case "hubspot": {
      const { data } = await call("https://api.hubapi.com/crm/v3/objects/tickets", {
        method: "POST", headers: { authorization: `Bearer ${c.hubspotToken}` },
        body: JSON.stringify({ properties: { subject: t.subject, content: t.description, hs_pipeline: "0", hs_pipeline_stage: "1", hs_ticket_priority: t.priority === "high" ? "HIGH" : "MEDIUM" } }),
      });
      return { id: data.id };
    }
    case "salesforce": {
      const inst = `https://${host(c.sfInstance)}`;
      const { data: tok } = await call(`${inst}/services/oauth2/token`, {
        method: "POST", form: true, headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "client_credentials", client_id: c.sfClientId, client_secret: c.sfClientSecret }).toString(),
      });
      const base = tok.instance_url || inst;
      const { data } = await call(`${base}/services/data/v62.0/sobjects/Case`, {
        method: "POST", headers: { authorization: `Bearer ${tok.access_token}` },
        body: JSON.stringify({ Subject: t.subject, Description: t.description.slice(0, 31000), Origin: "Web", SuppliedEmail: email, SuppliedName: name, Priority: t.priority === "high" ? "High" : "Medium" }),
      });
      return { id: data.id, url: `${base}/lightning/r/Case/${data.id}/view` };
    }
    case "intercom": {
      const H = { authorization: `Bearer ${c.intercomToken}`, "intercom-version": "2.11" };
      let contact: any = null;
      if (email) {
        const { data } = await call("https://api.intercom.io/contacts/search", { method: "POST", headers: H, body: JSON.stringify({ query: { field: "email", operator: "=", value: email } }) });
        contact = data.data?.[0] || null;
      }
      if (!contact) ({ data: contact } = await call("https://api.intercom.io/contacts", { method: "POST", headers: H, body: JSON.stringify({ role: "lead", email, name }) }));
      const { data } = await call("https://api.intercom.io/conversations", {
        method: "POST", headers: H,
        body: JSON.stringify({ from: { type: contact.role === "user" ? "user" : "lead", id: contact.id }, body: `${t.subject}\n\n${t.description}` }),
      });
      return { id: data.conversation_id || data.id };
    }
    case "zoho": {
      const dc = (c.zohoDc || "com").replace(/^\./, "");
      const { data: tok } = await call(`https://accounts.zoho.${dc}/oauth/v2/token?${new URLSearchParams({ refresh_token: c.zohoRefreshToken, client_id: c.zohoClientId, client_secret: c.zohoClientSecret, grant_type: "refresh_token" })}`, { method: "POST" });
      if (!tok.access_token) throw new Error("Zoho didn't return an access token");
      const { data } = await call(`https://desk.zoho.${dc}/api/v1/tickets`, {
        method: "POST", headers: { authorization: `Zoho-oauthtoken ${tok.access_token}`, orgId: String(c.zohoOrgId) },
        body: JSON.stringify({ subject: t.subject, description: t.description, departmentId: String(c.zohoDepartmentId), channel: "Chat", priority: t.priority === "high" ? "High" : "Medium", contact: { lastName: name, email } }),
      });
      return { id: data.ticketNumber || data.id, url: data.webUrl };
    }
    case "gorgias": {
      const { data } = await call(`https://${host(c.gorgiasDomain).replace(/\.gorgias\.com$/, "")}.gorgias.com/api/tickets`, {
        method: "POST", headers: { authorization: basic(c.gorgiasEmail, c.gorgiasKey) },
        body: JSON.stringify({
          channel: "api", via: "api", subject: t.subject, customer: email ? { email, name } : undefined, tags: [{ name: "beyond" }],
          messages: [{ channel: "api", via: "api", from_agent: false, subject: t.subject, body_text: t.description, sender: { email: email || "unknown@visitor.invalid", name } }],
        }),
      });
      return { id: data.id };
    }
    case "helpscout": {
      const { data: tok } = await call("https://api.helpscout.net/v2/oauth2/token", { method: "POST", body: JSON.stringify({ grant_type: "client_credentials", client_id: c.hsClientId, client_secret: c.hsClientSecret }) });
      const { r } = await call("https://api.helpscout.net/v2/conversations", {
        method: "POST", headers: { authorization: `Bearer ${tok.access_token}` },
        body: JSON.stringify({ subject: t.subject, mailboxId: Number(c.hsMailboxId), type: "chat", status: "active", customer: { email: email || "unknown@visitor.invalid", firstName: name }, threads: [{ type: "customer", customer: { email: email || "unknown@visitor.invalid" }, text: t.description }], tags: ["beyond"] }),
      });
      return { id: r.headers.get("resource-id") };
    }
    case "odoo": {
      const url = `https://${host(c.odooUrl)}/jsonrpc`;
      const rpc = async (service: string, method: string, args: unknown[]) => {
        const { data } = await call(url, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", method: "call", id: Date.now(), params: { service, method, args } }) });
        if (data.error) throw new Error(data.error.data?.message || data.error.message);
        return data.result;
      };
      const uid = await rpc("common", "authenticate", [c.odooDb, c.odooLogin, c.odooKey, {}]);
      if (!uid) throw new Error("Odoo login failed");
      const vals: Record<string, unknown> = { name: t.subject, description: t.description, partner_email: email, partner_name: name, priority: t.priority === "high" ? "2" : "1" };
      if (c.odooTeamId) vals.team_id = Number(c.odooTeamId);
      const id = await rpc("object", "execute_kw", [c.odooDb, uid, c.odooKey, "helpdesk.ticket", "create", [vals]]);
      return { id };
    }
    default:
      throw new Error(`Unknown helpdesk ${target}`);
  }
}

const esc = (s: unknown) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
