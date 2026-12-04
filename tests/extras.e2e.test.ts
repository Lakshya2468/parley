// End to end: the 9 helpdesk integrations, outbound calls, credit top-ups and auto-recharge, storage.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { inject } from "vitest";
import { B, api, firstAgentId, mockLog, newConversation, wait } from "./support/client";

let AG = "";
beforeAll(async () => { AG = await firstAgentId(); });

describe("Helpdesk integrations", () => {
  const configs: Record<string, Record<string, string>> = {
    zendesk: { zendeskSubdomain: "acme", zendeskEmail: "a@acme.com", zendeskToken: "zt" },
    freshdesk: { freshdeskDomain: "acme.freshdesk.com", freshdeskKey: "fk" },
    hubspot: { hubspotToken: "ht" },
    salesforce: { sfInstance: "acme.my.salesforce.com", sfClientId: "cid", sfClientSecret: "cs" },
    intercom: { intercomToken: "it" },
    zoho: { zohoDc: "com", zohoOrgId: "1", zohoDepartmentId: "2", zohoClientId: "c", zohoClientSecret: "s", zohoRefreshToken: "rt" },
    gorgias: { gorgiasDomain: "acme", gorgiasEmail: "a@acme.com", gorgiasKey: "gk" },
    helpscout: { hsClientId: "h", hsClientSecret: "hs", hsMailboxId: "9" },
    odoo: { odooUrl: "https://acme.odoo.com", odooDb: "acme", odooLogin: "a@acme.com", odooKey: "ok" },
  };
  const expected: Record<string, string> = { zendesk: "101", freshdesk: "102", hubspot: "103", salesforce: "500ABC", intercom: "ic_conv_104", zoho: "105", gorgias: "106", helpscout: "107", odoo: "108" };

  it("lists 9 helpdesks in the catalog", async () => {
    const catalog = (await api("GET", "/api/catalog")).data;
    expect(Object.keys(catalog.helpdeskTargets)).toHaveLength(9);
  });

  for (const [target, cfg] of Object.entries(configs)) {
    it(`creates a ${target} ticket`, async () => {
      const agent = (await api("GET", `/api/agents/${AG}`)).data;
      const actions = agent.actions.map((a: any) => (a.type === "escalate" ? { ...a, config: { target, ...cfg } } : a));
      expect(actions.some((a: any) => a.type === "escalate")).toBe(true);
      await api("PUT", `/api/agents/${AG}`, { actions });
      const cid = await newConversation(AG, `I need help with my order (${target})`);
      const res = await api("POST", `/api/conversations/${cid}/external-ticket`);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(String(res.data.id)).toBe(expected[target]);
    });
  }

  it("authenticates the way each provider expects", () => {
    expect(mockLog()).toMatch(/oauth2\/token.*grant_type=client_credentials/);
    expect(mockLog()).toMatch(/"authenticate"/);
    expect(mockLog()).toMatch(/helpdesk\.ticket","create"/);
  });

  it("keeps secrets masked in the dashboard", async () => {
    const esc = (await api("GET", `/api/agents/${AG}`)).data.actions.find((a: any) => a.type === "escalate");
    expect(esc.config.odooKey.startsWith("••••")).toBe(true);
  });
});

describe("Outbound calls", () => {
  const TOKEN = "twilio-auth";
  const sign = (p: string, params: Record<string, string>) => crypto.createHmac("sha1", TOKEN).update(B + p + Object.keys(params).sort().map((k) => k + params[k]).join("")).digest("base64");
  const tw = async (p: string, params: Record<string, string>) => (await fetch(B + p, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(p, params) }, body: new URLSearchParams(params) })).text();

  it("places a call, talks, leaves voicemail and logs the outcome", async () => {
    await api("PUT", `/api/agents/${AG}/channels/voice`, { enabled: true, accountSid: "AC1", authToken: TOKEN, fromNumber: "+15550001", transferNumber: "+15559999", voicemail: "Hi, Acme here, please call us back." });
    let call = await api("POST", `/api/agents/${AG}/calls`, { to: "12345", purpose: "x" });
    expect(call.status).toBe(400);
    expect(call.data.error).toMatch(/international/);
    call = await api("POST", `/api/agents/${AG}/calls`, { to: "+1 (415) 555-0123", purpose: "confirm their refund arrived", name: "Ana" });
    expect(call.status, JSON.stringify(call.data)).toBe(200);
    expect(call.data.callSid).toMatch(/^CAout/);
    const port = new URL(B).port;
    expect(mockLog()).toMatch(new RegExp(`Calls\\.json .*To=%2B14155550123.*Url=http%3A%2F%2F127\\.0\\.0\\.1%3A${port}%2Fchannels%2Fvoice%2F.*%2Foutbound`));
    expect(mockLog()).toMatch(/StatusCallback=/);

    const cpath = `/channels/voice/${AG}/outbound?c=${call.data.conversationId}`;
    let xml = await tw(cpath, { CallSid: call.data.callSid, AnsweredBy: "human" });
    expect(xml).toMatch(/<Say[^>]*>[^<]*refund[^<]*<\/Say><Gather input="speech"/i);
    xml = await tw(cpath, { CallSid: call.data.callSid, AnsweredBy: "machine_end_beep" });
    expect(xml).toMatch(/Acme here, please call us back.*<Hangup\/>/);
    await tw(`/channels/voice/${AG}/status?c=${call.data.conversationId}`, { CallSid: call.data.callSid, CallStatus: "completed", CallDuration: "42" });
    const conv = (await api("GET", `/api/conversations/${call.data.conversationId}`)).data;
    expect(conv.channel).toBe("voice");
    expect(conv.messages.some((m: any) => /Call ended after 42s/.test(m.content))).toBe(true);
    expect(conv.contact.phone).toBe("+14155550123");
  });
});

describe("Credits", () => {
  it("tops up without Stripe on a self-hosted server", async () => {
    const top = await api("POST", "/api/workspace/billing/topup", { credits: 1000 });
    expect(top.status, JSON.stringify(top.data)).toBe(200);
    expect(top.data.credits.extra).toBe(1000);
    expect(top.data.credits.limit).toBe(1100);
  });

  it("auto-recharges below the threshold and audits it", async () => {
    const ar = await api("PUT", "/api/workspace/billing/auto-recharge", { enabled: true, threshold: 2000, credits: 500, maxPerMonth: 2 });
    expect(ar.status).toBe(200);
    await wait(500);
    const credits = (await api("GET", "/api/me")).data.workspace.credits;
    expect(credits.recharges.filter((x: any) => x.reason === "auto").length).toBeGreaterThanOrEqual(1);
    expect((await api("GET", "/api/workspace/audit")).data.some((a: any) => a.action === "billing.recharge")).toBe(true);
  });
});

describe("Storage", () => {
  it("keeps data in the embedded Postgres (PGlite) folder when no DATABASE_URL is set", () => {
    expect(fs.existsSync(path.join(inject("dataDir"), "pglite"))).toBe(true);
  });
});
