"use client";
import { useState } from "react";
import { ago, api, markdown, watchJob } from "../core";
import { useLoad } from "../context";
import { Field, ICON, fail, toast } from "../ui";
import { patchAt, useAgent } from "./shared";

type Test = { id?: string; kind: "qa" | "simulation"; name: string; question?: string; persona?: string; goal?: string; expected: string; maxTurns?: number };

export function Tests() {
  const { agent, save } = useAgent();
  const [list, setList] = useState<Test[]>(() => structuredClone(agent.tests));
  const [prog, setProg] = useState<React.ReactNode>(null);
  const { data: runs, reload: reloadRuns } = useLoad(() => api<any[]>("GET", `/api/agents/${agent.id}/test-runs`), [agent.id]);
  const set = (i: number, patch: Partial<Test>) => setList((l) => patchAt(l, i, patch));

  const saveTests = async () => {
    const a = await save({ tests: list }, "Tests saved");
    setList(structuredClone(a.tests));
    return a.tests as Test[];
  };
  const run = async (pick?: (saved: Test[]) => string[]) => {
    try {
      const saved = await saveTests();
      const ids = pick ? pick(saved) : undefined;
      const { jobId } = await api("POST", `/api/agents/${agent.id}/tests/run`, { testIds: ids, label: ids ? "Single test" : "All tests" });
      setProg(<><span className="spin" /> Running tests…</>);
      const d = await watchJob(jobId, (x) => { if (x.status === "running") setProg(<><span className="spin" /> Running {x.done + 1}/{x.total}: {x.name || ""}</>); });
      setProg(null);
      await reloadRuns();
      if (d.status === "error") fail(new Error(d.error || "Test run failed")); else toast(`${d.passed}/${d.total} passed`);
    } catch (e) { setProg(null); fail(e); }
  };

  return (
    <>
      <div className="intro row wrap">
        <div className="flex-1 min-w-70">
          <h2 className="section-title">Tests</h2>
          <p className="sub m-0">Check everyday questions and edge cases before customers hit them. <b>Q&amp;A tests</b> ask one question; <b>simulations</b> let an AI play a customer with a goal. An AI judge grades each against your expectation. Actions that change data are simulated.</p>
        </div>
        <button className="btn" id="addQ" onClick={() => setList((l) => [...l, { kind: "qa", name: "", question: "", expected: "" }])}>{ICON.plus} Q&amp;A test</button>
        <button className="btn" id="addS" onClick={() => setList((l) => [...l, { kind: "simulation", name: "", persona: "", goal: "", expected: "", maxTurns: 4 }])}>{ICON.plus} Simulation</button>
        <button className="btn accent" id="runAll" disabled={!list.length || !!prog} onClick={() => run()}>Run all</button>
      </div>
      <div id="prog" className="hint">{prog}</div>
      <div className="stack" id="tlist">
        {list.length ? list.map((t, i) => (
          <div key={t.id || `n${i}`} className="card card-pad test">
            <div className="row">
              <span className="pill">{t.kind === "simulation" ? "Simulation" : "Q&A"}</span>
              <input className="input title-input" value={t.name} placeholder="Test name" onChange={(e) => set(i, { name: e.target.value })} />
              <button className="btn ghost sm" disabled={!!prog} onClick={() => run((saved) => [saved[i]?.id].filter(Boolean) as string[])}>Run</button>
              <button className="btn ghost sm danger" aria-label="Remove test" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>{ICON.trash}</button>
            </div>
            <div className="grid-2 even mt-3">
              {t.kind === "simulation" ? (
                <>
                  <Field label="Customer persona"><input className="input" value={t.persona || ""} placeholder="An impatient customer on mobile" onChange={(e) => set(i, { persona: e.target.value })} /></Field>
                  <Field label="Customer's goal"><input className="input" value={t.goal || ""} placeholder="Return a damaged item from order #1001" onChange={(e) => set(i, { goal: e.target.value })} /></Field>
                </>
              ) : (
                <>
                  <Field label="Question"><input className="input" value={t.question || ""} placeholder="How long do refunds take?" onChange={(e) => set(i, { question: e.target.value })} /></Field>
                  <div />
                </>
              )}
            </div>
            <div className="mt-3"><Field label="Expected behaviour"><input className="input" value={t.expected} placeholder="Says refunds take 5–7 business days; doesn't promise a faster refund" onChange={(e) => set(i, { expected: e.target.value })} /></Field></div>
          </div>
        )) : <div className="card"><div className="empty">No tests yet. Add a few for your most common and most risky questions.</div></div>}
      </div>
      {list.length ? <div className="row sticky-save"><span className="spacer" /><button className="btn primary" id="saveT" onClick={() => saveTests().catch(fail)}>Save tests</button></div> : null}
      <h2 className="section-title mt-7">Recent runs</h2>
      <div className="stack">
        {runs?.length ? runs.map((r) => (
          <div key={r.id} className="card">
            <details className="run">
              <summary><span className={`pill ${r.passed === r.total ? "ok" : "bad"}`}>{r.passed}/{r.total} passed</span><b>{r.label}</b><span className="hint m-0">{ago(r.at)}</span></summary>
              <div className="stack px-4.5 pb-4.5">
                {r.results.map((x: any, i: number) => (
                  <div key={i} className={`result ${x.pass ? "ok" : "bad"}`}>
                    <div><b>{x.pass ? "✓" : "✗"} {x.name}</b> <span className="hint m-0">{x.reason}</span></div>
                    {x.turns.length ? (
                      <div className="mini-transcript">
                        {x.turns.map((t: any, j: number) => (
                          <div key={j} className={t.role}>
                            <span>{t.role === "user" ? "Customer" : "Agent"}</span>
                            {t.role === "agent" ? <div dangerouslySetInnerHTML={{ __html: markdown(t.text) }} /> : t.text}
                            {t.tools?.length ? <div className="hint">Actions: {t.tools.map((z: any) => z.tool).join(", ")}</div> : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </details>
          </div>
        )) : runs ? <div className="hint">No runs yet.</div> : null}
      </div>
    </>
  );
}
