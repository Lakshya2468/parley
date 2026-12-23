"use client";
// Dashboard state shared by every page: the signed-in user, workspace, agents, catalog and team.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api, connectLive, onLive, setWs } from "./core";
import { fail } from "./ui";

export type AgentSummary = { id: string; name: string; accent: string; status: string; sourceCount: number; conversationCount: number; updatedAt: string };
export type Me = Record<string, any> & {
  user: { id: string; name: string; email: string; sso?: boolean };
  workspace: Record<string, any> & { id: string; name: string; tags: string[]; statuses: string[]; teams: any[]; macros: any[]; rules: any[]; customRoles: any[]; credits: any };
  workspaces: { id: string; name: string; role: string }[];
  permissions: string[];
  role: string;
  roles: Record<string, { name: string; permissions: string[] }>;
  allPermissions: Record<string, string>;
  ai: { live: boolean; provider: string; model: string };
  providers: Record<string, { available: boolean; defaultModel: string }>;
  plans: Record<string, any>;
  ssoConfigured: boolean;
};
export type Member = { id: string; userId: string; role: string; online?: boolean; user?: { name: string; email: string } };

type Ctx = {
  me: Me;
  agents: AgentSummary[];
  catalog: Record<string, any>;
  members: Member[];
  badges: { inbox: number; suggestions: number; promises: number };
  can: (p: string) => boolean;
  memberName: (id: string | null | undefined) => string;
  refreshAgents: () => Promise<void>;
  refreshMe: () => Promise<void>;
  refreshBadges: () => void;
  setMembers: (m: Member[]) => void;
};

const DashCtx = createContext<Ctx | null>(null);
// The signed-in member's permissions, for callbacks that run outside render.
let currentPermissions: string[] = [];
export function useDash() {
  const c = useContext(DashCtx);
  if (!c) throw new Error("useDash must be used inside the dashboard");
  return c;
}

type Boot =
  | { state: "loading" }
  | { state: "no-workspace" }
  | { state: "error"; message: string }
  | { state: "ready"; me: Me; catalog: Record<string, any> };

export function DashboardProvider({ children, fallback }: { children: ReactNode; fallback: (boot: Boot) => ReactNode }) {
  const [boot, setBoot] = useState<Boot>({ state: "loading" });
  const [me, setMe] = useState<Me | null>(null);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [badges, setBadges] = useState({ inbox: 0, suggestions: 0, promises: 0 });

  const loadMe = useCallback(async () => {
    const m = await api<Me>("GET", "/api/me");
    if (!m.user) { location.replace("/login"); return null; }
    if (!m.workspace) return "none" as const;
    setWs(m.workspace.id);
    currentPermissions = m.permissions;
    setMe(m);
    return m;
  }, []);

  const refreshAgents = useCallback(async () => {
    try { setAgents(await api<AgentSummary[]>("GET", "/api/agents")); }
    catch (e) { fail(e); }
  }, []);

  const refreshBadges = useCallback(async () => {
    try {
      const [active, sugg, prom] = await Promise.all([
        currentPermissions.includes("inbox.view") ? api<any[]>("GET", "/api/conversations?status=active") : Promise.resolve([]),
        currentPermissions.includes("analytics.view") ? api<any[]>("GET", "/api/suggestions?status=pending").catch(() => []) : Promise.resolve([]),
        currentPermissions.includes("inbox.view") ? api("GET", "/api/promises?status=broken").catch(() => null) : Promise.resolve(null),
      ]);
      setBadges({ inbox: active.length, suggestions: sugg.length, promises: prom?.stats.overdue || 0 });
    } catch { /* badges are best effort */ }
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    let stopLive: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      const m = await loadMe();
      if (!m) return;
      if (m === "none") { setBoot({ state: "no-workspace" }); return; }
      const [catalog] = await Promise.all([
        api("GET", "/api/catalog"),
        api<{ members: Member[] }>("GET", "/api/workspace/members").then((r) => setMembers(r.members)).catch(() => {}),
        refreshAgents(),
      ]);
      stopLive = connectLive();
      off = onLive((ev) => { if (ev === "conversation" || ev === "message" || ev === "promise") { clearTimeout(timer); timer = setTimeout(refreshBadges, 600); } });
      setBoot({ state: "ready", me: m, catalog });
      refreshBadges();
    })().catch((e) => setBoot({ state: "error", message: (e as Error).message }));
    return () => { off?.(); stopLive?.(); clearTimeout(timer); };
  }, [loadMe, refreshAgents, refreshBadges]);

  const refreshMe = useCallback(async () => { await loadMe(); }, [loadMe]);

  const value = useMemo<Ctx | null>(() => {
    if (boot.state !== "ready" || !me) return null;
    return {
      me, agents, members, badges, catalog: boot.catalog,
      can: (p) => me.permissions.includes(p),
      memberName: (id) => members.find((m) => m.userId === id)?.user?.name || (id?.startsWith("api:") ? "API" : id ? "Unknown" : "Unassigned"),
      refreshAgents, refreshMe, refreshBadges, setMembers,
    };
  }, [boot, me, agents, members, badges, refreshAgents, refreshMe, refreshBadges]);

  if (!value) return <>{fallback(boot)}</>;
  return <DashCtx.Provider value={value}>{children}</DashCtx.Provider>;
}

/** Load data for a page; re-runs when deps change. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], { keep = false }: { keep?: boolean } = {}) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const fnRef = useRef(fn);
  useEffect(() => { fnRef.current = fn; });
  const reload = useCallback(async () => {
    try { const data = await fnRef.current(); setState({ data, error: null, loading: false }); return data; }
    catch (e) { setState((s) => ({ ...s, error: (e as Error).message, loading: false })); return null; }
  }, []);
  useEffect(() => {
    // `keep` shows the previous data while the new load runs (no blank flash).
    setState((s) => (keep ? { ...s, error: null, loading: true } : { data: null, error: null, loading: true }));
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  const setData = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}

export function PageError({ message }: { message: string }) {
  return <div className="hello"><h1 className="display">Couldn&apos;t load this page</h1><p>{message}</p></div>;
}
export function PageLoading() {
  return <div className="hello"><span className="spin" /></div>;
}
