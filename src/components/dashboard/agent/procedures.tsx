"use client";
import { useState } from "react";
import { useDash } from "../context";
import { Field, ICON, fail, modal, toast } from "../ui";
import { patchAt, useAgent } from "./shared";

type Proc = { id?: string; name: string; trigger: string; steps: string; enabled: boolean };

export function Procedures() {
  const { catalog } = useDash();
  const { agent, save } = useAgent();
  const [list, setList] = useState<Proc[]>(() => structuredClone(agent.procedures));
  const set = (i: number, patch: Partial<Proc>) => setList((l) => patchAt(l, i, patch));

  const fromTemplate = () => {
    const m = modal({
      title: "Procedure templates", wide: true,
      body: (
        <div className="stack">
          {catalog.procedureTemplates.map((t: any, i: number) => (
            <div key={i} className="tpl">
              <div><b>{t.name}</b><div className="hint">{t.trigger}</div></div>
              <button className="btn sm" onClick={() => { setList((l) => [...l, { ...t, enabled: true }]); m.close(); toast("Template added. Adapt it, then save."); }}>Use</button>
            </div>
          ))}
        </div>
      ),
    });
  };
  const saveAll = () => save({ procedures: list, versionNote: "Edited procedures" }, "Procedures saved").then((a) => setList(structuredClone(a.procedures))).catch(fail);

  return (
    <>
      <div className="intro row wrap">
        <div className="flex-1 min-w-70">
          <h2 className="section-title">Procedures</h2>
          <p className="sub m-0">Step-by-step playbooks the agent follows exactly when a situation matches, like refunds, identity checks or cancellations. Write them as you&apos;d brief a person: conditions, required steps, limits.</p>
        </div>
        <button className="btn" id="fromTpl" onClick={fromTemplate}>Start from a template</button>
        <button className="btn primary" id="addP" onClick={() => setList((l) => [...l, { name: "New procedure", trigger: "", steps: "", enabled: true }])}>{ICON.plus} New procedure</button>
      </div>
      <div className="stack" id="plist">
        {list.length ? list.map((p, i) => (
          <div key={p.id || `n${i}`} className="card card-pad proc">
            <div className="row">
              <input className="input title-input" value={p.name} placeholder="Procedure name" onChange={(e) => set(i, { name: e.target.value })} />
              <label className="switch"><input type="checkbox" checked={p.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} /><div><b>Enabled</b></div></label>
              <button className="btn ghost sm danger" aria-label="Remove procedure" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>{ICON.trash}</button>
            </div>
            <div className="mt-3"><Field label="When to use it (trigger)"><input className="input" value={p.trigger} placeholder="The customer wants a refund" onChange={(e) => set(i, { trigger: e.target.value })} /></Field></div>
            <div className="mt-3">
              <Field label="Steps" hint="Numbered steps. Mark must-do steps (Required), add conditions (If… then…) and limits at the end.">
                <textarea className="textarea mono-ish" rows={9} value={p.steps} placeholder={"1. Ask for the order number (required)\n2. …"} onChange={(e) => set(i, { steps: e.target.value })} />
              </Field>
            </div>
          </div>
        )) : <div className="card"><div className="empty">No procedures yet. Start from a template, it&apos;s the fastest way.</div></div>}
      </div>
      {list.length ? (
        <div className="row sticky-save">
          <span className="hint">Changes are versioned. Test them in the Playground or Tests tab.</span><span className="spacer" />
          <button className="btn primary" id="saveP" onClick={saveAll}>Save procedures</button>
        </div>
      ) : null}
    </>
  );
}
