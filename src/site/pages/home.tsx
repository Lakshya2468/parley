import { BrandIcon } from "@/components/brand-icons";
import { ICON, Mark } from "../chrome";
import { Shot } from "../shot";
import type { PageProps } from "../types";

const LEFT = ["whatsapp", "instagram", "messenger", "slack", "telegram", "voice"], RIGHT = ["google_calendar", "google_meet", "shopify", "stripe", "hubspot", "zendesk"];
const QUESTIONS: [string, string][] = [
  ["What is Beyond?", "Beyond is an AI customer-support agent. You train it on your own content, and it answers customers on your website and messaging channels, takes actions such as refunds and bookings, and hands the conversation to your team when it should."],
  ["What are Promises?", "When the agent or a teammate tells a customer something will happen by a certain time, Beyond writes it down with its deadline, reminds the owner before it is due, and shows your team anything that slipped. It works on every channel and needs no setup."],
  ["Does the agent make things up?", "With strict knowledge on, it answers only from the content you gave it and says when it does not know. Every answer lists the sources it used."],
  ["What happens when it cannot help?", "It hands the conversation to a person. The chat lands in Beyond’s inbox, or as a ticket in Zendesk, Freshdesk, HubSpot or six other helpdesks, with the whole transcript attached."],
  ["Which AI models does Beyond use?", "Each agent runs on Google Gemini or Anthropic Claude. You pick the model per agent."],
  ["What is a message credit?", "One reply written by the agent uses one credit. Test runs in the dashboard do not use credits."],
];

