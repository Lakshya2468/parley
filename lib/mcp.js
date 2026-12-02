// MCP server (Streamable HTTP, JSON responses) so Claude, ChatGPT and other MCP clients can run Parley.
import { readJson, json } from "./http.js";
import { apiKeyFromRequest } from "./auth.js";
import * as S from "./store.js";
import { reply, startConversation } from "./engine.js";
import { summary, staffReply, setStatus } from "./helpdesk.js";
import { metrics } from "./analytics.js";
import { addSource } from "./knowledge.js";
import { audit } from "./platform.js";
import { placeCall } from "./channels/twilio.js";
import { rateLimit } from "./http.js";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

function tools(ws, key) {
  const agentOf = (id) => S.one("agents", (a) => a.id === id && a.workspaceId === ws.id) || (() => { throw new Error("Unknown agentId"); })();
  const convOf = (id) => S.one("conversations", (c) => c.id === id && c.workspaceId === ws.id) || (() => { throw new Error("Unknown conversation id"); })();
  const apiUser = { id: `api:${key.id}`, name: key.name };
  return [
    { name: "list_agents", description: "List the AI agents in this Parley workspace.", inputSchema: { type: "object", properties: {} },
      run: () => S.find("agents", (a) => a.workspaceId === ws.id).map((a) => ({ id: a.id, name: a.name, sources: a.sources.length, procedures: a.procedures.length, channels: Object.keys(a.channels).filter((k) => a.channels[k]?.enabled) })) },
    { name: "ask_agent", description: "Send a message to an agent as a customer would and get its reply. Pass conversationId to continue a conversation.", inputSchema: { type: "object", properties: { agentId: { type: "string" }, message: { type: "string" }, conversationId: { type: "string" } }, required: ["agentId", "message"] },
      run: async ({ agentId, message, conversationId }) => {
        const agent = agentOf(agentId);
        const conv = conversationId ? convOf(conversationId) : startConversation(agent, "api");
        const r = await reply({ agent, conv, text: message });
        return { conversationId: conv.id, reply: r.text, waitingForHuman: r.queued };
      } },
    { name: "list_conversations", description: "List recent conversations. status: bot | open | pending | resolved | closed.", inputSchema: { type: "object", properties: { status: { type: "string" }, agentId: { type: "string" }, limit: { type: "integer" } } },
      run: ({ status, agentId, limit = 20 }) => S.find("conversations", (c) => c.workspaceId === ws.id && c.channel !== "test" && (!status || c.status === status) && (!agentId || c.agentId === agentId) && c.messages.length)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, Math.min(limit, 100)).map(summary) },
    { name: "get_conversation", description: "Read a conversation's full transcript.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: ({ id }) => { const c = convOf(id); return { ...summary(c), notes: c.notes, messages: c.messages.map((m) => ({ role: m.role, content: m.content, at: m.at, author: m.author?.name })) }; } },
    { name: "reply_to_conversation", description: "Reply to a customer as a human teammate (pauses the AI on that conversation).", inputSchema: { type: "object", properties: { id: { type: "string" }, message: { type: "string" } }, required: ["id", "message"] },
      run: async ({ id, message }) => { const c = convOf(id); await staffReply(c, apiUser, message); audit({ workspace: ws, apiKey: key }, "conversation.reply", id); return { ok: true }; } },
    { name: "set_conversation_status", description: "Change a conversation's status: open, pending, resolved, closed, or bot (hand back to AI).", inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["open", "pending", "resolved", "closed", "bot"] } }, required: ["id", "status"] },
      run: ({ id, status }) => { setStatus(convOf(id), status, apiUser.id); return { ok: true }; } },
    { name: "place_call", description: "Have an agent phone a customer (Twilio). Give the number in international format and the purpose of the call.", inputSchema: { type: "object", properties: { agentId: { type: "string" }, to: { type: "string", description: "+14155550123" }, purpose: { type: "string" }, name: { type: "string" } }, required: ["agentId", "to", "purpose"] },
      run: async (a) => {
        if (!rateLimit(`calls:${ws.id}`, 10)) throw new Error("Rate limit: 10 calls/minute.");
        const r = await placeCall(agentOf(a.agentId), a);
        audit({ workspace: ws, apiKey: key }, "call.place", r.conversationId, { to: a.to, via: "mcp" });
        return r;
      } },
    { name: "list_leads", description: "List captured leads (newest first).", inputSchema: { type: "object", properties: { limit: { type: "integer" } } },
      run: ({ limit = 25 }) => S.find("leads", (l) => l.workspaceId === ws.id).slice(-Math.min(limit, 200)).reverse() },
    { name: "get_analytics", description: "Workspace metrics: volume, AI resolution rate, escalations, CSAT, response times, topics.", inputSchema: { type: "object", properties: { days: { type: "integer" }, agentId: { type: "string" } } },
      run: ({ days = 30, agentId }) => { const m = metrics(ws.id, { days, agentId }); delete m.byDay; return m; } },
    { name: "add_knowledge", description: "Teach an agent: add a Q&A pair (question+answer) or a text document (title+text).", inputSchema: { type: "object", properties: { agentId: { type: "string" }, question: { type: "string" }, answer: { type: "string" }, title: { type: "string" }, text: { type: "string" } }, required: ["agentId"] },
      run: ({ agentId, question, answer, title, text }) => {
        const a = agentOf(agentId);
        const s = question && answer ? addSource(a, { type: "qa", title: question.slice(0, 140), question, answer }) : text ? addSource(a, { type: "text", title: (title || "Note").slice(0, 140), content: text }) : null;
        if (!s) throw new Error("Pass question+answer or text");
        audit({ workspace: ws, apiKey: key }, "source.create", s.id, { via: "mcp" });
        return { added: s.id };
      } },
  ];
}

