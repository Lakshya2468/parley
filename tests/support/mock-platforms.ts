// Mock of the third-party APIs Parley talks to (Slack, Meta, Telegram, Twilio, Calendly, Stripe and the
// helpdesks). Every request is appended to a log file the tests read back.
import http from "node:http";
import fs from "node:fs";

type Reply = [number, unknown, Record<string, string>?];

function respond(url: string, body: string): Reply {
  const p = url;
  if (p.includes("/bot")) return [200, { ok: true, result: { username: "parley_test_bot" } }];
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
  // Helpdesks (PARLEY_TEST_API_BASE=/x/<host>/<path>)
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
      fs.appendFileSync(logFile, `${q.method} ${q.url} ${q.headers["x-parley-event"] || ""} ${q.headers.authorization ? "[auth]" : ""} ${b.slice(0, 260).replace(/\n/g, " ")}\n`);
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
