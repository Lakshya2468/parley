// "Connect with Facebook": OAuth, then pick the WhatsApp number, Page or Instagram account an agent should answer.
import type { Asset } from "../types";
import { patchAgent, getAgent, db, T, type Agent } from "../repo";
import { graph, GRAPH, managedAgent } from "../channels/meta";
import { now, publicBase } from "../util";
import { saveConnection, type Connection } from "./google";
import { eq } from "drizzle-orm";

const redirect = () => `${publicBase()}/auth/connect/meta/callback`;
const SCOPES = ["business_management", "pages_show_list", "pages_manage_metadata", "pages_messaging", "instagram_basic", "instagram_manage_messages", "whatsapp_business_management", "whatsapp_business_messaging"];

export function metaAuthUrl(state: string) {
  const v = process.env.META_GRAPH_VERSION || "v24.0";
  // A Login for Business configuration (META_CONFIG_ID) carries its own permissions and can issue non-expiring tokens.
  return `https://www.facebook.com/${v}/dialog/oauth?` + new URLSearchParams({ client_id: process.env.META_APP_ID!, redirect_uri: redirect(), state, response_type: "code", ...(process.env.META_CONFIG_ID ? { config_id: process.env.META_CONFIG_ID } : { scope: SCOPES.join(",") }) });
}

async function token(params: Record<string, string>) {
  const r = await fetch(`${GRAPH()}/oauth/access_token?` + new URLSearchParams({ client_id: process.env.META_APP_ID!, client_secret: process.env.META_APP_SECRET!, ...params }), { signal: AbortSignal.timeout(15_000) });
  const d: any = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error(d.error?.message || "Meta sign-in failed.");
  return d as { access_token: string; expires_in?: number };
}

async function all(path: string, t: string) {
  const out: any[] = [];
  let next: string | null = path;
  for (let i = 0; next && i < 10; i++) {
    const d = await graph(next, t);
    out.push(...(d.data || []));
    const after: string | undefined = d.paging?.next && d.paging?.cursors?.after;
    next = after ? `${path}${path.includes("?") ? "&" : "?"}after=${encodeURIComponent(after)}` : null;
  }
  return out;
}

export async function listAssets(t: string): Promise<Asset[]> {
  const assets: Asset[] = [];
  for (const p of await all("me/accounts?fields=id,name,access_token,instagram_business_account{id,username}&limit=100", t).catch(() => [])) {
    if (!p.access_token) continue;
    assets.push({ kind: "messenger", id: p.id, name: p.name, detail: "Facebook Page", token: p.access_token, pageId: p.id });
    const ig = p.instagram_business_account;
    if (ig?.id) assets.push({ kind: "instagram", id: ig.id, name: `@${ig.username || p.name}`, detail: `Linked to ${p.name}`, token: p.access_token, pageId: p.id });
  }
  for (const b of await all("me/businesses?fields=id,name&limit=100", t).catch(() => [])) {
    for (const edge of ["owned_whatsapp_business_accounts", "client_whatsapp_business_accounts"]) {
      for (const w of await all(`${b.id}/${edge}?fields=id,name&limit=100`, t).catch(() => [])) {
        for (const n of await all(`${w.id}/phone_numbers?fields=id,display_phone_number,verified_name&limit=100`, t).catch(() => [])) {
          if (!assets.some((a) => a.id === n.id)) assets.push({ kind: "whatsapp", id: n.id, name: n.display_phone_number, detail: n.verified_name || w.name, wabaId: w.id });
        }
      }
    }
  }
  return assets;
}

export async function metaFinish(workspaceId: string, userId: string, code: string) {
  const short = await token({ code, redirect_uri: redirect() });
  const long = await token({ grant_type: "fb_exchange_token", fb_exchange_token: short.access_token }).catch(() => short);
  const me = await graph("me?fields=id,name", long.access_token);
  const assets = await listAssets(long.access_token);
  if (!assets.length) throw new Error("No Pages, Instagram accounts or WhatsApp numbers were shared. Connect again and select the ones you want.");
  return saveConnection({ workspaceId, provider: "meta", account: String(me.name || me.id), assets, createdBy: userId, scopes: SCOPES.join(" "), tokens: { accessToken: long.access_token, expiresAt: long.expires_in ? Date.now() + long.expires_in * 1000 : undefined } });
}

/** Point one connected account at an agent and subscribe it to our webhook. */
export async function attachAsset(agent: Agent, kind: string, conn: Connection, assetId: string) {
  const a = conn.assets.find((x) => x.kind === kind && x.id === assetId);
  if (!a) throw new Error("That account isn't part of this connection.");
  const accessToken = a.token || conn.tokens.accessToken || "";
  let warning: string | undefined;
  if (kind === "whatsapp") await graph(`${a.wabaId}/subscribed_apps`, accessToken, { method: "POST" });
  else await graph(`${a.pageId}/subscribed_apps?subscribed_fields=messages,messaging_postbacks`, accessToken, { method: "POST" });
  // One account answers for one agent: the newest choice wins.
  for (let i = 0; i < 20; i++) {
    const other = await managedAgent(kind, a.id);
    if (!other || other.id === agent.id) break;
    await patchAgent(other, { channels: { ...other.channels, [kind]: { enabled: false } } });
    warning = `${other.name} no longer answers ${a.name}.`;
  }
  const fresh = (await getAgent(agent.id))!;
  const prev = fresh.channels[kind] || {};
  const cfg = {
    enabled: true, managed: true, connectionId: conn.id, account: a.name, accountDetail: a.detail, accessToken, connectedAt: now(), verifyToken: prev.verifyToken,
    ...(kind === "whatsapp" ? { phoneNumberId: a.id, templateName: prev.templateName, templateLanguage: prev.templateLanguage } : kind === "messenger" ? { pageId: a.id } : { igId: a.id, pageId: a.pageId }),
    ...(!a.token && conn.tokens.expiresAt ? { expiresAt: new Date(conn.tokens.expiresAt).toISOString() } : {}),
  };
  await patchAgent(agent, { channels: { ...fresh.channels, [kind]: cfg }, updatedAt: now() });
  return { warning };
}

/** Turn off every channel that relies on a connection that is being removed. */
export async function detachAll(workspaceId: string, connectionId: string) {
  for (const row of await db().select({ id: T.agents.id }).from(T.agents).where(eq(T.agents.workspaceId, workspaceId))) {
    const a = await getAgent(row.id);
    if (!a) continue;
    const hit = Object.entries(a.channels).filter(([, c]) => c?.connectionId === connectionId);
    if (hit.length) await patchAgent(a, { channels: { ...a.channels, ...Object.fromEntries(hit.map(([k]) => [k, { enabled: false }])) } });
  }
}