export function mount(router) {
  router.get("/mcp", (ctx) => json(ctx.res, 405, { error: "Use POST (Streamable HTTP, JSON responses)." }, { allow: "POST" }));
  router.post("/mcp", async (ctx) => {
    const key = apiKeyFromRequest(ctx.req);
    if (!key) return json(ctx.res, 401, { jsonrpc: "2.0", error: { code: -32001, message: "Missing or invalid API key (Authorization: Bearer prl_…)" }, id: null }, { "www-authenticate": 'Bearer realm="parley"' });
    const ws = S.get("workspaces", key.workspaceId);
    const body = await readJson(ctx.req);
    const batch = Array.isArray(body) ? body : [body];
    const out = [];
    for (const msg of batch) {
      if (msg.id === undefined) continue; // notifications need no response
      try { out.push({ jsonrpc: "2.0", id: msg.id, result: await handle(msg, ws, key) }); }
      catch (e) { out.push({ jsonrpc: "2.0", id: msg.id, error: { code: e.code || -32603, message: e.message } }); }
    }
    if (!out.length) { ctx.res.writeHead(202); ctx.res.end(); return; }
    return json(ctx.res, 200, Array.isArray(body) ? out : out[0]);
  });
}

async function handle(msg, ws, key) {
  const p = msg.params || {};
  switch (msg.method) {
    case "initialize":
      return { protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[1], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "parley", title: "Parley", version: "1.0.0" }, instructions: `Parley workspace "${ws.name}". Use list_agents first, then ask_agent, the inbox tools, analytics or add_knowledge.` };
    case "ping": return {};
    case "tools/list": return { tools: tools(ws, key).map(({ run, ...t }) => t) };
    case "tools/call": {
      const t = tools(ws, key).find((x) => x.name === p.name);
      if (!t) throw Object.assign(new Error(`Unknown tool ${p.name}`), { code: -32602 });
      try {
        const r = await t.run(p.arguments || {});
        return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }], structuredContent: Array.isArray(r) ? { items: r } : r, isError: false };
      } catch (e) {
        return { content: [{ type: "text", text: e.message }], isError: true };
      }
    }
    default: throw Object.assign(new Error(`Method not found: ${msg.method}`), { code: -32601 });
  }
}