export default function HomePage({ act, base, user }: PageProps) {
  return (
    <>
      <section className="stage">
        <div className="stage-copy">
          <h1>Support that keeps its word</h1>
          <p className="lead">Beyond answers your customers on every channel, gets the job done, and makes sure every promise made to them is kept.</p>
          <div className="actions">
            <a className="btn btn--ink" href={act.href}>{act.label}</a>{" "}<button className="btn btn--card" type="button" id="tryLive" data-ask-agent="">Ask our agent</button>
          </div>
          <p className="terms">{user ? "You’re signed in. Your agents are in the dashboard." : "Free plan: 100 message credits a month."}</p>
          <p className="terms" data-agent-status="" aria-live="polite" />
        </div>
        <div className="film-band">
          <div className="film" data-film="">
            <video poster="/site/film/poster.webp" preload="none" playsInline controls aria-label="Beyond in two and a half minutes: a tour of the working product">
              <source src="/site/film/beyond.mp4" type="video/mp4" />
              <track kind="captions" src="/site/film/beyond.vtt" srcLang="en" label="English" />
            </video>
            <button className="film-play" type="button" data-film-play=""><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M7 4.500v15l12.500-7.500z" /></svg>Watch the film</button>
          </div>
        </div>
      </section>

      <section className="hub-sec" aria-label="Works with">
        <div className="hub">
          <div className="hub-side">{LEFT.map((n) => <BrandIcon key={n} name={n} className="hub-ic" />)}</div>
          <span className="hub-mark"><Mark size={52} /></span>
          <div className="hub-side">{RIGHT.map((n) => <BrandIcon key={n} name={n} className="hub-ic" />)}</div>
        </div>
        <p>Nine channels, nine helpdesks, and the tools you already run. <a href="/integrations">See every integration</a></p>
      </section>

      <section className="duo" id="how">
        <article className="duo-card duo-wide">
          <div className="duo-text"><h2>Answers from what you already wrote</h2><p>Give it your policies, PDFs, website or Notion. It cites the source on every reply, and says so when it doesn’t know.</p><a href="/product/knowledge">How knowledge works</a></div>
          <div className="duo-ui"><Shot name="knowledge" alt="The Knowledge tab, with question and answer pairs and policy text for a sample kitchen shop" /></div>
        </article>
        <article className="duo-card">
          <div className="duo-text"><h2>Books the meeting, link included</h2><p>It checks your Google Calendar, offers real open times, and sends the invitation with a Google Meet link.</p><a href="/product/actions">See what it can do</a></div>
          <div className="duo-ui"><Shot name="calendar" alt="Google Calendar settings: account, calendar, meeting length, notice period and Google Meet" /></div>
        </article>
        <article className="duo-card">
          <div className="duo-text"><h2>One inbox for every channel</h2><p>WhatsApp, Instagram, email and calls land together. Reply yourself and the AI steps back.</p><a href="/product/helpdesk">Tour the helpdesk</a></div>
          <div className="duo-ui"><Shot name="inbox" alt="The inbox: a WhatsApp conversation about a refund, with the promise to the customer pinned on top" /></div>
        </article>
      </section>

      <section className="vow board" aria-labelledby="vow-h">
        <div className="vow-text" data-switch="">
          <h2 id="vow-h">Promises: nothing you tell a customer gets forgotten</h2>
          <p className="lead">“I’ll refund you by tomorrow.” In most tools that sentence disappears into the thread. Beyond hears it and holds everyone to it, AI included.</p>
          <div className="vow-steps" role="tablist" aria-label="How Promises works" aria-orientation="vertical">
            <button type="button" role="tab" id="t-hear" aria-controls="p-hear" aria-selected="true"><b>It hears the promise</b><span>What was said, who owns it and when it’s due, picked up from the reply itself.</span></button>
            <button type="button" role="tab" id="t-remind" aria-controls="p-remind" aria-selected="false" tabIndex={-1}><b>It reminds the owner</b><span>Before the deadline, by email or Slack. Anything late goes to the top of the list.</span></button>
            <button type="button" role="tab" id="t-show" aria-controls="p-show" aria-selected="false" tabIndex={-1}><b>The customer sees it through</b><span>A small “due by” note in the chat, ticked off when it’s done.</span></button>
          </div>
          <a href="/product/promises">More about Promises</a>
        </div>
        <div className="vow-stage">
          <div role="tabpanel" id="p-hear" aria-labelledby="t-hear"><Shot name="promise-heard" alt="A teammate’s reply in the inbox, with the promise to refund $148 pinned above the conversation" width="(min-width: 60rem) 50vw, 100vw" /></div>
          <div role="tabpanel" id="p-remind" aria-labelledby="t-remind"><Shot name="promise-list" alt="The Promises page: open promises with owners, deadlines and a kept-on-time score" width="(min-width: 60rem) 50vw, 100vw" /></div>
          <div role="tabpanel" id="p-show" aria-labelledby="t-show"><Shot name="promise-seen" alt="The customer’s chat, with a note under the teammate’s reply showing when it will be done" width="(min-width: 60rem) 50vw, 100vw" /></div>
        </div>
      </section>

      <section className="trio">
        <h2>Live this afternoon</h2>
        <ol>
          <li><h3>Teach it</h3><p>Paste a policy or point it at your help centre. Then ask it anything in the playground.</p></li>
          <li><h3>Connect it</h3><p>Sign in with Facebook, Google or Slack and pick an account. No tokens to copy.</p></li>
          <li><h3>Test it, then switch it on</h3><p>Simulated customers try to trip it up before a real one can. Every change can be rolled back.</p></li>
        </ol>
        <Shot name="integrations" alt="The Integrations page, with WhatsApp, Instagram, Messenger, Slack and Google Calendar connected" width="96vw" />
      </section>

      <section className="switch-sec" id="embed">
        <div className="container switch-grid">
          <div>
            <h2>One line on your site</h2>
            <p className="lead">Or call the same agent from your code, or from Claude and ChatGPT over MCP.</p>
          </div>
          <div data-switch="">
            <div className="seg" role="tablist" aria-label="Ways to connect">
              <button type="button" role="tab" id="t-web" aria-controls="p-web" aria-selected="true">Website</button>{" "}<button type="button" role="tab" id="t-api" aria-controls="p-api" aria-selected="false" tabIndex={-1}>REST API</button>{" "}<button type="button" role="tab" id="t-mcp" aria-controls="p-mcp" aria-selected="false" tabIndex={-1}>MCP</button>
            </div>
            <div className="panels">
              <div role="tabpanel" id="p-web" aria-labelledby="t-web" tabIndex={0}><figure className="code"><figcaption>index.html, before &lt;/body&gt;</figcaption><pre><code>{"<script src=\"" + base + "/embed.js\"\n        data-agent=\"agt_your_agent_id\" defer></script>"}</code></pre></figure></div>
              <div role="tabpanel" id="p-api" aria-labelledby="t-api" tabIndex={0}><figure className="code"><figcaption>Terminal</figcaption><pre><code>{"curl " + base + "/api/v1/chat \\\n  -H \"Authorization: Bearer $BEYOND_API_KEY\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\"agentId\": \"agt_your_agent_id\", \"message\": \"Where is order 1042?\"}'"}</code></pre></figure></div>
              <div role="tabpanel" id="p-mcp" aria-labelledby="t-mcp" tabIndex={0}><figure className="code"><figcaption>MCP client config</figcaption><pre><code>{"{\n  \"mcpServers\": {\n    \"beyond\": {\n      \"url\": \"" + base + "/mcp\",\n      \"headers\": { \"Authorization\": \"Bearer YOUR_API_KEY\" }\n    }\n  }\n}"}</code></pre></figure></div>
            </div>
          </div>
        </div>
      </section>

      <section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Good questions</h2>
          <div className="qa-list">{QUESTIONS.map(([q, a]) => <details className="qa-item" key={q}><summary><h3>{q}</h3></summary><div className="qa-answer"><p>{a}</p></div></details>)}</div>
        </div>
      </section>

      <section className="close board">
        <div className="container close-grid">
          <h2>Make a promise you can keep.</h2>
          <div className="close-act"><p>Start free with one agent and every channel. <a href="/pricing">Compare plans</a></p><a className="btn btn--paper" href={act.href}>{act.label}{ICON.arrow}</a></div>
        </div>
      </section>
    </>
  );
}
