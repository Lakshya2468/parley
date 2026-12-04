// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function HomePage({ act, base, user }: PageProps) {
  return (
    <>
      <section className="hero">
        <div className="container hero-grid">
          <div className="hero-text">
            <h1>Answers customers. Then finishes the job.</h1>
            <p className="lead">An AI support agent trained on your docs, live on every channel.</p>
            <div className="actions">
              <a className="btn btn--ink" href={act.href}>{act.label}</a>{" "}<button className="btn btn--card" type="button" id="tryLive" data-ask-agent="">Ask our agent</button>
            </div>
            <p className="terms">{user ? "You’re signed in. Your agents are in the dashboard." : "Free plan: 100 message credits a month."}</p>
            <p className="terms" data-agent-status="" aria-live="polite" />
          </div>
          <div className="desk-scene desk" aria-label="Parley at work: a chat widget, a refund procedure and a confirmed return" role="img">
            <figure className="shot stock sheet-back" data-slot="steps" data-kind="product" data-alt="The return and refund procedure: its trigger and six numbered steps with limits">
              <img src="/site/img/steps-700.webp" srcSet="/site/img/steps-700.webp 700w, /site/img/steps-1200.webp 1200w" sizes="(min-width: 60rem) 40vw, 70vw" width="1200" height="363" alt="The return and refund procedure: its trigger and six numbered steps with limits" loading="lazy" decoding="async" />
            </figure>
            <figure className="shot stock sheet-front" data-slot="widget" data-kind="product" data-alt="The chat widget for a sample kitchen shop with three suggested questions">
              <img src="/site/img/widget-480.webp" srcSet="/site/img/widget-480.webp 480w, /site/img/widget-800.webp 800w" sizes="(min-width: 60rem) 22vw, 40vw" width="800" height="1218" alt="The chat widget for a sample kitchen shop with three suggested questions" fetchPriority="high" />
            </figure>
            <div className="index-card stock" aria-hidden="true">
              <p className="card-head">Return, order 1042</p>
              <p>Blue enamel pan, unused.</p>
              <p>The customer read the summary and said yes.</p>
              <span className="pressed">Confirmed</span>
            </div>
          </div>
        </div>
      </section>
      <section className="run" id="how">
        <div className="container">
          <div className="run-head">
            <h2>From pasted policy to finished refund</h2>
            <p className="lead">Four tabs in the dashboard, in the order you set them up.</p>
          </div>
          <div className="run-grid">
            <ol className="run-steps"><li className="run-step" data-run-step=""><h3>Teach it what you know</h3><p>Paste policies, upload PDFs, crawl your site or write exact answers. Every reply cites the source it used.</p><figure className="shot stock run-shot" data-slot="knowledge" data-kind="product" data-alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on">
                  <img src="/site/img/knowledge-900.webp" srcSet="/site/img/knowledge-900.webp 900w, /site/img/knowledge-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="956" alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on" loading="lazy" decoding="async" />
                </figure></li><li className="run-step" data-run-step=""><h3>Brief it like a new hire</h3><p>Procedures are numbered steps with limits: refunds, identity checks, plan changes. The agent follows them in order.</p><figure className="shot stock run-shot" data-slot="procedures" data-kind="product" data-alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits">
                  <img src="/site/img/procedures-900.webp" srcSet="/site/img/procedures-900.webp 900w, /site/img/procedures-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="667" alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits" loading="lazy" decoding="async" />
                </figure></li><li className="run-step" data-run-step=""><h3>Let it act, after a yes</h3><p>Order lookups, refunds, bookings, your own API. Anything risky waits for the customer to confirm.</p><figure className="shot stock run-shot" data-slot="actions" data-kind="product" data-alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it">
                  <img src="/site/img/actions-900.webp" srcSet="/site/img/actions-900.webp 900w, /site/img/actions-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="755" alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it" loading="lazy" decoding="async" />
                </figure></li><li className="run-step" data-run-step=""><h3>Put it where customers write</h3><p>Switch on a channel and paste one credential. Handoffs from every channel land in one inbox.</p><figure className="shot stock run-shot" data-slot="channels" data-kind="product" data-alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup">
                  <img src="/site/img/channels-900.webp" srcSet="/site/img/channels-900.webp 900w, /site/img/channels-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="558" alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup" loading="lazy" decoding="async" />
                </figure></li></ol>
            <div className="run-stage" data-run-stage="" aria-hidden="true">
              <figure className="shot stock " data-slot="knowledge" data-kind="product" data-alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on">
                <img src="/site/img/knowledge-900.webp" srcSet="/site/img/knowledge-900.webp 900w, /site/img/knowledge-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="956" alt="The Knowledge tab: Q&A pairs and policy text for a sample kitchen shop, each source switched on" loading="lazy" decoding="async" />
              </figure><figure className="shot stock " data-slot="procedures" data-kind="product" data-alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits">
                <img src="/site/img/procedures-900.webp" srcSet="/site/img/procedures-900.webp 900w, /site/img/procedures-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="667" alt="The Procedures tab: the return and refund procedure written as numbered steps with its limits" loading="lazy" decoding="async" />
              </figure><figure className="shot stock " data-slot="actions" data-kind="product" data-alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it">
                <img src="/site/img/actions-900.webp" srcSet="/site/img/actions-900.webp 900w, /site/img/actions-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="755" alt="The Actions tab: hand off to a human and collect leads, each with a plain description of when to use it" loading="lazy" decoding="async" />
              </figure><figure className="shot stock " data-slot="channels" data-kind="product" data-alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup">
                <img src="/site/img/channels-900.webp" srcSet="/site/img/channels-900.webp 900w, /site/img/channels-1600.webp 1600w" sizes="(min-width: 60rem) 58vw, 100vw" width="1600" height="558" alt="The Channels tab: Slack, WhatsApp, Messenger, Instagram, Telegram and email cards, each with its setup" loading="lazy" decoding="async" />
              </figure>
            </div>
          </div>
        </div>
      </section>
      <section className="index" id="features">
        <div className="container">
          <div className="index-head">
            <h2>Nine places it already answers</h2>
            <p className="lead">One agent and one inbox, whichever channel the customer picks.{" "}<a href="/channels">See every channel</a></p>
          </div>
          <div className="table-wrap">
            <table className="index-table"><thead><tr><th scope="col">Channel</th><th scope="col">What it does</th><th scope="col">What you connect</th></tr></thead><tbody><tr><td>Website</td><td>Chat bubble, inline chat or a share link</td><td>One script tag</td></tr><tr><td>WhatsApp</td><td>Replies to customer messages</td><td>A Meta app</td></tr><tr><td>Messenger</td><td>Answers your Facebook Page</td><td>A Page token</td></tr><tr><td>Instagram</td><td>Answers direct messages</td><td>A professional account</td></tr><tr><td>Slack</td><td>DMs and mentions, in threads</td><td>A Slack app</td></tr><tr><td>Telegram</td><td>Runs your bot</td><td>A BotFather token</td></tr><tr><td>Email</td><td>Replies in the same thread</td><td>IMAP and SMTP, or a webhook</td></tr><tr><td>Phone</td><td>Takes calls, transfers to a person</td><td>A Twilio number</td></tr><tr><td>SMS</td><td>Answers texts</td><td>The same Twilio number</td></tr></tbody></table>
          </div>
        </div>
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
              <div role="tabpanel" id="p-api" aria-labelledby="t-api" tabIndex={0}><figure className="code"><figcaption>Terminal</figcaption><pre><code>{"curl " + base + "/api/v1/chat \\\n  -H \"Authorization: Bearer $PARLEY_API_KEY\" \\\n  -H \"Content-Type: application/json\" \\\n  -d '{\"agentId\": \"agt_your_agent_id\", \"message\": \"Where is order 1042?\"}'"}</code></pre></figure></div>
              <div role="tabpanel" id="p-mcp" aria-labelledby="t-mcp" tabIndex={0}><figure className="code"><figcaption>MCP client config</figcaption><pre><code>{"{\n  \"mcpServers\": {\n    \"parley\": {\n      \"url\": \"" + base + "/mcp\",\n      \"headers\": { \"Authorization\": \"Bearer YOUR_API_KEY\" }\n    }\n  }\n}"}</code></pre></figure></div>
            </div>
          </div>
        </div>
      </section>
      <section className="price-band board" aria-labelledby="price-h">
        <div className="container price-grid">
          <div>
            <p className="price-figure"><b>$0</b><span>a month</span></p>
            <h2 id="price-h">Start on the free plan. Upgrade when the agent earns it.</h2>
          </div>
          <div>
            <ul className="price-list"><li><span>Message credits a month</span><span>100</span></li><li><span>Agents</span><span>1</span></li><li><span>Team seats</span><span>1</span></li></ul>
            <div className="price-act"><a className="btn btn--paper" href={act.href}>{act.label}</a><a href="/pricing">Compare every plan</a></div>
          </div>
        </div>
      </section>
      <section className="qa" id="questions">
        <div className="container qa-grid">
          <h2>Before you spend a credit</h2>
          <div className="qa-list"><details className="qa-item"><summary><h3>What is Parley?</h3></summary><div className="qa-answer"><p>Parley is an AI customer-support agent. You train it on your own content, and it answers customers on your website and messaging channels, takes actions such as refunds and bookings, and hands the conversation to your team when it should.</p></div></details><details className="qa-item"><summary><h3>Does the agent make things up?</h3></summary><div className="qa-answer"><p>With strict knowledge on, it answers only from the content you gave it and says when it does not know. Every answer lists the sources it used.</p></div></details><details className="qa-item"><summary><h3>What happens when it cannot help?</h3></summary><div className="qa-answer"><p>It hands the conversation to a person. The chat lands in Parley’s inbox, or as a ticket in Zendesk, Freshdesk, HubSpot or six other helpdesks, with the whole transcript attached.</p></div></details><details className="qa-item"><summary><h3>Which AI models does Parley use?</h3></summary><div className="qa-answer"><p>Each agent runs on Google Gemini or Anthropic Claude. You pick the model per agent.</p></div></details><details className="qa-item"><summary><h3>What is a message credit?</h3></summary><div className="qa-answer"><p>One reply written by the agent uses one credit. Test runs in the dashboard do not use credits.</p></div></details></div>
        </div>
      </section>
      <section className="close board">
        <div className="container close-grid">
          <h2>Stop answering the same question twice.</h2>
          <div className="close-act"><p>Setup takes about ten minutes, and the free plan needs no sales call.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
