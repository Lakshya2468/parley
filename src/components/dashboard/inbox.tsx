"use client";
// Inbox: views and filters, the conversation list, and one conversation with its composer.
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHANNEL_LABEL, STATUS_LABEL, ago, api, markdown, onLive } from "./core";
import { useDash } from "./context";
import { dueLabel, isCurrent, moveDialog, promiseTone, putPromise, type PromiseItem } from "./promises";
import { fail, modal, toast } from "./ui";

const VIEWS: [string, string, Record<string, string>][] = [
  ["active", "Needs a human", { status: "active" }],
  ["mine", "Assigned to me", { status: "active", assignee: "me" }],
  ["unassigned", "Unassigned", { status: "active", assignee: "unassigned" }],
  ["bot", "Handled by AI", { status: "bot" }],
  ["resolved", "Resolved", { status: "resolved" }],
  ["all", "All conversations", {}],
];
type Filters = { agentId: string; channel: string; tag: string; q: string };
// Kept for the session, like the old dashboard: coming back to the inbox keeps the view and filters.
let savedView = "active";
let savedFilters: Filters = { agentId: "", channel: "", tag: "", q: "" };

export function useCallDialog() {
  const { agents } = useDash();
  const router = useRouter();
  return (agentId: string, phone = "", name = "") => modal({
    title: "Have the agent call",
    body: (
      <div className="stack">
        <div><label className="label">Agent</label><select className="select" id="cAgent" defaultValue={agentId}>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>
        <div><label className="label">Phone number</label><input className="input" id="cTo" defaultValue={phone} placeholder="+14155550123" /><div className="hint">International format.</div></div>
        <div><label className="label">Purpose of the call</label><textarea className="textarea" id="cPurpose" rows={3} placeholder="Follow up on their refund request and confirm it arrived" /><div className="hint">The agent introduces itself, explains this and handles the conversation. It can transfer to your team.</div></div>
      </div>
    ),
    actions: [{ label: "Cancel" }, {
      label: "Start call", kind: "primary", run: async (el) => {
        const v = (s: string) => (el.querySelector(s) as HTMLInputElement).value.trim();
        const r = await api("POST", `/api/agents/${v("#cAgent")}/calls`, { to: v("#cTo"), purpose: v("#cPurpose"), name });
        toast("Calling… follow it live in the inbox");
        router.push(`/app/inbox/${r.conversationId}`);
      },
    }],
  });
}

const who = (c: any) => c.contact?.name || c.contact?.email || c.contact?.phone || "Visitor";

