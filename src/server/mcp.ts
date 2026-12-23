// MCP server (Streamable HTTP, JSON responses) so Claude, ChatGPT and other MCP clients can run Beyond.
import { and, desc, eq, ne, gt, type SQL } from "drizzle-orm";
import { json, text, type Router } from "./http";
import { apiKeyFromRequest } from "./auth";
import { db, T, getAgent, getConv, getWorkspace, withSources, leadsOf, type Workspace, type ApiKey, type Conversation } from "./repo";
import { reply, startConversation } from "./engine";
import { summary, staffReply, setStatus, handBackToAi } from "./helpdesk";
import { listPromises } from "./promises";
import { metrics } from "./analytics";
import { addSource } from "./knowledge";
import { audit, sampleLocked, SAMPLE_LOCKED } from "./platform";
import { placeCall } from "./channels/twilio";
import { rateLimit } from "./limits";
import { errMsg } from "./util";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
type McpTool = { name: string; description: string; inputSchema: Record<string, any>; run: (a: any) => unknown };
const rpcError = (message: string, code: number) => Object.assign(new Error(message), { code });

function tools(ws: Workspace, key: ApiKey): McpTool[] {
  const agentOf = async (id: string) => {
    const a = await getAgent(id);
    if (!a || a.workspaceId !== ws.id) throw new Error("Unknown agentId");
    return a;
  };
  const convOf = async (id: string) => {
    const c = await getConv(id);
    if (!c || c.workspaceId !== ws.id) throw new Error("Unknown conversation id");
    return c;
  };
  const apiUser = { id: `api:${key.id}`, name: key.name };
  const who = { workspace: ws, apiKey: key };
  return [
    { name: "list_agents", description: "List the AI agents in this Beyond workspace.", inputSchema: { type: "object", properties: {} },
      run: async () => {
        const list = await db().select().from(T.agents).where(eq(T.agents.workspaceId, ws.id));
        return Promise.all(list.map(async (a) => ({ id: a.id, name: a.name, sources: (await withSources(a)).sources.length, procedures: a.procedures.length, channels: Object.keys(a.channels).filter((k) => a.channels[k]?.enabled) })));
      } },
    { name: "ask_agent", description: "Send a message to an agent as a customer would and get its reply. Pass conversationId to continue a conversation.", inputSchema: { type: "object", properties: { agentId: { type: "string" }, message: { type: "string" }, conversationId: { type: "string" } }, required: ["agentId", "message"] },
      run: async ({ agentId, message, conversationId }) => {
        const agent = await agentOf(agentId);
        const conv = conversationId ? await convOf(conversationId) : await startConversation(agent, "api");
        if (conv.agentId !== agent.id) throw new Error("That conversation belongs to another agent");
        const r = await reply({ agent, conv, text: String(message || "") });
        return { conversationId: conv.id, reply: r.text, waitingForHuman: r.queued };
      } },
    { name: "list_conversations", description: "List recent conversations. status: bot | open | pending | resolved | closed.", inputSchema: { type: "object", properties: { status: { type: "string" }, agentId: { type: "string" }, limit: { type: "integer" } } },
      run: async ({ status, agentId, limit = 20 }) => {
        const where: (SQL | undefined)[] = [eq(T.conversations.workspaceId, ws.id), ne(T.conversations.channel, "test"), gt(T.conversations.messageCount, 0)];
        if (status) where.push(eq(T.conversations.status, status));
        if (agentId) where.push(eq(T.conversations.agentId, agentId));
        const rows = await db().select().from(T.conversations).where(and(...where)).orderBy(desc(T.conversations.updatedAt)).limit(Math.min(Number(limit) || 20, 100));
        return rows.map((r) => summary({ ...r, messages: [] } as Conversation));
      } },
    { name: "get_conversation", description: "Read a conversation's full transcript.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
      run: async ({ id }) => { const c = await convOf(id); return { ...summary(c), notes: c.notes, messages: c.messages.map((m) => ({ role: m.role, content: m.content, at: m.at, author: m.author?.name })) }; } },
    { name: "reply_to_conversation", description: "Reply to a customer as a human teammate (pauses the AI on that conversation).", inputSchema: { type: "object", properties: { id: { type: "string" }, message: { type: "string" } }, required: ["id", "message"] },
      run: async ({ id, message }) => {
        if (!String(message || "").trim()) throw new Error("message is required");
        const c = await convOf(id);
        await staffReply(c, apiUser, String(message));
        await audit(who, "conversation.reply", id);
        return { ok: true };
      } },
    { name: "set_conversation_status", description: "Change a conversation's status: open, pending, resolved, closed, or bot (hand back to AI).", inputSchema: { type: "object", properties: { id: { type: "string" }, status: { type: "string", enum: ["open", "pending", "resolved", "closed", "bot"] } }, required: ["id", "status"] },
      run: async ({ id, status }) => {
        if (!["open", "pending", "resolved", "closed", "bot"].includes(status)) throw new Error("Invalid status");
        const c = await convOf(id);
        if (status === "bot") await handBackToAi(c); else await setStatus(c, status, apiUser.id);
        return { ok: true };
      } },
    { name: "place_call", description: "Have an agent phone a customer (Twilio). Give the number in international format and the purpose of the call.", inputSchema: { type: "object", properties: { agentId: { type: "string" }, to: { type: "string", description: "+14155550123" }, purpose: { type: "string" }, name: { type: "string" } }, required: ["agentId", "to", "purpose"] },
      run: async (a) => {
        if (!(await rateLimit(`calls:${ws.id}`, 10))) throw new Error("Rate limit: 10 calls/minute.");
        const r = await placeCall(await agentOf(a.agentId), a);
        await audit(who, "call.place", r.conversationId, { to: a.to, via: "mcp" });
        return r;
      } },
    { name: "list_promises", description: "Commitments made to customers and whether they were kept. status: open | broken | kept.", inputSchema: { type: "object", properties: { status: { type: "string" } } },
      run: ({ status }) => listPromises(ws.id, { status, limit: 100 }) },
    { name: "list_leads", description: "List captured leads (newest first).", inputSchema: { type: "object", properties: { limit: { type: "integer" } } },
      run: ({ limit = 25 }) => leadsOf(ws.id, null, Math.min(Number(limit) || 25, 200)) },
    { name: "get_analytics", description: "Workspace metrics: volume, AI resolution rate, escalations, CSAT, response times, topics.", inputSchema: { type: "object", properties: { days: { type: "integer" }, agentId: { type: "string" } } },
      run: async ({ days = 30, agentId }) => { const { byDay: _b, ...m } = await metrics(ws.id, { days: Number(days) || 30, agentId }); return m; } },
    { name: "add_knowledge", description: "Teach an agent: add a Q&A pair (question+answer) or a text document (title+text).", inputSchema: { type: "object", properties: { agentId: { type: "string" }, question: { type: "string" }, answer: { type: "string" }, title: { type: "string" }, text: { type: "string" } }, required: ["agentId"] },
      run: async ({ agentId, question, answer, title, text: body }) => {
        const a = await agentOf(agentId);
        if (await sampleLocked(ws, a)) throw new Error(SAMPLE_LOCKED);
        const s = question && answer ? await addSource(a, { type: "qa", title: String(question).slice(0, 140), question, answer })
          : body ? await addSource(a, { type: "text", title: String(title || "Note").slice(0, 140), content: String(body) }) : null;
        if (!s) throw new Error("Pass question+answer or text");
        await audit(who, "source.create", s.id, { via: "mcp" });
        return { added: s.id };
      } },
  ];
}

