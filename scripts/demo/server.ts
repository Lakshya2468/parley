// Runs Beyond on the sample shop, with stand-ins for Google, Meta and Slack so the connect flows work
// without real accounts. Used for trying the product out and for capturing the site's screenshots and film.
//   npx tsx scripts/demo/server.ts            development server on http://localhost:4401
//   npx tsx scripts/demo/server.ts --prod     the production build (run `next build` first)
// AI keys in .env are used when present; without one the agent answers from its knowledge only.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { respond } from "../../tests/support/mock-platforms";

const PORT = 4401, SANDBOX = 4402;
const dir = process.env.BEYOND_DATA_DIR || path.join(os.tmpdir(), "beyond-sample-shop");
const prod = process.argv.includes("--prod");
const url = `http://localhost:${PORT}`, box = `http://127.0.0.1:${SANDBOX}`;

// ---------- the sandbox ----------
const day = (n: number, h: number) => { const d = new Date(Date.now() + n * 864e5); d.setUTCHours(h, 0, 0, 0); return d.toISOString(); };
function sandbox(u: string, body: string): [number, unknown] {
  if (u.startsWith("/gauth/token")) return [200, { access_token: "sandbox", refresh_token: "sandbox", expires_in: 3600, scope: "openid https://www.googleapis.com/auth/calendar.events", id_token: `x.${Buffer.from(JSON.stringify({ email: "bookings@fernhill.example" })).toString("base64url")}.y` }];
  if (u.includes("/calendarList")) return [200, { items: [{ id: "primary", summary: "Planning calls", primary: true, timeZone: "America/New_York" }, { id: "studio", summary: "Studio visits", timeZone: "America/New_York" }] }];
  if (u.includes("/freeBusy")) return [200, { calendars: { primary: { busy: [{ start: day(1, 13), end: day(1, 14) }, { start: day(1, 16), end: day(1, 18) }, { start: day(2, 15), end: day(2, 17) }] } } }];
  if (u.includes("/me/accounts")) return [200, { data: [{ id: "PG1", name: "Fernhill Kitchen", access_token: "sandbox", instagram_business_account: { id: "IG1", username: "fernhillkitchen" } }] }];
  if (u.includes("/me/businesses")) return [200, { data: [{ id: "B1", name: "Fernhill Kitchen" }] }];
  if (u.includes("/phone_numbers")) return [200, { data: [{ id: "PN1", display_phone_number: "+1 555 010 0142", verified_name: "Fernhill Kitchen" }] }];
  if (u.includes("/PN1")) return [200, { id: "PN1", display_phone_number: "+1 555 010 0142", verified_name: "Fernhill Kitchen" }];
  if (u.startsWith("/graph/me?")) return [200, { id: "U1", name: "Maya Lindqvist" }];
  if (u.includes("/oauth.v2.access")) return [200, { ok: true, access_token: "xoxb-sandbox", team: { id: "T1", name: "Fernhill Team" } }];
  const [status, json] = respond(u, body);
  return [status, json];
}

const env: NodeJS.ProcessEnv = {
  ...process.env, BEYOND_DATA_DIR: dir, DATABASE_URL: "", PUBLIC_URL: url, BEYOND_ENCRYPTION_KEY: "sample-shop-only", NEXT_TELEMETRY_DISABLED: "1",
  NEXT_DIST_DIR: prod ? ".next" : ".next-test", BEYOND_SIGNUPS: "1", BEYOND_DISABLE_JOBS: "1", BEYOND_ALLOW_PRIVATE_URLS: "1", STRIPE_SECRET_KEY: "",
  GOOGLE_CLIENT_ID: "sandbox", GOOGLE_CLIENT_SECRET: "sandbox", GOOGLE_OAUTH_BASE: `${box}/gauth`, GOOGLE_API_BASE: `${box}/google`,
  META_APP_ID: "sandbox", META_APP_SECRET: "sandbox", META_GRAPH_BASE: `${box}/graph`,
  SLACK_CLIENT_ID: "sandbox", SLACK_CLIENT_SECRET: "sandbox", SLACK_SIGNING_SECRET: "sandbox", SLACK_API_BASE: `${box}/slack`, TELEGRAM_API_BASE: `${box}/tg`,
};

const mocks = http.createServer((q, s) => {
  let b = "";
  q.on("data", (c) => (b += c));
  q.on("end", () => { const [status, json] = sandbox(q.url || "", b); s.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json)); });
});
mocks.listen(SANDBOX, "127.0.0.1", () => {
  if (!fs.existsSync(path.join(dir, "pglite"))) execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "scripts/demo/seed.ts"], { env, stdio: "inherit" });
  const next = spawn(path.join("node_modules", ".bin", "next"), prod ? ["start", "-p", String(PORT)] : ["dev", "--turbopack", "-p", String(PORT)], { env, stdio: "inherit" });
  const stop = () => { next.kill("SIGTERM"); mocks.close(); };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  next.on("exit", (code) => { mocks.close(); process.exit(code ?? 0); });
});
