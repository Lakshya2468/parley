"use client";
// One agent: header, tab bar and the active tab. Each tab lives in ./agent/.
import Link from "next/link";
import { useCallback, useState } from "react";
import { api } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { toast } from "./ui";
import { AgentCtx, type AgentApi } from "./agent/shared";
import { Playground } from "./agent/playground";
import { Knowledge } from "./agent/knowledge";
import { Procedures } from "./agent/procedures";
import { Actions } from "./agent/actions";
import { AppearanceTab } from "./agent/appearance";
import { Channels } from "./agent/channels";
import { Tests } from "./agent/tests";
import { Versions } from "./agent/versions";
import { AgentSettings } from "./agent/settings";

const TABS: [string, string][] = [["playground", "Playground"], ["knowledge", "Knowledge"], ["procedures", "Procedures"], ["actions", "Actions"], ["appearance", "Appearance"], ["channels", "Channels"], ["tests", "Tests"], ["versions", "Versions"], ["settings", "Settings"]];
const VIEWS: Record<string, () => React.ReactNode> = { playground: Playground, knowledge: Knowledge, procedures: Procedures, actions: Actions, appearance: AppearanceTab, channels: Channels, tests: Tests, versions: Versions, settings: AgentSettings };

export function AgentPage({ id, tab }: { id: string; tab: string }) {
  const { refreshAgents } = useDash();
  // Re-read the agent whenever the tab changes, as the old dashboard did.
  const { data: agent, error, loading, setData, reload } = useLoad(() => api("GET", `/api/agents/${id}`), [id, tab], { keep: true });
  const [rev, setRev] = useState(0);

  const save = useCallback(async (patch: Record<string, unknown>, msg = "Saved") => {
    const a = await api("PUT", `/api/agents/${id}`, patch);
    setData(a);
    await refreshAgents();
    toast(msg);
    return a;
  }, [id, setData, refreshAgents]);
  const reloadAgent = useCallback(async () => { const a = await reload(); await refreshAgents(); return a; }, [reload, refreshAgents]);

  if (error) return <PageError message={error} />;
  if (!agent || agent.id !== id) return null;
  const key = TABS.some(([k]) => k === tab) ? tab : "playground";
  const View = VIEWS[key];
  const value: AgentApi = { agent, setAgent: setData, save, reload: reloadAgent, remount: () => setRev((n) => n + 1) };

  return (
    <AgentCtx.Provider value={value}>
      <header className="top">
        <div className="top-row">
          <span className="swatch-lg" style={{ background: agent.appearance.accent }} />
          <h1 className="display">{agent.name}</h1>
          {agent.status === "paused" ? <span className="pill warn">Paused</span> : <span className="pill ok">Live</span>}
          <span className="spacer" />
          <a className="btn sm" href={`/widget/${agent.id}`} target="_blank" rel="noopener">Open chat ↗</a>
        </div>
        <nav className="tabs">{TABS.map(([k, l]) => <Link key={k} className={`tab ${k === key ? "active" : ""}`} href={`/app/agents/${agent.id}/${k}`}>{l}</Link>)}</nav>
      </header>
      <section className="page" id="page">{loading ? null : <View key={`${key}:${rev}`} />}</section>
    </AgentCtx.Provider>
  );
}
