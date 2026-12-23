"use client";
// Backstage: the operator AI (Ask) and the suggestions it drafts for review.
import { useEffect, useRef, useState } from "react";
import { ago, api, markdown, stream } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { confirmDialog, fail, toast } from "./ui";

type Turn = { role: "user" | "assistant"; content: string; tools: string[]; live?: boolean };
const thread: Turn[] = []; // kept for the session
const PROMPTS = ["Why are customers being handed to humans this week?", "What are the top 5 things customers asked about, and how well did we answer?", "Find questions the agent couldn't answer and propose Q&As to fix them.", "Is there a recurring task that should become a procedure?"];
const TOOL_LABEL: Record<string, string> = { list_agents: "Looking at agents", get_metrics: "Reading metrics", search_conversations: "Searching conversations", read_conversation: "Reading a conversation", list_knowledge_gaps: "Finding knowledge gaps", read_agent_config: "Reading agent setup", propose_change: "Drafting a suggestion" };
const toolLine = (tools: string[]) => tools.map((t) => TOOL_LABEL[t] || t).join(" · ");

export function Backstage() {
  const [tab, setTab] = useState<"ask" | "sug">("ask");
  return (
    <>
      <header className="top">
        <div className="top-row"><h1 className="display">Backstage</h1><span className="hint m-0">Your AI analyst: it reads every conversation and proposes improvements you review.</span></div>
        <nav className="tabs">
          {/* In-page tabs: the links only switch the view below. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={`tab ${tab === "ask" ? "active" : ""}`} href="/app/backstage" id="tAsk" onClick={(e) => { e.preventDefault(); setTab("ask"); }}>Ask</a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={`tab ${tab === "sug" ? "active" : ""}`} href="/app/backstage" id="tSug" onClick={(e) => { e.preventDefault(); setTab("sug"); }}>Suggestions</a>
        </nav>
      </header>
      <section className="page" id="bs">{tab === "ask" ? <Chat /> : <Suggestions />}</section>
    </>
  );
}

function Bubble({ m }: { m: Turn }) {
  if (m.live && !m.content) {
    return <div className="bs-msg assistant"><span className="typing"><i /><i /><i /></span><div className="bs-tools" id="tl">{m.tools.length ? TOOL_LABEL[m.tools[m.tools.length - 1]] || m.tools[m.tools.length - 1] : ""}</div></div>;
  }
  return (
    <div className={`bs-msg ${m.role}`}>
      {m.role === "user" ? m.content : <span dangerouslySetInnerHTML={{ __html: markdown(m.content) }} />}
      {m.tools.length ? <div className="bs-tools">{toolLine(m.tools)}</div> : null}
    </div>
  );
}

function Chat() {
  const { me, refreshBadges } = useDash();
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const rerender = () => setTick((n) => n + 1);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; });

  if (!me.ai.live) return <div className="card card-pad note-warn">Backstage needs an AI provider. Add a Gemini or Claude key to the server environment (<code>GEMINI_API_KEY</code> or <code>ANTHROPIC_API_KEY</code>) and restart.</div>;

  const send = async (text: string) => {
    if (!text || busy) return;
    setBusy(true); setQ("");
    thread.push({ role: "user", content: text, tools: [] });
    const reply: Turn = { role: "assistant", content: "", tools: [], live: true };
    thread.push(reply);
    rerender();
    try {
      await stream("/api/backstage/chat", { messages: thread.slice(0, -1).map(({ role, content }) => ({ role, content })) }, (ev, d) => {
        if (ev === "tool") { reply.tools.push(d.name); rerender(); }
        if (ev === "delta") { reply.content += d.text; rerender(); }
        if (ev === "error") throw new Error(d.message);
      });
      if (reply.tools.includes("propose_change")) { refreshBadges(); toast("New suggestion ready to review"); }
    } catch (e) { reply.content ||= `_Couldn't finish: ${(e as Error).message}_`; fail(e); }
    reply.live = false;
    setBusy(false);
    rerender();
  };

  return (
    <div className="bs-chat">
      <div className="bs-log" id="log" ref={log}>
        {thread.length ? thread.map((m, i) => <Bubble key={i} m={m} />) : (
          <div className="bs-empty">
            <div className="bs-spark">✦</div>
            <h2 className="display">Ask anything about your customers</h2>
            <div className="bs-prompts">{PROMPTS.map((p) => <button key={p} className="starter" onClick={() => send(p)}>{p}</button>)}</div>
          </div>
        )}
      </div>
      <form className="bs-composer" id="f" onSubmit={(e) => { e.preventDefault(); send(q.trim()); }}>
        <textarea className="textarea" id="q" rows={2} placeholder="Ask in plain English…" value={q} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(q.trim()); } }} />
        <button className="btn accent" id="go" disabled={busy}>Ask</button>
      </form>
    </div>
  );
}

function Suggestions() {
  const { agents, can, refreshBadges } = useDash();
  const { data, error, reload } = useLoad(() => api<any[]>("GET", "/api/suggestions"), []);
  const [busy, setBusy] = useState<string | null>(null);
  if (error) return <PageError message={error} />;
  if (!data) return null;
  const pending = data.filter((s) => s.status === "pending");
  const done = data.filter((s) => s.status !== "pending").slice(0, 20);
  const agentName = (id: string) => agents.find((a) => a.id === id)?.name || "Agent";

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try { await fn(); } catch (e) { fail(e); }
    setBusy(null);
  };
  const audit = () => act("audit", async () => {
    const r = await api("POST", "/api/backstage/audit");
    toast(r.suggestions ? `${r.suggestions} new suggestion(s)` : "No new suggestions: not enough unanswered questions this week");
    await reload(); refreshBadges();
  });
  const label = (key: string, text: string) => (busy === key ? <span className="spin" /> : text);

  return (
    <>
      <div className="row mb-3.5">
        <p className="sub m-0 flex-1">Nothing changes until you approve it. Test a suggestion against the agent&apos;s test suite first, and every applied change can be rolled back from the agent&apos;s Versions tab.</p>
        {can("agents.manage") ? <button className="btn sm" id="auditNow" disabled={busy === "audit"} onClick={audit}>{busy === "audit" ? <><span className="spin" /> Auditing…</> : "Run an audit now"}</button> : null}
      </div>
      <div className="stack">
        {pending.length ? pending.map((s) => (
          <div key={s.id} className="card card-pad sug" data-id={s.id}>
            <div className="row">
              <span className="pill">{s.kind === "qa" ? "Q&A" : s.kind}</span>
              <b className="flex-1">{s.title}</b>
              <span className="hint m-0">{agentName(s.agentId)} · {s.source === "audit" ? "scheduled audit" : "Backstage"} · {ago(s.createdAt)}</span>
            </div>
            <p className="hint">{s.rationale}</p>
            {s.kind === "qa" ? (
              <div className="sug-body"><div><span className="eyebrow">Question</span>{s.payload.question}</div><div><span className="eyebrow">Answer</span>{s.payload.answer}</div></div>
            ) : s.kind === "procedure" ? (
              <div className="sug-body"><div><span className="eyebrow">Procedure</span><b>{s.payload.name}</b> · when {s.payload.trigger}</div><pre className="preview-text">{s.payload.steps}</pre></div>
            ) : (
              <div className="sug-body"><span className="eyebrow">New instructions</span><pre className="preview-text">{s.payload.instructions}</pre></div>
            )}
            {s.test ? (
              <div className="sug-test">
                Tests: <b>{s.test.before.passed}/{s.test.before.total}</b> now → <b>{s.test.after.passed}/{s.test.after.total}</b> with this change
                {s.test.after.passed < s.test.before.passed ? <span className="error"> · makes things worse</span> : null}
              </div>
            ) : null}
            {can("agents.manage") ? (
              <div className="row mt-3">
                <span className="spacer" />
                <button className="btn ghost sm" data-reject disabled={!!busy} onClick={() => act(`r${s.id}`, async () => { await api("POST", `/api/suggestions/${s.id}/reject`); await reload(); refreshBadges(); })}>{label(`r${s.id}`, "Dismiss")}</button>
                <button className="btn sm" data-test disabled={!!busy} onClick={() => act(`t${s.id}`, async () => { await api("POST", `/api/suggestions/${s.id}/test`); toast("Tested against the suite"); await reload(); })}>{label(`t${s.id}`, "Test it")}</button>
                <button className="btn primary sm" data-apply disabled={!!busy} onClick={() => act(`a${s.id}`, async () => {
                  if (!(await confirmDialog("Apply this change?", "It goes live immediately. You can roll back from the agent's Versions tab.", "Apply", "primary"))) return;
                  await api("POST", `/api/suggestions/${s.id}/apply`); toast("Applied"); await reload(); refreshBadges();
                })}>{label(`a${s.id}`, "Approve & apply")}</button>
              </div>
            ) : null}
          </div>
        )) : <div className="card"><div className="empty">No pending suggestions. Ask Backstage to look for improvements, or run an audit.</div></div>}
      </div>
      {done.length ? (
        <>
          <h2 className="section-title mt-6.5">History</h2>
          <div className="card">
            {done.map((s) => (
              <div key={s.id} className="source">
                <div className="grow"><div className="t">{s.title}</div><div className="d">{agentName(s.agentId)} · {ago(s.appliedAt || s.rejectedAt || s.createdAt)}</div></div>
                <span className={`pill ${s.status === "applied" ? "ok" : ""}`}>{s.status}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