export function Inbox({ convId }: { convId: string | null }) {
  const { me, agents, catalog } = useDash();
  const router = useRouter();
  const [view, setView] = useState(savedView);
  const [filters, setFilters] = useState<Filters>(savedFilters);
  const [q, setQ] = useState(savedFilters.q);
  const [list, setList] = useState<any[] | null>(null);
  const [current, setCurrent] = useState<any | null>(null);
  const [escalation, setEscalation] = useState<Record<string, any>>({});
  const currentId = useRef<string | null>(null);

  useEffect(() => { savedView = view; savedFilters = filters; }, [view, filters]);

  // Which helpdesk each agent hands off to (for the "Send to …" button).
  useEffect(() => {
    Promise.all(agents.map(async (a) => {
      try { const d = await api("GET", `/api/agents/${a.id}`); return [a.id, d.actions.find((x: any) => x.type === "escalate" && x.enabled)?.config || null] as const; }
      catch { return [a.id, null] as const; }
    })).then((e) => setEscalation(Object.fromEntries(e)));
  }, [agents]);

  const load = useCallback(async () => {
    const v = Object.fromEntries(VIEWS.map(([k, , f]) => [k, f]))[view];
    const params = new URLSearchParams({ ...v, ...Object.fromEntries(Object.entries(filters).filter(([, x]) => x)) });
    try {
      const rows = await api<any[]>("GET", `/api/conversations?${params}`);
      setList(rows.filter((c) => filters.channel === "playground" || c.channel !== "playground" || view === "all"));
    } catch (e) { fail(e); }
  }, [view, filters]);
  useEffect(() => { load(); }, [load]);

  // Search as you type, after a short pause.
  useEffect(() => {
    if (q === filters.q) return;
    const t = setTimeout(() => setFilters((f) => ({ ...f, q })), 250);
    return () => clearTimeout(t);
  }, [q, filters.q]);

  const refreshConv = useCallback(async () => {
    const id = currentId.current;
    if (!id) return;
    try { const c = await api("GET", `/api/conversations/${id}`); if (currentId.current === id) setCurrent(c); }
    catch (e) { fail(e); }
  }, []);

  // Open the conversation named in the URL.
  const { refreshBadges } = useDash();
  useEffect(() => {
    currentId.current = convId;
    if (!convId) { setCurrent(null); return; }
    api("GET", `/api/conversations/${convId}`).then((c) => {
      if (currentId.current !== convId) return;
      setCurrent(c);
      if (c.unread) api("POST", `/api/conversations/${convId}/read`).then(() => { refreshBadges(); load(); }).catch(() => {});
    }).catch(fail);
  }, [convId, refreshBadges, load]);

  // Live updates.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onLive((ev, d) => {
      const id = currentId.current;
      if (ev === "conversation" || ev === "message") {
        clearTimeout(t); t = setTimeout(load, 400);
        if (id && (d.id === id || d.conversationId === id || d.conversation?.id === id)) refreshConv();
      }
      if (ev === "note" && id && d.conversationId === id) refreshConv();
    });
    return () => { off(); clearTimeout(t); };
  }, [load, refreshConv]);

  const setFilter = (k: keyof Filters, v: string) => setFilters((f) => ({ ...f, [k]: v }));

  return (
    <div className={`inbox ${convId ? "has-conv" : ""}`}>
      <aside className="inbox-views">
        <div className="eyebrow px-2.5 pt-1 pb-2">Views</div>
        {VIEWS.map(([k, l]) => <button key={k} className={`view ${k === view ? "on" : ""}`} data-v={k} onClick={() => setView(k)}>{l}<span className="ct" data-count={k} /></button>)}
        <div className="eyebrow px-2.5 pt-4 pb-2">Filter</div>
        <div className="stack gap-2 px-1.5">
          <select className="select sm" id="fAgent" value={filters.agentId} onChange={(e) => setFilter("agentId", e.target.value)}>
            <option value="">All agents</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className="select sm" id="fChannel" value={filters.channel} onChange={(e) => setFilter("channel", e.target.value)}>
            <option value="">All channels</option>{Object.entries(CHANNEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <select className="select sm" id="fTag" value={filters.tag} onChange={(e) => setFilter("tag", e.target.value)}>
            <option value="">Any tag</option>{me.workspace.tags.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
      </aside>
      <section className="inbox-list">
        <div className="inbox-search"><input className="input" id="q" placeholder="Search messages, emails…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select sm inbox-view-select" aria-label="View" value={view} onChange={(e) => setView(e.target.value)}>{VIEWS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <div id="list">
          {list === null ? null : list.length ? list.map((c) => (
            <button key={c.id} className={`conv-item ${convId === c.id ? "on" : ""} ${c.unread ? "unread" : ""}`} data-id={c.id} onClick={() => router.replace(`/app/inbox/${c.id}`, { scroll: false })}>
              <div className="row gap-2"><span className="who">{who(c)}</span><span className="spacer" /><span className="hint m-0">{ago(c.updatedAt)}</span></div>
              <div className="q">{c.title}</div>
              <div className="m">
                <span className={`chip ch-${c.channel}`}>{CHANNEL_LABEL[c.channel] || c.channel}</span>
                <span className={`st st-${c.status}`}>{STATUS_LABEL[c.status] || c.status}</span>
                {c.priority === "high" ? <span className="chip bad">High</span> : null}
                {c.tags.slice(0, 2).map((t: string) => <span key={t} className="chip">{t}</span>)}
                {c.csat ? <span className="chip">★ {c.csat.score}</span> : null}
                {c.unread ? <span className="dot-unread" /> : null}
              </div>
            </button>
          )) : <div className="empty">Nothing here. {view === "active" ? "No one is waiting for a person." : ""}</div>}
        </div>
      </section>
      <section className="inbox-conv" id="conv">
        {current && current.id === convId
          ? <Conversation key={current.id} c={current} escalation={escalation[current.agentId]} catalog={catalog} refresh={async () => { await refreshConv(); load(); }} />
          : <div className="empty mt-[20vh]">Select a conversation</div>}
      </section>
    </div>
  );
}

function Conversation({ c, escalation, catalog, refresh }: { c: any; escalation: any; catalog: Record<string, any>; refresh: () => Promise<void> }) {
  const { me, agents, members, can } = useDash();
  const callDialog = useCallDialog();
  const router = useRouter();
  const [promises, setPromises] = useState<PromiseItem[]>([]);
  const loadPromises = useCallback(() => { api("GET", `/api/promises?conversation=${c.id}`).then((r) => setPromises(r.promises)).catch(() => {}); }, [c.id]);
  useEffect(() => { loadPromises(); return onLive((ev, d) => { if (ev === "promise" && d.conversationId === c.id) loadPromises(); }); }, [c.id, loadPromises]);
  const [mode, setMode] = useState<"reply" | "note">("reply");
  const [reply, setReply] = useState("");
  const [assisting, setAssisting] = useState<string | null>(null);
  const [extBusy, setExtBusy] = useState(false);
  const tx = useRef<HTMLDivElement>(null);
  const ws = me.workspace;
  const canReply = can("inbox.reply");
  const assignable = members.filter((m) => m.role !== "viewer");
  const ai = c.status === "bot";
  const agentName = agents.find((a) => a.id === c.agentId)?.name || "Agent";
  const target = escalation?.target;
  const helpdesk = target && target !== "inbox" ? catalog.helpdeskTargets[target]?.label : null;
  const timeline = [
    ...c.messages.map((m: any) => ({ kind: "msg" as const, at: m.at, m })),
    ...(c.notes || []).map((n: any) => ({ kind: "note" as const, at: n.at, n })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  useEffect(() => { if (tx.current) tx.current.scrollTop = tx.current.scrollHeight; }, [c.messages.length, c.notes?.length, promises.length]);

  const put = (patch: Record<string, unknown>) => api("PUT", `/api/conversations/${c.id}`, patch).then(refresh).catch(fail);
  const post = (path: string, body?: unknown) => api("POST", `/api/conversations/${c.id}/${path}`, body);

  const send = async (resolve: boolean) => {
    const content = reply.trim();
    if (!content) return;
    try {
      if (mode === "note") await post("notes", { content });
      else await post("reply", { content, resolve });
      setReply("");
      await refresh();
    } catch (e) { fail(e); }
  };
  const assist = async (kind: string) => {
    setAssisting(kind);
    try {
      const { text } = await post("assist", { kind, text: reply });
      if (kind === "summary") modal({ title: "Summary", body: <div dangerouslySetInnerHTML={{ __html: markdown(text) }} /> });
      else setReply(text);
    } catch (e) { fail(e); }
    setAssisting(null);
  };
  const external = c.handoff?.external;

  return (
    <>
      <header className="conv-head">
        <button className="icon conv-back" aria-label="Back to the list" onClick={() => router.push("/app/inbox")}>←</button>
        <div className="flex-1 min-w-0">
          <div className="conv-title">{who(c)} {c.contact?.verified ? <span className="chip ok" title="Identity verified by your website">verified</span> : null}</div>
          <div className="hint mt-0.5 mb-0">
            {agentName} · {CHANNEL_LABEL[c.channel] || c.channel} · started {ago(c.createdAt)}{c.contact?.email ? ` · ${c.contact.email}` : ""}{c.contact?.phone ? ` · ${c.contact.phone}` : ""}
          </div>
        </div>
        {canReply && c.contact?.phone ? <button className="btn ghost sm" id="callBtn" title="Have the agent call this customer" onClick={() => callDialog(c.agentId, c.contact.phone, c.contact.name)}>Call</button> : null}
        {canReply && helpdesk ? (
          <button className="btn ghost sm" id="extBtn" disabled={extBusy} onClick={async () => {
            setExtBusy(true);
            try { const r = await post("external-ticket"); toast(`Ticket created${r.id ? ` (#${r.id})` : ""}`); await refresh(); }
            catch (e) { fail(e); }
            setExtBusy(false);
          }}>Send to {helpdesk}</button>
        ) : null}
        {canReply ? (ai
          ? <button className="btn sm" id="takeover" onClick={() => post("takeover").then(refresh).then(() => toast("You're in. The AI is paused for this conversation.")).catch(fail)}>Take over</button>
          : <button className="btn ghost sm" id="handback" title="Let the AI answer again" onClick={() => post("handback").then(refresh).then(() => toast("Handed back to the AI")).catch(fail)}>Hand back to AI</button>) : null}
        {canReply && c.status !== "resolved" ? <button className="btn primary sm" id="resolve" onClick={() => put({ status: "resolved" }).then(() => toast("Resolved"))}>Resolve</button> : null}
      </header>
      <div className="conv-meta">
        <label>Status <select className="select sm" id="mStatus" disabled={!canReply} value={c.status} onChange={(e) => put({ status: e.target.value })}>
          {["bot", ...ws.statuses].map((s) => <option key={s} value={s}>{STATUS_LABEL[s] || s}</option>)}
        </select></label>
        <label>Assignee <select className="select sm" id="mAssignee" disabled={!canReply} value={c.assigneeId || ""} onChange={(e) => put({ assigneeId: e.target.value || null })}>
          <option value="">Unassigned</option>
          {assignable.map((m) => <option key={m.userId} value={m.userId}>{m.user?.name}{m.online ? " ●" : ""}</option>)}
        </select></label>
        <label>Team <select className="select sm" id="mTeam" disabled={!canReply} value={c.teamId || ""} onChange={(e) => put({ teamId: e.target.value || null })}>
          <option value="">None</option>
          {ws.teams.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select></label>
        <label>Priority <select className="select sm" id="mPriority" disabled={!canReply} value={c.priority} onChange={(e) => put({ priority: e.target.value })}>
          {["low", "normal", "high", "urgent"].map((p) => <option key={p}>{p}</option>)}
        </select></label>
        <div className="tags">
          {ws.tags.map((t: string) => (
            <button key={t} className={`tag ${c.tags.includes(t) ? "on" : ""}`} data-tag={t} disabled={!canReply}
              onClick={() => put({ tags: c.tags.includes(t) ? c.tags.filter((x: string) => x !== t) : [...c.tags, t] })}>{t}</button>
          ))}
        </div>
      </div>
      {c.handoff ? (
        <div className="handoff-note">
          <b>Handed off</b> by {c.handoff.by === "ai" ? "AI" : c.handoff.by} {ago(c.handoff.at)} · {c.handoff.reason || ""}
          {c.handoff.summary ? <div>{c.handoff.summary}</div> : null}
          {external ? (
            <div className="hint">
              Ticket in {catalog.helpdeskTargets[external.target]?.label || external.target}:{" "}
              {external.ok
                ? (external.url ? <a href={external.url} target="_blank" rel="noopener">#{String(external.id || "created")} ↗</a> : `#${String(external.id || "created")}`)
                : <span className="error">failed: {external.error || ""}</span>}
            </div>
          ) : null}
        </div>
      ) : null}
      {promises.filter(isCurrent).slice(-3).map((p) => (
        <div key={p.id} className={`promise-strip ${promiseTone(p)}`}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round"><path d="M20.500 11.500a8.500 8.500 0 1 1-4.600-7" /><path d="M8.500 11.500l3 3L21 5" /></svg>
          <div className="t"><b>{p.what}</b> · {dueLabel(p)}</div>
          {canReply && p.status !== "kept" ? <>
            <button className="btn ghost sm" onClick={() => moveDialog(p, loadPromises)}>Move</button>
            <button className="btn sm" onClick={() => putPromise(p.id, { status: "kept" }).then(() => { toast("Marked as kept"); loadPromises(); }).catch(fail)}>Mark kept</button>
          </> : null}
        </div>
      ))}
      <div className="transcript" id="tx" ref={tx}>
        {timeline.map((t) => t.kind === "note"
          ? <div key={t.n.id} className="t-note"><b>{t.n.author}</b> · internal note · {ago(t.n.at)}<div>{t.n.content}</div></div>
          : <Msg key={t.m.id || t.at} m={t.m} />)}
        {c.csat ? <div className="t-system">Customer rated this conversation {"★".repeat(c.csat.score)}{"☆".repeat(5 - c.csat.score)}{c.csat.comment ? ` · “${c.csat.comment}”` : ""}</div> : null}
      </div>
      {canReply ? (
        <div className={`composer-box ${mode === "note" ? "note" : ""}`}>
          <div className="seg sm" id="mode">
            <button className={mode === "reply" ? "on" : ""} data-m="reply" onClick={() => setMode("reply")}>Reply</button>
            <button className={mode === "note" ? "on" : ""} data-m="note" onClick={() => setMode("note")}>Internal note</button>
          </div>
          <textarea className="textarea" id="reply" aria-label="Reply" rows={2} value={reply} onChange={(e) => setReply(e.target.value)}
            placeholder={mode === "note" ? "Only your team sees notes…" : ai ? "Replying takes over from the AI…" : "Write a reply…"}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(false); }} />
          <div className="row wrap gap-1.5">
            <select className="select sm max-w-45" id="macro" value="" onChange={(e) => {
              const m = ws.macros.find((x: any) => x.id === e.target.value);
              if (m) setReply((r) => (r ? r + "\n" : "") + m.body);
            }}>
              <option value="">Insert macro…</option>
              {ws.macros.map((m: any) => <option key={m.id} value={m.id}>{m.title}</option>)}
            </select>
            {([["draft", "✦ Draft reply"], ["improve", "✦ Improve"], ["summary", "✦ Summarize"]] as const).map(([k, l]) => (
              <button key={k} className="btn ghost sm" data-assist={k} disabled={!!assisting} onClick={() => assist(k)}>{assisting === k ? <span className="spin" /> : l}</button>
            ))}
            <span className="spacer" />
            <button className="btn sm" id="sendResolve" onClick={() => send(true)}>Send &amp; resolve</button>
            <button className="btn primary sm" id="send" onClick={() => send(false)}>Send</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Msg({ m }: { m: any }) {
  const [showTrace, setShowTrace] = useState(false);
  if (m.role === "system") return <div className="t-system">{m.content}</div>;
  const author = m.role === "user" ? "Customer" : m.role === "human" ? (m.author?.name || "Teammate") : "AI";
  const t = m.trace;
  return (
    <div className={`t-msg ${m.role}`}>
      <div className="b">
        {m.role === "user"
          ? String(m.content).split("\n").map((line, i, all) => <span key={i}>{line}{i < all.length - 1 ? <br /> : null}</span>)
          : <span dangerouslySetInnerHTML={{ __html: markdown(m.content) }} />}
        {(m.ui || []).map((u: any, i: number) => <div key={i} className="ui-summary">▣ {u.type}{u.title ? `: ${u.title}` : ""}</div>)}
      </div>
      <div className="f">
        <span>{author} · {new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        {m.sources?.length ? <span>Sources: {m.sources.map((s: any) => s.title).join(", ")}</span> : m.role === "assistant" ? <span>No matching knowledge</span> : null}
        {t?.delivery?.ok === false ? <span className="error">Not delivered: {t.delivery.error}</span> : null}
        {m.rating ? <span>{m.rating === "up" ? "👍" : "👎"}</span> : null}
        {t && (t.provider || t.tools?.length || t.error) ? (
          <>
            <button className="linkish" data-trace onClick={() => setShowTrace((v) => !v)}>trace</button>
            <div className="trace-pop" hidden={!showTrace}>
              {t.provider || ""} {t.model || ""} · {t.ms ? (t.ms / 1000).toFixed(1) + "s" : ""}
              {(t.tools || []).map((x: any, i: number) => <div key={i}>▸ <b>{x.tool}</b> {JSON.stringify(x.args || {}).slice(0, 140)} → {String(x.result).slice(0, 200)}</div>)}
              {t.error ? <div className="error">{t.error}</div> : null}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
