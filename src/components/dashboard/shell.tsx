"use client";
// The dashboard frame: sidebar (workspace switcher, nav, agents, engine status, user) and the main area.
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, readForm, setWs } from "./core";
import { DashboardProvider, useDash } from "./context";
import { Input, ModalHost, ToastHost, modal, toast } from "./ui";

const NAV: { key: string; href: string; label: string; perm?: string; icon: ReactNode; badge?: "inbox" | "suggestions" | "promises" }[] = [
  { key: "home", href: "/app", label: "Home", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 11l8-7 8 7v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19z" /><path d="M9.500 20.500V14h5v6.500" /></svg> },
  { key: "inbox", href: "/app/inbox", label: "Inbox", perm: "inbox.view", badge: "inbox", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-6l-2 3h-4l-2-3H2" /><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z" /></svg> },
  { key: "promises", href: "/app/promises", label: "Promises", perm: "inbox.view", badge: "promises", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20.500 11.500a8.500 8.500 0 1 1-4.600-7" /><path d="M8.500 11.500l3 3L21 5" /></svg> },
  { key: "leads", href: "/app/leads", label: "Leads", perm: "leads.view", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0 1 14 0M17 11h6M20 8v6" /></svg> },
  { key: "analytics", href: "/app/analytics", label: "Analytics", perm: "analytics.view", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 6-6" /></svg> },
  { key: "backstage", href: "/app/backstage", label: "Backstage", perm: "analytics.view", badge: "suggestions", icon: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" /></svg> },
  { key: "integrations", href: "/app/integrations", label: "Integrations", perm: "agents.view", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3.500" y="3.500" width="7" height="7" rx="2" /><rect x="13.500" y="3.500" width="7" height="7" rx="2" /><rect x="3.500" y="13.500" width="7" height="7" rx="2" /><path d="M17 14v6M14 17h6" /></svg> },
  { key: "settings", href: "/app/settings/general", label: "Settings", icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg> },
];

/** Route segments under /app, e.g. ["agents", "agt_1", "knowledge"]. */
export function useRoute() {
  const path = usePathname() || "/app";
  return path.replace(/^\/app\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
}

function TemplatePicker() {
  const [v, setV] = useState("blank");
  return (
    <div className="seg" id="tpl">
      <button type="button" className={v === "blank" ? "on" : ""} data-v="blank" onClick={() => setV("blank")}>Blank</button>
      <button type="button" className={v === "guide" ? "on" : ""} data-v="guide" onClick={() => setV("guide")}>Beyond demo</button>
    </div>
  );
}

export function useNewAgent() {
  const router = useRouter();
  const { refreshAgents } = useDash();
  return () => modal({
    title: "New agent",
    body: (
      <div className="stack">
        <div><label className="label">Name</label><Input k="name" value="Support agent" maxLength={80} /></div>
        <div><label className="label">Start from</label><TemplatePicker /></div>
      </div>
    ),
    actions: [{ label: "Cancel" }, {
      label: "Create agent", kind: "accent", run: async (el) => {
        const template = el.querySelector<HTMLElement>("#tpl .on")?.dataset.v || "blank";
        const a = await api("POST", "/api/agents", { name: readForm(el).name, template });
        await refreshAgents();
        router.push(`/app/agents/${a.id}/knowledge`);
        toast("Agent created. Add some knowledge next.");
      },
    }],
  });
}

/** Light/dark switch. The choice is saved as beyond:mode, the same key the marketing site uses. */
function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const read = () => setDark(document.documentElement.dataset.mode ? document.documentElement.dataset.mode === "dark" : mq.matches);
    read();
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);
  const flip = () => {
    const next = dark ? "light" : "dark";
    document.documentElement.dataset.mode = next;
    try { localStorage.setItem("beyond:mode", next); } catch { /* private mode */ }
    setDark(!dark);
  };
  const label = dark ? "Switch to light theme" : "Switch to dark theme";
  return (
    <button className="icon" id="themeToggle" type="button" title={label} aria-label={label} onClick={flip}>
      {dark
        ? <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        : <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
    </button>
  );
}

function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { me, agents, badges, can } = useDash();
  const route = useRoute();
  const newAgent = useNewAgent();
  const current = route[0] === "agents" ? route[1] : null;

  const switchWs = (value: string) => {
    if (value === "__new") {
      modal({
        title: "New workspace",
        body: <><label className="label">Name</label><Input k="name" placeholder="e.g. Acme EU" /></>,
        actions: [{ label: "Cancel" }, {
          label: "Create", kind: "accent", run: async (el) => {
            const r = await api("POST", "/api/workspaces", readForm(el));
            // A full reload on purpose: every cached list belongs to the old workspace.
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            setWs(r.id); location.assign("/app");
          },
        }],
      });
      return;
    }
    setWs(value);
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    location.assign("/app");
  };
  const logout = async () => { await api("POST", "/api/auth/logout").catch(() => {}); location.replace("/login"); };
  const ai = me.ai;

  return (
    <aside className={`side ${open ? "open" : ""}`} aria-label="Main">
      <div className="row"><Link className="logo" href="/app"><span className="mark" /><span className="display">Beyond</span></Link><button className="icon side-close" aria-label="Close menu" onClick={onClose}>✕</button></div>
      <div className="ws-switch">
        <select className="select" id="wsSelect" aria-label="Workspace" value={me.workspace.id} onChange={(e) => switchWs(e.target.value)}>
          {me.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          <option value="__new">+ New workspace…</option>
        </select>
      </div>
      <nav className="nav" id="nav">
        {NAV.map((n) => (
          <Link key={n.key} href={n.href} data-nav={n.key} className={(route[0] || "home") === n.key ? "active" : undefined} hidden={n.perm ? !can(n.perm) : false}>
            {n.icon}{n.label}
            {n.badge === "inbox" ? <span className="badge" id="inboxBadge" hidden={!badges.inbox}>{badges.inbox}</span> : null}
            {n.badge === "promises" ? <span className="badge" title="Overdue" hidden={!badges.promises}>{badges.promises}</span> : null}
            {n.badge === "suggestions" ? <span className="badge soft" id="sugBadge" hidden={!badges.suggestions}>{badges.suggestions}</span> : null}
          </Link>
        ))}
      </nav>
      <div className="side-head">
        <span className="eyebrow">Agents</span>
        <button className="icon" id="newAgent" title="New agent" aria-label="New agent" hidden={!can("agents.manage")} onClick={newAgent}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
        </button>
      </div>
      <nav className="agents" id="agents">
        {agents.length ? agents.map((a) => (
          <Link key={a.id} className={`agent-link ${current === a.id ? "active" : ""}`} href={`/app/agents/${a.id}/playground`}>
            <span className="swatch" style={{ background: a.accent }} /><span className="nm">{a.name}</span>
            {a.status === "paused" ? <span className="ct">paused</span> : <span className="ct" title="Conversations">{a.conversationCount}</span>}
          </Link>
        )) : <div className="hint px-2.5 py-1.5">No agents yet.</div>}
      </nav>
      <div className="side-foot">
        <div id="engine">
          {ai.live
            ? <div className="engine live"><span className="pulse" /><div><b>{ai.provider === "gemini" ? "Gemini" : "Claude"} connected</b>{ai.model}</div></div>
            : <div className="engine demo"><span className="pulse" /><div><b>Demo mode</b>Add a Gemini or Claude key to the server environment for written answers.</div></div>}
        </div>
        <div className="userbox">
          <span className="avatar-sm" id="userInitial">{(me.user.name || "?")[0].toUpperCase()}</span>
          <span className="who" id="userName">{me.user.name}</span>
          <ThemeToggle />
          <button className="btn ghost sm" id="logout" onClick={logout}>Sign out</button>
        </div>
      </div>
    </aside>
  );
}

function Fallback({ boot }: { boot: any }) {
  if (boot.state === "no-workspace") return <div className="hello"><h1 className="display">No workspace</h1><p>You&apos;re not a member of any workspace yet. Ask an admin for an invite.</p></div>;
  if (boot.state === "error") return <div className="hello"><h1 className="display">Couldn&apos;t load Beyond</h1><p>{boot.message}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  return null;
}

/** Old links used hash routes (/app#/agents/…); send them to the matching path. */
function LegacyHashRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (location.hash.startsWith("#/")) router.replace("/app/" + location.hash.slice(2).replace(/^\/+/, ""));
  }, [router]);
  return null;
}

/** The sidebar, plus the top bar that opens it as a drawer on phones. */
function Navigation() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <div className="mobile-bar">
        <Link className="logo" href="/app"><span className="mark" /><span className="display">Beyond</span></Link><span className="spacer" />
        <button className="icon" aria-label="Open menu" aria-expanded={open} onClick={() => setOpen(true)}><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
      </div>
      {open ? <button className="scrim" aria-label="Close menu" onClick={() => setOpen(false)} /> : null}
      <Sidebar open={open} onClose={() => setOpen(false)} />
    </>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <LegacyHashRedirect />
      <DashboardProvider fallback={(boot) => <div className="shell"><main className="main" id="main"><Fallback boot={boot} /></main></div>}>
        <div className="shell">
          <Navigation />
          <main className="main" id="main">{children}</main>
        </div>
      </DashboardProvider>
      <ToastHost />
      <ModalHost />
    </>
  );
}
