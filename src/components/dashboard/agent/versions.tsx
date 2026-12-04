"use client";
import { api } from "../core";
import { useDash } from "../context";
import { confirmDialog, fail, modal, toast } from "../ui";
import { useAgent } from "./shared";

export function Versions() {
  const { can, memberName, refreshAgents } = useDash();
  const { agent, setAgent } = useAgent();
  const list: any[] = (agent.versions || []).slice().reverse();

  const view = async (id: string) => {
    try {
      const v = await api("GET", `/api/agents/${agent.id}/versions/${id}`);
      const s = v.snapshot;
      modal({
        title: v.note, wide: true,
        body: (
          <div className="stack">
            <div><span className="eyebrow">Instructions</span><pre className="preview-text">{s.instructions}</pre></div>
            <div><span className="eyebrow">Procedures</span><div>{(s.procedures || []).map((p: any) => p.name).join(", ") || "None"}</div></div>
            <div><span className="eyebrow">Actions</span><div>{(s.actions || []).filter((a: any) => a.enabled).map((a: any) => a.type).join(", ") || "None"}</div></div>
          </div>
        ),
      });
    } catch (e) { fail(e); }
  };
  const restore = async (id: string) => {
    if (!(await confirmDialog("Restore this version?", "The current settings are saved as a new version first, so you can undo this.", "Restore", "primary"))) return;
    try { setAgent(await api("POST", `/api/agents/${agent.id}/versions/${id}/restore`)); await refreshAgents(); toast("Version restored"); } catch (e) { fail(e); }
  };

  return (
    <>
      <div className="intro"><h2 className="section-title">Version history</h2><p className="sub">Every change to instructions, procedures, actions or appearance saves the previous version. Roll back any time.</p></div>
      <div className="card">
        {list.length ? list.map((v) => (
          <div key={v.id} className="source">
            <div className="grow"><div className="t">{v.note}</div><div className="d">{new Date(v.at).toLocaleString()} · {memberName(v.by)}</div></div>
            <button className="btn ghost sm" onClick={() => view(v.id)}>View</button>
            {can("agents.manage") ? <button className="btn sm" onClick={() => restore(v.id)}>Restore</button> : null}
          </div>
        )) : <div className="empty">No earlier versions yet.</div>}
      </div>
    </>
  );
}
