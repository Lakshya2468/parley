import type { PageProps } from "../types";

export default function DevelopersPage({ act, base }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/developers" aria-current="page">Developers</a></li></ol></nav>
            <h1>Run your agents from your own code</h1>
            <p className="lead">A REST API, an MCP server, signed webhooks and a widget API, all with one API key.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a><a className="btn btn--card" href="/docs">Read the setup guide</a></div>
          </div>
        </div>
      </section><section className="row" id="api">
        <div className="container row-grid">
          <div className="row-text"><h2>REST API</h2><p>JSON over HTTPS at{" "}<code>/api/v1</code>. Pass{" "}<code>{'"stream": true'}</code>{" "}to chat for server-sent events.</p><div className="table-wrap"><table className="index-table"><thead><tr><th scope="col">Endpoint</th><th scope="col">Does</th></tr></thead><tbody><tr><td><code>GET /api/v1/agents</code></td><td>List agents</td></tr><tr><td><code>POST /api/v1/chat</code></td><td>Send a message, get the reply (or stream it)</td></tr><tr><td><code>GET /api/v1/conversations</code></td><td>List conversations</td></tr><tr><td><code>GET /api/v1/conversations/:id</code></td><td>Read a transcript</td></tr><tr><td><code>POST /api/v1/conversations/:id/messages</code></td><td>Reply as a person</td></tr><tr><td><code>POST /api/v1/calls</code></td><td>Place an outbound call</td></tr><tr><td><code>GET /api/v1/promises</code></td><td>List promises made to customers</td></tr><tr><td><code>GET /api/v1/leads</code></td><td>List captured leads</td></tr><tr><td><code>GET /api/v1/analytics</code></td><td>Workspace metrics</td></tr><tr><td><code>POST /api/v1/agents/:id/sources</code></td><td>Add knowledge</td></tr><tr><td><code>DELETE /api/v1/agents/:id/sources/:sid</code></td><td>Remove knowledge</td></tr></tbody></table></div></div>
          <div className="row-proof"><figure className="code"><figcaption>Terminal</figcaption><pre><code>{"curl " + base + "/api/v1/chat \\\n  -H \"Authorization: Bearer $BEYOND_API_KEY\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\"agentId\": \"agt_your_agent_id\",\n       \"message\": \"Where is order 1042?\"}'"}</code></pre></figure></div>
        </div>
      </section><section className="row" id="mcp">
        <div className="container row-grid">
          <div className="row-text"><h2>MCP server</h2><p>Point Claude, ChatGPT or any MCP client at{" "}<code>/mcp</code>. Eleven tools cover chat, the inbox, promises and knowledge.</p><div className="table-wrap"><table className="index-table"><thead><tr><th scope="col">Tool</th><th scope="col">Does</th></tr></thead><tbody><tr><td><code>list_agents</code></td><td>The agents in the workspace</td></tr><tr><td><code>ask_agent</code></td><td>Chat with an agent as a customer would</td></tr><tr><td><code>list_conversations</code></td><td>Recent conversations by status</td></tr><tr><td><code>get_conversation</code></td><td>A full transcript</td></tr><tr><td><code>reply_to_conversation</code></td><td>Reply as a teammate</td></tr><tr><td><code>set_conversation_status</code></td><td>Resolve, close or hand back to AI</td></tr><tr><td><code>place_call</code></td><td>Phone a customer</td></tr><tr><td><code>list_promises</code></td><td>What customers were told, and by when</td></tr><tr><td><code>list_leads</code></td><td>Captured leads</td></tr><tr><td><code>get_analytics</code></td><td>Volume, resolution, CSAT, topics</td></tr><tr><td><code>add_knowledge</code></td><td>Teach an agent a Q&amp;A or a document</td></tr></tbody></table></div></div>
          <div className="row-proof"><figure className="code"><figcaption>MCP client config</figcaption><pre><code>{"{\n  \"mcpServers\": {\n    \"beyond\": {\n      \"url\": \"" + base + "/mcp\",\n      \"headers\": { \"Authorization\": \"Bearer YOUR_API_KEY\" }\n    }\n  }\n}"}</code></pre></figure></div>
        </div>
      </section><section className="row" id="webhooks">
        <div className="container row-grid">
          <div className="row-text"><h2>Webhooks</h2><p>Subscribe an HTTPS endpoint to any of eleven events. Every delivery carries an{" "}<code>x-beyond-signature</code>{" "}header so you can verify it came from Beyond.</p><div className="table-wrap"><table className="index-table"><thead><tr><th scope="col">Event</th><th scope="col">When</th></tr></thead><tbody><tr><td><code>conversation.created</code></td><td>A visitor started a conversation</td></tr><tr><td><code>message.created</code></td><td>A message was added</td></tr><tr><td><code>conversation.escalated</code></td><td>Handed to a human</td></tr><tr><td><code>conversation.resolved</code></td><td>Resolved</td></tr><tr><td><code>lead.created</code></td><td>A lead was captured</td></tr><tr><td><code>csat.submitted</code></td><td>A visitor rated a conversation</td></tr><tr><td><code>action.executed</code></td><td>An agent action ran</td></tr><tr><td><code>promise.created</code></td><td>Someone promised a customer something</td></tr><tr><td><code>promise.kept</code></td><td>A promise was kept</td></tr><tr><td><code>promise.broken</code></td><td>A promise passed its deadline</td></tr><tr><td><code>meeting.booked</code></td><td>A meeting was booked, moved or cancelled</td></tr></tbody></table></div></div>
          <div className="row-proof"><figure className="code"><figcaption>Event payload</figcaption><pre><code>{"{\n  \"id\": \"evt_…\",\n  \"type\": \"conversation.escalated\",\n  \"createdAt\": \"2026-12-03T09:42:00.000Z\",\n  \"data\": { … }\n}"}</code></pre></figure></div>
        </div>
      </section><section className="row" id="widget">
        <div className="container row-grid">
          <div className="row-text"><h2>Widget API</h2><p>Open the chat from your own buttons, and tell the agent who is signed in so it can act on their account.</p></div>
          <div className="row-proof"><figure className="code"><figcaption>Your page</figcaption><pre><code>{"Beyond.open();\nBeyond.close();\nBeyond.toggle();\n\n// Signed on your server with the agent's identity secret\nBeyond.identify({ userId, email, name, hash });"}</code></pre></figure></div>
        </div>
      </section><section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Good questions</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>Can I stream replies?</h3></summary><div className="qa-answer"><p>Yes. Send{" "}<code>{'"stream": true'}</code>{" "}to{" "}<code>/api/v1/chat</code>{" "}and the reply arrives as server-sent events, word by word.</p></div></details><details className="qa-item"><summary><h3>How do I authenticate with the Beyond API?</h3></summary><div className="qa-answer"><p>Create an API key under Settings, then API and MCP, and send it as{" "}<code>Authorization: Bearer &lt;key&gt;</code>. Each key is limited to 120 requests a minute.</p></div></details><details className="qa-item"><summary><h3>Can Claude or ChatGPT use my Beyond agents?</h3></summary><div className="qa-answer"><p>Yes. Beyond runs an MCP server at{" "}<code>/mcp</code>. Add it to any MCP client with an API key and it can chat with your agents, read the inbox and add knowledge.</p></div></details></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Get an API key in a minute.</h2>
          <div className="close-act"><p>Keys live under Settings, then API and MCP.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