async function handle(msg: any, ws: Workspace, key: ApiKey) {
  const p = msg.params || {};
  switch (msg.method) {
    case "initialize":
      return { protocolVersion: VERSIONS.includes(p.protocolVersion) ? p.protocolVersion : VERSIONS[1], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "beyond", title: "Beyond", version: "1.0.0" }, instructions: `Beyond workspace "${ws.name}". Use list_agents first, then ask_agent, the inbox tools, analytics or add_knowledge.` };
    case "ping": return {};
    case "tools/list": return { tools: tools(ws, key).map(({ run: _r, ...t }) => t) };
    case "tools/call": {
      const t = tools(ws, key).find((x) => x.name === p.name);
      if (!t) throw rpcError(`Unknown tool ${p.name}`, -32602);
      try {
        const r: any = await t.run(p.arguments || {});
        return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }], structuredContent: Array.isArray(r) ? { items: r } : r, isError: false };
      } catch (e) {
        return { content: [{ type: "text", text: errMsg(e) }], isError: true };
      }
    }
    default: throw rpcError(`Method not found: ${msg.method}`, -32601);
  }
}

export function mount(router: Router) {
  router.get("/mcp", () => json({ error: "Use POST (Streamable HTTP, JSON responses)." }, 405, { allow: "POST" }));
  router.post("/mcp", async (ctx) => {
    const key = await apiKeyFromRequest(ctx.req);
    if (!key) return json({ jsonrpc: "2.0", error: { code: -32001, message: "Missing or invalid API key (Authorization: Bearer byd_…)" }, id: null }, 401, { "www-authenticate": 'Bearer realm="beyond"' });
    const ws = await getWorkspace(key.workspaceId);
    if (!ws) return json({ jsonrpc: "2.0", error: { code: -32001, message: "API key's workspace no longer exists" }, id: null }, 401);
    if (!(await rateLimit(`mcp:${key.id}`, 120))) return json({ jsonrpc: "2.0", error: { code: -32000, message: "Rate limit exceeded" }, id: null }, 429);
    let body: any;
    try { body = JSON.parse((await ctx.raw()).toString("utf8") || "null"); }
    catch { return json({ jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null }, 400); }
    const batch = Array.isArray(body) ? body : [body];
    const out: unknown[] = [];
    for (const msg of batch) {
      if (!msg || typeof msg !== "object" || msg.id === undefined) continue; // notifications need no response
      try { out.push({ jsonrpc: "2.0", id: msg.id, result: await handle(msg, ws, key) }); }
      catch (e: any) { out.push({ jsonrpc: "2.0", id: msg.id, error: { code: e?.code || -32603, message: errMsg(e) } }); }
    }
    if (!out.length) return text("", 202);
    return json(Array.isArray(body) ? out : out[0]);
  });
}
