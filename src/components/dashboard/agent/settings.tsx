"use client";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { api } from "../core";
import { useDash } from "../context";
import { Field, fail, modal, toast } from "../ui";
import { useAgent } from "./shared";

export function AgentSettings() {
  const router = useRouter();
  const { refreshAgents } = useDash();
  const { agent, save, remount } = useAgent();
  const root = useRef<HTMLDivElement>(null);
  const q = (s: string) => root.current!.querySelector<HTMLInputElement>(s)!;

  const saveGeneral = () => save({ name: q("#sName").value.trim() || agent.name, status: q("#sLive").checked ? "live" : "paused" }).then(remount).catch(fail);
  const duplicate = async () => {
    try { const c = await api("POST", `/api/agents/${agent.id}/duplicate`); await refreshAgents(); router.push(`/app/agents/${c.id}/settings`); toast("Agent duplicated"); }
    catch (e) { fail(e); }
  };
  const del = () => modal({
    title: "Delete agent",
    body: <><p className="mt-0 mb-3">Type <b>{agent.name}</b> to confirm.</p><input className="input" id="delName" /></>,
    actions: [{ label: "Cancel" }, {
      label: "Delete forever", kind: "danger", run: async (el) => {
        if (el.querySelector<HTMLInputElement>("#delName")!.value !== agent.name) throw new Error("Name doesn't match");
        await api("DELETE", `/api/agents/${agent.id}`);
        await refreshAgents();
        router.push("/app");
        toast("Agent deleted");
      },
    }],
  });

  return (
    <div className="stack narrow" ref={root}>
      <div className="card card-pad stack">
        <h2>General</h2>
        <Field label="Agent name" hint="Only your team sees this. Visitors see the display name from Appearance."><input className="input" id="sName" defaultValue={agent.name} /></Field>
        <label className="switch"><input type="checkbox" id="sLive" defaultChecked={agent.status !== "paused"} /><div><b>Agent is live</b><span>Turn off to pause it on every channel.</span></div></label>
        <div className="row"><span className="spacer" /><button className="btn primary" id="sSave" onClick={saveGeneral}>Save</button></div>
      </div>
      <div className="card card-pad row wrap">
        <div className="flex-1 min-w-60"><h2>Duplicate</h2><p className="sub m-0">Copy knowledge, procedures, actions and appearance into a new agent (channels aren&apos;t copied).</p></div>
        <button className="btn" id="sDup" onClick={duplicate}>Duplicate agent</button>
      </div>
      <div className="card card-pad danger-zone row wrap">
        <div className="flex-1 min-w-60"><h2>Delete agent</h2><p className="sub m-0">Removes the agent, its knowledge and conversations. Embedded bubbles and channels stop working.</p></div>
        <button className="btn danger" id="sDel" onClick={del}>Delete agent</button>
      </div>
    </div>
  );
}
