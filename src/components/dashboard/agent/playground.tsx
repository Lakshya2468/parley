"use client";
import { useEffect, useRef, useState } from "react";
import { api, onLive, readForm } from "../core";
import { useDash } from "../context";
import { Field, Input, Select, Textarea, Toggle, fail } from "../ui";
import { PreviewFrame, useAgent } from "./shared";

export function Playground() {
  const { me } = useDash();
  const { agent, save, remount } = useAgent();
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [trace, setTrace] = useState<{ q: string; t: any } | null>(null);
  const prov = me.providers;

  useEffect(() => {
    let alive = true;
    const loadTrace = async () => {
      const list = await api<any[]>("GET", `/api/conversations?channel=playground&agentId=${agent.id}&limit=1`);
      if (!list.length) return;
      const c = await api("GET", `/api/conversations/${list[0].id}`);
      const m = c.messages.filter((x: any) => x.role === "assistant").pop();
      if (!m || !alive) return;
      setTrace({ q: c.messages.filter((x: any) => x.role === "user").pop()?.content || "", t: m.trace || {} });
    };
    loadTrace().catch(() => {});
    const off = onLive((ev, d) => { if (ev === "message" && d.conversation?.channel === "playground" && d.message?.role === "assistant") loadTrace().catch(() => {}); });
    return () => { alive = false; off(); };
  }, [agent.id]);

  const t = trace?.t;
  return (
    <div className="grid-2">
      <div className="stack">
        <div className="card card-pad" ref={root}>
          <h2>Instructions</h2>
          <p className="sub">Brief the agent like a new teammate: who it is, what it&apos;s for, how to talk, what to never do. Knowledge, procedures and actions are added automatically.</p>
          <Textarea k="instructions" value={agent.instructions} rows={9} id="instr" />
          <div className="row wrap mt-4 gap-6">
            <Toggle k="strictKnowledge" checked={agent.strictKnowledge} title="Strict knowledge" sub="Only answer from your content. Say “I don't know” instead of guessing." />
          </div>
          <div className="grid-3 mt-4.5">
            <Field label="AI provider"><Select k="provider" value={agent.provider} options={[["auto", "Automatic"], ["gemini", `Gemini${prov.gemini?.available ? "" : " (no key)"}`], ["claude", `Claude${prov.claude?.available ? "" : " (no key)"}`]]} /></Field>
            <Field label="Model"><Input k="model" value={agent.model} placeholder={`Default: ${agent.provider === "claude" ? prov.claude?.defaultModel : prov.gemini?.defaultModel}`} /></Field>
            <Field label="Answer depth"><Select k="effort" value={agent.effort} options={[["low", "Fast"], ["medium", "Balanced"], ["high", "Thorough"]]} /></Field>
          </div>
          <div className="row mt-4.5">
            <span className="hint m-0">Answers now: <b>{agent.ai?.live ? `${agent.ai.provider} · ${agent.ai.model}` : "demo mode (no API key)"}</b></span>
            <span className="spacer" />
            <button className="btn primary" id="saveInstr" onClick={() => save(readForm(root.current)).then(remount).catch(fail)}>Save changes</button>
          </div>
        </div>
        <div className="card card-pad" id="traceCard">
          <h2>Last answer, explained</h2>
          <p className="sub mb-3">Chat in the preview. Each answer shows which knowledge it used, which actions ran, and how long it took.</p>
          <div id="trace" className="trace">
            {!trace ? <div className="empty py-3 px-0">No playground answers yet.</div> : (
              <>
                <div className="trace-q">“{trace.q}”</div>
                <div className="trace-grid">
                  <div><span className="eyebrow">Model</span><b>{t.provider || "–"}{t.model ? ` · ${t.model}` : ""}</b></div>
                  <div><span className="eyebrow">Time</span><b>{t.ms ? (t.ms / 1000).toFixed(1) + "s" : "–"}</b></div>
                </div>
                <div className="eyebrow mt-3 mb-1.5">Knowledge used</div>
                {(t.hits || []).length ? <ul className="trace-list">{t.hits.slice(0, 5).map((h: any, i: number) => <li key={i}><span>{h.title}</span><span className="mono">{h.score}</span></li>)}</ul> : <div className="hint">No matching knowledge.</div>}
                <div className="eyebrow mt-3 mb-1.5">Actions</div>
                {(t.tools || []).length ? (
                  <ul className="trace-list">
                    {t.tools.flatMap((x: any, i: number) => [
                      <li key={`a${i}`}><span><b>{x.tool}</b> <span className="mono hint">{JSON.stringify(x.args || {}).slice(0, 120)}</span></span><span className="mono">{x.ms}ms</span></li>,
                      <li key={`b${i}`} className="trace-res mono">{String(x.result).slice(0, 300)}</li>,
                    ])}
                  </ul>
                ) : <div className="hint">None.</div>}
                {t.error ? <div className="error mt-2.5">{t.error}</div> : null}
              </>
            )}
          </div>
        </div>
      </div>
      <PreviewFrame agentId={agent.id} frameRef={frame} />
    </div>
  );
}
