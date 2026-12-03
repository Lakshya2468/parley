import { opener, row, code, close, questions, faqSchema } from "../parts.js";

const table = (cols, rows) => `<div class="table-wrap"><table class="index-table"><thead><tr>${cols.map((c) => `<th scope="col">${c}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => i === 0 ? `<td><code>${c}</code></td>` : `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

const API = [
  ["GET /api/v1/agents", "List agents"], ["POST /api/v1/chat", "Send a message, get the reply (or stream it)"],
  ["GET /api/v1/conversations", "List conversations"], ["GET /api/v1/conversations/:id", "Read a transcript"],
  ["POST /api/v1/conversations/:id/messages", "Reply as a person"], ["POST /api/v1/calls", "Place an outbound call"],
  ["GET /api/v1/leads", "List captured leads"], ["GET /api/v1/analytics", "Workspace metrics"],
  ["POST /api/v1/agents/:id/sources", "Add knowledge"], ["DELETE /api/v1/agents/:id/sources/:sid", "Remove knowledge"],
];
const MCP = [["list_agents", "The agents in the workspace"], ["ask_agent", "Chat with an agent as a customer would"], ["list_conversations", "Recent conversations by status"], ["get_conversation", "A full transcript"], ["reply_to_conversation", "Reply as a teammate"], ["set_conversation_status", "Resolve, close or hand back to AI"], ["place_call", "Phone a customer"], ["list_leads", "Captured leads"], ["get_analytics", "Volume, resolution, CSAT, topics"], ["add_knowledge", "Teach an agent a Q&A or a document"]];
const HOOKS = [["conversation.created", "A visitor started a conversation"], ["message.created", "A message was added"], ["conversation.escalated", "Handed to a human"], ["conversation.resolved", "Resolved"], ["lead.created", "A lead was captured"], ["csat.submitted", "A visitor rated a conversation"], ["action.executed", "An agent action ran"]];

const FAQ = [
  ["Can I stream replies?", "Yes. Send <code>\"stream\": true</code> to <code>/api/v1/chat</code> and the reply arrives as server-sent events, word by word."],
  ["How do I authenticate with the Parley API?", "Create an API key under Settings, then API and MCP, and send it as <code>Authorization: Bearer &lt;key&gt;</code>. Each key is limited to 120 requests a minute."],
  ["Can Claude or ChatGPT use my Parley agents?", "Yes. Parley runs an MCP server at <code>/mcp</code>. Add it to any MCP client with an API key and it can chat with your agents, read the inbox and add knowledge."],
];

export const developers = {
  path: "/developers", slug: "developers", section: "developers", group: "Developers", crumbs: [], mono: true,
  title: "Developers",
  description: "Build on Parley: a REST API for chat, conversations, leads and analytics; an MCP server for Claude and ChatGPT; signed webhooks; and a widget JavaScript API.",
  render(state, { base }) {
    const body = opener(this, state, {
      title: "Run your agents from your own code",
      lede: "A REST API, an MCP server, signed webhooks and a widget API, all with one API key.",
      secondary: `<a class="btn btn--card" href="/docs">Read the setup guide</a>`,
    })
    + row({ id: "api", title: "REST API", body: `<p>JSON over HTTPS at <code>/api/v1</code>. Pass <code>"stream": true</code> to chat for server-sent events.</p>${table(["Endpoint", "Does"], API)}`, proof: code("Terminal", `curl ${base}/api/v1/chat \\\n  -H "Authorization: Bearer $PARLEY_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"agentId": "agt_your_agent_id",\n       "message": "Where is order 1042?"}'`) })
    + row({ id: "mcp", title: "MCP server", body: `<p>Point Claude, ChatGPT or any MCP client at <code>/mcp</code>. Ten tools cover chat, the inbox and knowledge.</p>${table(["Tool", "Does"], MCP)}`, proof: code("MCP client config", `{\n  "mcpServers": {\n    "parley": {\n      "url": "${base}/mcp",\n      "headers": { "Authorization": "Bearer YOUR_API_KEY" }\n    }\n  }\n}`) })
    + row({ id: "webhooks", title: "Webhooks", body: `<p>Subscribe an HTTPS endpoint to any of seven events. Every delivery carries an <code>x-parley-signature</code> header so you can verify it came from Parley.</p>${table(["Event", "When"], HOOKS)}`, proof: code("Event payload", `{\n  "id": "evt_…",\n  "type": "conversation.escalated",\n  "createdAt": "2026-12-03T09:42:00.000Z",\n  "data": { … }\n}`) })
    + row({ id: "widget", title: "Widget API", body: `<p>Open the chat from your own buttons, and tell the agent who is signed in so it can act on their account.</p>`, proof: code("Your page", `Parley.open();\nParley.close();\nParley.toggle();\n\n// Signed on your server with the agent's identity secret\nParley.identify({ userId, email, name, hash });`) })
    + questions(FAQ) + close(state, { title: "Get an API key in a minute.", line: "Keys live under Settings, then API and MCP." });
    return { body, schema: [faqSchema(FAQ)] };
  },
};
