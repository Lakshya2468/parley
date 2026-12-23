// Mock of the third-party APIs Beyond talks to (Slack, Meta, Telegram, Twilio, Calendly, Stripe and the
// helpdesks). Every request is appended to a log file the tests read back.
import http from "node:http";
import net from "node:net";
import fs from "node:fs";

/** Just enough SMTP to accept a message; the text lands in the log as "MAIL <body>". */
export function startSmtp(port: number, logFile: string): Promise<net.Server> {
  const server = net.createServer((s) => {
    let data = false, body = "";
    s.on("error", () => {});
    s.write("220 mock\r\n");
    s.on("data", (d) => {
      for (const line of String(d).split("\r\n")) {
        if (data) {
          if (line === ".") { data = false; fs.appendFileSync(logFile, `MAIL ${body.replace(/=\n/g, "").replace(/=3D/g, "=").replace(/\n/g, " ")}\n`); body = ""; s.write("250 ok\r\n"); }
          else body += line + "\n";
        } else if (/^EHLO/i.test(line)) s.write("250 mock\r\n");
        else if (/^DATA/i.test(line)) { data = true; s.write("354 go\r\n"); }
        else if (/^QUIT/i.test(line)) s.end("221 bye\r\n");
        else if (line) s.write("250 ok\r\n");
      }
    });
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r(server)));
}

type Reply = [number, unknown, Record<string, string>?];

export function respond(url: string, body: string): Reply {
  const p = url;
  // Google
  if (p.startsWith("/gauth/token")) return [200, { access_token: "ga", refresh_token: "gr", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/calendar.events", id_token: `x.${Buffer.from(JSON.stringify({ email: "cal@example.com" })).toString("base64url")}.y` }];
  if (p.includes("/calendarList")) return [200, { items: [{ id: "primary", summary: "Work", primary: true, timeZone: "UTC" }] }];
  if (p.includes("/freeBusy")) return [200, { calendars: { primary: { busy: [] } } }];
  if (p.includes("/calendars/primary/events")) return [200, { id: "ev1", hangoutLink: "https://meet.google.com/abc-defg-hij", htmlLink: "https://calendar.google.com/event?eid=1" }];
  // Meta sign-in
  if (p.includes("/oauth/access_token")) return [200, { access_token: "EAA-long", expires_in: 5_000_000 }];
  if (p.includes("/me/accounts")) return [200, { data: [{ id: "PG1", name: "Acme Page", access_token: "page-tok", instagram_business_account: { id: "IG1", username: "acme" } }] }];
  if (p.includes("/me/businesses")) return [200, { data: [{ id: "B1", name: "Acme" }] }];
  if (p.includes("/B1/owned_whatsapp")) return [200, { data: [{ id: "WABA1", name: "Acme WA" }] }];
  if (p.includes("/client_whatsapp")) return [200, { data: [] }];
  if (p.includes("/phone_numbers")) return [200, { data: [{ id: "PN1", display_phone_number: "+1 555 010 0000", verified_name: "Acme" }] }];
  if (p.startsWith("/graph/me?")) return [200, { id: "U1", name: "Dana Owner" }];
  // Slack sign-in
  if (p.includes("/oauth.v2.access")) return [200, { ok: true, access_token: "xoxb-oauth", team: { id: "T1", name: "Acme HQ" } }];
  if (p.includes("/auth.test")) return [200, { ok: true, team: "Acme HQ", user: "beyond" }];
  if (p.includes("/bot")) return [200, { ok: true, result: { username: "beyond_test_bot" } }];
  // Twilio
  if (/\/Calls\.json$/.test(p)) return [201, { sid: "CAout" + Date.now().toString(36), status: "queued" }];
  // Calendly
  if (p.endsWith("/users/me")) return [200, { resource: { uri: "https://api.calendly.com/users/U1" } }];
  if (p.includes("/event_types?")) return [200, { collection: [{ uri: "https://api.calendly.com/event_types/E1", scheduling_url: "https://calendly.com/acme/30min" }] }];
  if (p.includes("/event_type_available_times")) {
    const t = (h: number) => new Date(Date.now() + h * 3600e3).toISOString().replace(/:\d\d\.\d+Z$/, ":00Z");
    return [200, { collection: [1, 2, 26, 27, 50, 51, 74].map((h) => ({ status: "available", start_time: t(h), scheduling_url: `https://calendly.com/acme/30min/${t(h)}` })) }];
  }
  // Stripe
  if (p.includes("/v1/payment_methods")) return [200, { data: [{ id: "pm_test_1" }] }];
  if (p.includes("/v1/payment_intents")) return [200, { id: "pi_test_" + Date.now(), status: "succeeded" }];
  // Helpdesks (BEYOND_TEST_API_BASE=/x/<host>/<path>)
  if (p.includes(".zendesk.com/api/v2/tickets")) return [201, { ticket: { id: 101 } }];
  if (p.includes("/api/v2/tickets")) return [201, { id: 102 }];
  if (p.includes("api.hubapi.com/crm/v3/objects/tickets")) return [201, { id: "103" }];
  if (p.includes("/services/oauth2/token")) return [200, { access_token: "sf_token", instance_url: "https://acme.my.salesforce.com" }];
  if (p.includes("/sobjects/Case")) return [201, { id: "500ABC", success: true }];
  if (p.includes("api.intercom.io/contacts/search")) return [200, { data: [] }];
  if (p.includes("api.intercom.io/contacts")) return [200, { id: "ic_contact", role: "lead" }];
  if (p.includes("api.intercom.io/conversations")) return [200, { conversation_id: "ic_conv_104" }];
  if (p.includes("accounts.zoho.")) return [200, { access_token: "zoho_token" }];
  if (p.includes("desk.zoho.")) return [200, { id: "z1", ticketNumber: "105", webUrl: "https://desk.zoho.com/support/acme/ShowHomePage.do#Cases/dv/z1" }];
  if (p.includes(".gorgias.com/api/tickets")) return [201, { id: 106 }];
  if (p.includes("api.helpscout.net/v2/oauth2/token")) return [200, { access_token: "hs_token" }];
  if (p.includes("api.helpscout.net/v2/conversations")) return [201, null, { "resource-id": "107" }];
  if (p.includes("/jsonrpc")) {
    const b = JSON.parse(body || "{}");
    return [200, { jsonrpc: "2.0", id: b.id, result: b.params?.method === "authenticate" ? 7 : 108 }];
  }
  return [200, { ok: true }];
}

export function startMocks(port: number, logFile: string): Promise<http.Server> {
  fs.writeFileSync(logFile, "");
  const server = http.createServer((q, s) => {
    let b = "";
    q.on("data", (c) => (b += c));
    q.on("end", () => {
      fs.appendFileSync(logFile, `${q.method} ${q.url} ${q.headers["x-beyond-event"] || ""} ${q.headers.authorization ? "[auth]" : ""} ${b.slice(0, 260).replace(/\n/g, " ")}\n`);
      const [status, json, headers] = respond(q.url || "", b);
      s.writeHead(status, { "content-type": "application/json", ...(headers || {}) });
      s.end(json === null ? "" : JSON.stringify(json));
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}
