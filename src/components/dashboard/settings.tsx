"use client";
// Workspace settings: general, members & roles, helpdesk, API & MCP, webhooks, billing, audit log, profile.
import Link from "next/link";
import { useRef, useState } from "react";
import { ago, api, fmt, readForm, setWs } from "./core";
import { PageError, useDash, useLoad } from "./context";
import { Field, ICON, Input, Select, Toggle, confirmDialog, copy, fail, modal, toast } from "./ui";

const SECTIONS: [string, string, string | null][] = [["general", "General", "settings.manage"], ["members", "Members & roles", "inbox.view"], ["helpdesk", "Helpdesk", "settings.manage"], ["api", "API & MCP", "api.manage"], ["webhooks", "Webhooks", "api.manage"], ["billing", "Plan & usage", "billing.manage"], ["audit", "Audit log", "audit.view"], ["profile", "Profile", null]];

export function Settings({ section }: { section: string }) {
  const { can } = useDash();
  const allowed = SECTIONS.filter(([, , p]) => !p || can(p));
  const sec = allowed.some(([k]) => k === section) ? section : allowed[0]?.[0] || "profile";
  const View = { general: General, members: Members, helpdesk: Helpdesk, api: ApiSection, webhooks: Webhooks, billing: Billing, audit: Audit, profile: Profile }[sec] || Profile;
  return (
    <>
      <header className="top">
        <div className="top-row"><h1 className="display">Settings</h1></div>
        <nav className="tabs">{allowed.map(([k, l]) => <Link key={k} className={`tab ${k === sec ? "active" : ""}`} href={`/app/settings/${k}`}>{l}</Link>)}</nav>
      </header>
      <section className="page" id="page"><View key={sec} /></section>
    </>
  );
}

function useSaveWs() {
  const { refreshMe } = useDash();
  return async (patch: Record<string, unknown>, msg = "Saved") => {
    const w = await api("PUT", "/api/workspace", patch);
    await refreshMe();
    toast(msg);
    return w;
  };
}

// ---------------- General ----------------
const DAYS: [string, string][] = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
function General() {
  const { me } = useDash();
  const saveWs = useSaveWs();
  const root = useRef<HTMLDivElement>(null);
  const w = me.workspace;
  const [tzs] = useState(() => ["UTC", ...((Intl as any).supportedValuesOf?.("timeZone") || []).filter((z: string) => z !== "UTC")]); // browsers omit plain "UTC"
  const save = () => {
    const el = root.current!;
    const f = readForm(el);
    f.privacy.retentionDays = Number(f.privacy.retentionDays);
    const q = (s: string) => el.querySelector<HTMLInputElement>(s)!;
    f.schedule.days = Object.fromEntries(DAYS.map(([d]) => [d, q(`[data-day=${d}]`).checked ? [[q(`[data-from=${d}]`).value, q(`[data-to=${d}]`).value]] : []]));
    saveWs(f, "Settings saved").catch(fail);
  };
  const del = () => modal({
    title: "Delete workspace",
    body: <><p className="mt-0 mb-3">Type <b>{w.name}</b> to confirm.</p><input className="input" id="dn" /></>,
    actions: [{ label: "Cancel" }, {
      label: "Delete everything", kind: "danger", run: async (el) => {
        if (el.querySelector<HTMLInputElement>("#dn")!.value !== w.name) throw new Error("Name doesn't match");
        await api("DELETE", "/api/workspace"); setWs(null); location.replace("/app");
      },
    }],
  });
  return (
    <div className="stack narrow" ref={root}>
      <div className="card card-pad stack"><h2>Workspace</h2><Field label="Name"><Input k="name" value={w.name} /></Field></div>
      <div className="card card-pad stack"><h2>Branding</h2>
        <Toggle k="whiteLabel" checked={w.whiteLabel} title="Remove “Powered by Beyond”" sub="Show your own brand in the chat footer instead (Standard plan and up when billing is on)." />
        <div className="grid-2 even">
          <Field label="Brand name"><Input k="branding.name" value={w.branding?.name} placeholder="Acme" /></Field>
          <Field label="Brand link"><Input k="branding.url" value={w.branding?.url} placeholder="https://acme.com" /></Field>
        </div>
      </div>
      <div className="card card-pad stack"><h2>Business hours</h2>
        <p className="sub m-0">Outside these hours, handoffs become offline tickets: the visitor leaves an email and the team replies later.</p>
        <Toggle k="schedule.enabled" checked={w.schedule.enabled} title="Use business hours" sub="When off, handoffs go live whenever a teammate is online." />
        <Field label="Time zone"><Select k="schedule.timezone" value={w.schedule.timezone} options={tzs.map((z: string) => [z, z])} /></Field>
        <div className="hours">
          {DAYS.map(([d, l]) => {
            const r = w.schedule.days[d]?.[0];
            return (
              <div key={d} className="hour-row">
                <label className="chk"><input type="checkbox" data-day={d} defaultChecked={!!r} /> {l}</label>
                <input className="input sm" type="time" data-from={d} defaultValue={r?.[0] || "09:00"} /><span>–</span>
                <input className="input sm" type="time" data-to={d} defaultValue={r?.[1] || "17:00"} />
              </div>
            );
          })}
        </div>
      </div>
      <div className="card card-pad stack"><h2>Notifications</h2>
        <Field label="Slack webhook for new handoffs" hint="Your team gets a Slack message whenever a conversation needs a human."><Input k="notifications.slackWebhook" value={w.notifications?.slackWebhook} placeholder="https://hooks.slack.com/services/…" /></Field>
      </div>
      <div className="card card-pad stack"><h2>Privacy &amp; data</h2>
        <Toggle k="privacy.redactPII" checked={w.privacy?.redactPII} title="Redact personal data in transcripts" sub="Emails, phone numbers and card numbers in customer messages are masked before they're stored. Leads you capture are kept." />
        <Field label="Delete conversations after"><Select k="privacy.retentionDays" value={w.privacy?.retentionDays || 0} options={[[0, "Never"], [30, "30 days"], [90, "90 days"], [180, "180 days"], [365, "1 year"]]} /></Field>
        <Toggle k="auditsEnabled" checked={w.auditsEnabled !== false} title="Daily knowledge audits" sub="Backstage checks yesterday's unanswered questions and drafts Q&A suggestions for review." />
      </div>
      <div className="card card-pad stack"><h2>Single sign-on (SSO)</h2>
        {me.ssoConfigured ? (
          <>
            <p className="sub m-0">OIDC SSO is configured on this server. Let people from your company domain join automatically.</p>
            <Toggle k="sso.enabled" checked={w.sso?.enabled} title="Allow SSO sign-up for this workspace" />
            <div className="grid-2 even">
              <Field label="Company email domain"><Input k="sso.allowedDomain" value={w.sso?.allowedDomain} placeholder="acme.com" /></Field>
              <Field label="Default role"><Select k="sso.defaultRole" value={w.sso?.defaultRole || "member"} options={Object.entries(me.roles).filter(([k]) => k !== "owner").map(([k, r]) => [k, r.name])} /></Field>
            </div>
          </>
        ) : (
          <p className="sub m-0">Set <code>OIDC_ISSUER</code>, <code>OIDC_CLIENT_ID</code> and <code>OIDC_CLIENT_SECRET</code> in the server environment to enable SSO with Okta, Microsoft Entra ID, Google Workspace, Auth0 or any OpenID Connect provider. Redirect URI: <code>{typeof location === "undefined" ? "" : location.origin}/auth/sso/callback</code></p>
        )}
      </div>
      <div className="row sticky-save"><span className="spacer" /><button className="btn primary" id="save" onClick={save}>Save settings</button></div>
      {me.role === "owner" ? (
        <div className="card card-pad danger-zone row wrap">
          <div className="flex-1 min-w-60"><h2>Delete workspace</h2><p className="sub m-0">Deletes all agents, conversations, leads and members.</p></div>
          <button className="btn danger" id="delWs" onClick={del}>Delete workspace</button>
        </div>
      ) : null}
    </div>
  );
}

// ---------------- Members & roles ----------------
function Members() {
  const { me, can, setMembers, refreshMe } = useDash();
  const saveWs = useSaveWs();
  const { data, error, reload } = useLoad(async () => {
    const r = await api<{ members: any[]; invites: any[] }>("GET", "/api/workspace/members");
    setMembers(r.members);
    return r;
  }, []);
  const rolesRoot = useRef<HTMLDivElement>(null);
  if (error) return <PageError message={error} />;
  if (!data) return null;
  const { members: list, invites } = data;
  const roles = me.roles;
  const manage = can("members.manage");
  const perms = me.allPermissions;
  const custom = me.workspace.customRoles;

  const setRole = async (id: string, role: string) => {
    try { await api("PUT", `/api/workspace/members/${id}`, { role }); toast("Role updated"); }
    catch (e) { fail(e); }
    reload();
  };
  const remove = async (id: string) => {
    if (!(await confirmDialog("Remove member?", "They lose access to this workspace immediately.", "Remove"))) return;
    try { await api("DELETE", `/api/workspace/members/${id}`); reload(); } catch (e) { fail(e); }
  };
  const revoke = (id: string) => api("DELETE", `/api/workspace/invites/${id}`).then(reload).catch(fail);
  const invite = () => modal({
    title: "Invite a teammate",
    body: <div className="stack"><Field label="Email"><Input k="email" type="email" placeholder="sam@acme.com" /></Field><Field label="Role"><Select k="role" value="support" options={Object.entries(roles).map(([k, r]) => [k, r.name])} /></Field></div>,
    actions: [{ label: "Cancel" }, {
      label: "Create invite link", kind: "primary", run: async (el) => {
        const r = await api("POST", "/api/workspace/invites", readForm(el));
        modal({ title: "Invite link", body: <><p className="sub">Send this link to your teammate. It works once and expires in 14 days.</p><div className="row"><input className="input mono flex-1" readOnly value={r.link} /><button className="btn" id="cp" onClick={() => copy(r.link)}>Copy</button></div></> });
        reload();
      },
    }],
  });
  const addRole = () => modal({
    title: "New custom role",
    body: <Field label="Role name"><Input k="name" placeholder="Tier 2 support" /></Field>,
    actions: [{ label: "Cancel" }, {
      label: "Create", kind: "primary", run: async (el) => {
        await saveWs({ customRoles: [...custom, { name: readForm(el).name, permissions: ["agents.view", "inbox.view", "inbox.reply"] }] }, "Role created. Tick its permissions below.");
      },
    }],
  });
  const saveRoles = async () => {
    const boxes = [...rolesRoot.current!.querySelectorAll<HTMLInputElement>("[data-cr]")];
    const next = custom.map((r: any) => ({ ...r, permissions: boxes.filter((c) => c.dataset.cr === r.id && c.checked).map((c) => c.dataset.p) }));
    try { await saveWs({ customRoles: next }, "Roles saved"); await refreshMe(); } catch (e) { fail(e); }
  };

  return (
    <div className="stack">
      <div className="card">
        <div className="card-pad row pb-2.5"><h2 className="flex-1">Members</h2>{manage ? <button className="btn primary sm" id="invite" onClick={invite}>{ICON.plus} Invite</button> : null}</div>
        <table className="table">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th /></tr></thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.id}>
                <td><b>{m.user?.name}</b>{m.userId === me.user.id ? <> <span className="hint">(you)</span></> : null}</td>
                <td>{m.user?.email}</td>
                <td>{manage
                  ? <select className="select sm" defaultValue={m.role} onChange={(e) => setRole(m.id, e.target.value)}>{Object.entries(roles).map(([k, r]) => <option key={k} value={k}>{r.name}</option>)}</select>
                  : roles[m.role]?.name || m.role}</td>
                <td>{m.online ? <span className="pill ok">Online</span> : <span className="hint m-0">Offline</span>}</td>
                <td className="actions-cell">{manage && m.userId !== me.user.id ? <button className="btn ghost sm danger" onClick={() => remove(m.id)}>Remove</button> : null}</td>
              </tr>
            ))}
            {invites.map((i) => (
              <tr key={i.id} className="muted-row">
                <td><i>Invited</i></td><td>{i.email}</td><td>{roles[i.role]?.name || i.role}</td>
                <td><span className="hint m-0">expires {ago(new Date(i.expiresAt).toISOString()).replace(" ago", "")}</span></td>
                <td className="actions-cell">{manage ? <button className="btn ghost sm" onClick={() => revoke(i.id)}>Revoke</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="card card-pad" ref={rolesRoot}>
        <div className="row"><h2 className="flex-1">Roles</h2>{manage ? <button className="btn sm" id="addRole" onClick={addRole}>{ICON.plus} Custom role</button> : null}</div>
        <div className="table-wrap">
          <table className="table perm-table">
            <thead><tr><th>Permission</th>{Object.entries(roles).map(([k, r]) => <th key={k}>{r.name}</th>)}</tr></thead>
            <tbody>
              {Object.entries(perms).map(([p, label]) => (
                <tr key={p}>
                  <td>{label}</td>
                  {Object.entries(roles).map(([k, r]) => (
                    <td key={k}>{custom.some((c: any) => c.id === k) && manage
                      ? <input type="checkbox" data-cr={k} data-p={p} defaultChecked={r.permissions.includes(p)} />
                      : r.permissions.includes(p) ? "✓" : ""}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {custom.length && manage ? <div className="row mt-3"><span className="spacer" /><button className="btn primary sm" id="saveRoles" onClick={saveRoles}>Save custom roles</button></div> : null}
      </div>
    </div>
  );
}

// ---------------- Helpdesk ----------------
const CHANNELS = ["web", "whatsapp", "messenger", "instagram", "slack", "telegram", "email", "voice", "sms", "api"];
function Helpdesk() {
  const { me, members, agents } = useDash();
  const saveWs = useSaveWs();
  const w = me.workspace;
  const [teams, setTeams] = useState<any[]>(() => structuredClone(w.teams));
  const [rules, setRules] = useState<any[]>(() => structuredClone(w.rules));
  const [macros, setMacros] = useState<any[]>(() => structuredClone(w.macros));
  const [tags, setTags] = useState(w.tags.join(", "));
  const [statuses, setStatuses] = useState(w.statuses.filter((s: string) => !["open", "pending", "resolved", "closed"].includes(s)).join(", "));
  const people = members.filter((m) => m.role !== "viewer");
  const upd = <T,>(set: (f: (l: T[]) => T[]) => void, i: number, patch: Partial<T>) => set((l) => l.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const del = <T,>(set: (f: (l: T[]) => T[]) => void, i: number) => set((l) => l.filter((_, j) => j !== i));
  const split = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
  const clean = (o: Record<string, string>) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v));

  const save = async () => {
    try {
      const w2 = await saveWs({ teams, macros, tags: split(tags), statuses: split(statuses) }, "Saved");
      setTeams(structuredClone(w2.teams)); setMacros(structuredClone(w2.macros));
      const w3 = await saveWs({ rules: rules.map((r) => ({ ...r, match: clean(r.match), then: clean(r.then) })) }, "Helpdesk saved");
      setRules(structuredClone(w3.rules));
    } catch (e) { fail(e); }
  };

  return (
    <div className="stack">
      <div className="grid-2 even">
        <div className="card card-pad stack"><h2>Tags</h2><Field label="Tags (comma separated)"><input className="input" id="tags" value={tags} onChange={(e) => setTags(e.target.value)} /></Field></div>
        <div className="card card-pad stack"><h2>Custom statuses</h2>
          <Field label="Extra statuses (comma separated)" hint="Built in: open, pending, resolved, closed."><input className="input" id="statuses" value={statuses} onChange={(e) => setStatuses(e.target.value)} placeholder="waiting on customer, escalated to billing" /></Field>
        </div>
      </div>
      <div className="card card-pad">
        <div className="row"><h2 className="flex-1">Teams</h2><button className="btn sm" id="addTeam" onClick={() => setTeams((l) => [...l, { name: "New team", memberIds: [] }])}>{ICON.plus} Team</button></div>
        <p className="sub">Routing rules can send tickets to a team. Tickets go round-robin to online members first.</p>
        <div className="stack">
          {teams.length ? teams.map((t, i) => (
            <div key={t.id || `n${i}`} className="team">
              <input className="input max-w-55" value={t.name} onChange={(e) => upd(setTeams, i, { name: e.target.value })} />
              <div className="people">
                {people.map((m) => (
                  <label key={m.userId} className="chk"><input type="checkbox" checked={t.memberIds.includes(m.userId)}
                    onChange={(e) => upd(setTeams, i, { memberIds: e.target.checked ? [...t.memberIds, m.userId] : t.memberIds.filter((x: string) => x !== m.userId) })} /> {m.user?.name}</label>
                ))}
              </div>
              <button className="btn ghost sm danger" aria-label="Remove team" onClick={() => del(setTeams, i)}>{ICON.trash}</button>
            </div>
          )) : <div className="hint">No teams yet.</div>}
        </div>
      </div>
      <div className="card card-pad">
        <div className="row"><h2 className="flex-1">Routing rules</h2><button className="btn sm" id="addRule" onClick={() => setRules((l) => [...l, { name: "New rule", enabled: true, event: "escalated", match: {}, then: {} }])}>{ICON.plus} Rule</button></div>
        <p className="sub">Run automatically when a conversation starts or is handed off. Rules run in order.</p>
        <div className="stack">
          {rules.length ? rules.map((r, i) => {
            const m = (k: string, v: string) => upd(setRules, i, { match: { ...r.match, [k]: v } });
            const th = (k: string, v: string) => upd(setRules, i, { then: { ...r.then, [k]: v } });
            return (
              <div key={r.id || `n${i}`} className="rule">
                <div className="row wrap">
                  <input className="input max-w-60" value={r.name} placeholder="Rule name" onChange={(e) => upd(setRules, i, { name: e.target.value })} />
                  <label className="chk"><input type="checkbox" checked={r.enabled !== false} onChange={(e) => upd(setRules, i, { enabled: e.target.checked })} /> enabled</label>
                  <span className="spacer" />
                  <button className="btn ghost sm danger" aria-label="Remove rule" onClick={() => del(setRules, i)}>{ICON.trash}</button>
                </div>
                <div className="rule-grid">
                  <span className="eyebrow">When</span>
                  <select className="select" value={r.event} onChange={(e) => upd(setRules, i, { event: e.target.value })}><option value="escalated">handed to a human</option><option value="created">a conversation starts</option></select>
                  <span className="eyebrow">and</span>
                  <select className="select" value={r.match?.agentId || ""} onChange={(e) => m("agentId", e.target.value)}><option value="">any agent</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
                  <select className="select" value={r.match?.channel || ""} onChange={(e) => m("channel", e.target.value)}><option value="">any channel</option>{CHANNELS.map((c) => <option key={c}>{c}</option>)}</select>
                  <input className="input" value={r.match?.keyword || ""} placeholder="message mentions… (comma separated)" onChange={(e) => m("keyword", e.target.value)} />
                  <span className="eyebrow">then</span>
                  <select className="select" value={r.then?.teamId || ""} onChange={(e) => th("teamId", e.target.value)}><option value="">no team</option>{teams.filter((t) => t.id).map((t) => <option key={t.id} value={t.id}>team: {t.name}</option>)}</select>
                  <select className="select" value={r.then?.assignTo || ""} onChange={(e) => th("assignTo", e.target.value)}><option value="">no assignee</option>{people.map((p) => <option key={p.userId} value={p.userId}>assign: {p.user?.name}</option>)}</select>
                  <select className="select" value={r.then?.addTag || ""} onChange={(e) => th("addTag", e.target.value)}><option value="">no tag</option>{w.tags.map((t: string) => <option key={t}>{t}</option>)}</select>
                  <select className="select" value={r.then?.priority || ""} onChange={(e) => th("priority", e.target.value)}><option value="">keep priority</option>{["low", "normal", "high"].map((p) => <option key={p}>{p}</option>)}</select>
                </div>
              </div>
            );
          }) : <div className="hint">No rules yet. Example: when handed off and the message mentions “refund”, tag billing and send to the Billing team.</div>}
        </div>
      </div>
      <div className="card card-pad">
        <div className="row"><h2 className="flex-1">Macros</h2><button className="btn sm" id="addMacro" onClick={() => setMacros((l) => [...l, { title: "", body: "" }])}>{ICON.plus} Macro</button></div>
        <p className="sub">Saved replies your team can insert from the inbox.</p>
        <div className="stack">
          {macros.map((m, i) => (
            <div key={m.id || `n${i}`} className="macro">
              <input className="input" value={m.title} placeholder="Title" onChange={(e) => upd(setMacros, i, { title: e.target.value })} />
              <textarea className="textarea" rows={2} value={m.body} onChange={(e) => upd(setMacros, i, { body: e.target.value })} />
              <button className="btn ghost sm danger" aria-label="Remove macro" onClick={() => del(setMacros, i)}>{ICON.trash}</button>
            </div>
          ))}
        </div>
      </div>
      <div className="row sticky-save"><span className="spacer" /><button className="btn primary" id="save" onClick={save}>Save helpdesk settings</button></div>
    </div>
  );
}

// ---------------- API & MCP ----------------
const API_ROUTES: [string, string, string][] = [
  ["POST", "/chat", "Send a message as a customer. Body: {agentId, message, conversationId?, contact?, stream?}. Returns {conversationId, reply, sources, ui, waitingForHuman}. stream:true returns server-sent events."],
  ["GET", "/agents", "List agents."], ["GET", "/conversations", "List conversations. Query: agentId, status, limit."], ["GET", "/conversations/:id", "Full transcript."],
  ["POST", "/conversations/:id/messages", "Reply as a human teammate. Body: {content, authorName?}."], ["PATCH", "/conversations/:id", "Update {status, tags}."],
  ["POST", "/calls", "Have an agent phone a customer (Twilio). Body: {agentId, to: \"+14155550123\", purpose, name?}. Returns {conversationId, callSid}."],
  ["GET", "/leads", "Captured leads."], ["GET", "/analytics", "Metrics. Query: agentId, days."],
  ["POST", "/agents/:id/sources", "Add knowledge: {type:'qa',question,answer} | {type:'text',title,content} | {type:'url',url}."], ["DELETE", "/agents/:id/sources/:sourceId", "Remove knowledge."],
];
function ApiSection() {
  const { agents } = useDash();
  const { data: keys, error, reload } = useLoad(() => api<any[]>("GET", "/api/workspace/keys"), []);
  if (error) return <PageError message={error} />;
  if (!keys) return null;
  const o = location.origin;
  const agentId = agents[0]?.id || "agt_…";
  const revoke = async (id: string) => {
    if (!(await confirmDialog("Revoke key?", "Apps using it stop working immediately.", "Revoke"))) return;
    try { await api("DELETE", `/api/workspace/keys/${id}`); reload(); } catch (e) { fail(e); }
  };
  const newKey = () => modal({
    title: "New API key",
    body: <Field label="Name"><Input k="name" placeholder="Production server" /></Field>,
    actions: [{ label: "Cancel" }, {
      label: "Create key", kind: "primary", run: async (el) => {
        const r = await api("POST", "/api/workspace/keys", readForm(el));
        modal({ title: "Copy your key now", body: <><p className="sub">You won&apos;t see it again.</p><div className="row"><input className="input mono flex-1" readOnly value={r.key} /><button className="btn" id="cp" onClick={() => copy(r.key)}>Copy</button></div></> });
        reload();
      },
    }],
  });
  return (
    <div className="stack">
      <div className="card">
        <div className="card-pad row pb-2.5">
          <div className="flex-1"><h2>API keys</h2><p className="sub m-0">Keys have full access to this workspace. Keep them on your server.</p></div>
          <button className="btn primary sm" id="newKey" onClick={newKey}>{ICON.plus} New key</button>
        </div>
        <table className="table">
          <thead><tr><th>Name</th><th>Key</th><th>Created</th><th>Last used</th><th /></tr></thead>
          <tbody>
            {keys.length ? keys.map((k) => (
              <tr key={k.id}><td><b>{k.name}</b></td><td className="mono">{k.prefix}…</td><td>{ago(k.createdAt)}</td><td>{k.lastUsedAt ? ago(k.lastUsedAt) : "never"}</td>
                <td className="actions-cell"><button className="btn ghost sm danger" onClick={() => revoke(k.id)}>Revoke</button></td></tr>
            )) : <tr><td colSpan={5} className="hint">No keys yet.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="card card-pad"><h2>Connect Claude, ChatGPT or any MCP client</h2>
        <p className="sub">Run your customer operation from the AI you already use: ask agents, read and answer tickets, check analytics, add knowledge.</p>
        <div className="grid-2 even">
          <div><span className="eyebrow">Claude Code</span><div className="code">{`claude mcp add --transport http beyond ${o}/mcp \\\n  --header "Authorization: Bearer byd_YOUR_KEY"`}</div></div>
          <div><span className="eyebrow">Any MCP client (JSON)</span><div className="code">{JSON.stringify({ mcpServers: { beyond: { type: "http", url: `${o}/mcp`, headers: { Authorization: "Bearer byd_YOUR_KEY" } } } }, null, 2)}</div></div>
        </div>
        <p className="hint">Tools: list_agents · ask_agent · list_conversations · get_conversation · reply_to_conversation · set_conversation_status · place_call · list_leads · get_analytics · add_knowledge. Claude.ai and ChatGPT connectors need a public HTTPS URL.</p>
      </div>
      <div className="card card-pad"><h2>REST API</h2>
        <p className="sub">Base URL <code>{o}/api/v1</code> · Header <code>Authorization: Bearer byd_…</code> · 120 requests/minute per key.</p>
        <table className="table api-table"><tbody>
          {API_ROUTES.map(([m, p, d]) => <tr key={m + p}><td><span className={`method ${m.toLowerCase()}`}>{m}</span></td><td className="mono">{p}</td><td>{d}</td></tr>)}
        </tbody></table>
        <div className="code mt-3">{`curl ${o}/api/v1/chat \\\n  -H "Authorization: Bearer byd_…" -H "Content-Type: application/json" \\\n  -d '{"agentId":"${agentId}","message":"Where is my order 1001?","contact":{"email":"ana@example.com"}}'`}</div>
      </div>
    </div>
  );
}

// ---------------- Webhooks ----------------
function Webhooks() {
  const { catalog } = useDash();
  const { data, error, reload } = useLoad(() => api<{ hooks: any[]; deliveries: any[] }>("GET", "/api/workspace/webhooks"), []);
  if (error) return <PageError message={error} />;
  if (!data) return null;
  const events: Record<string, string> = catalog.webhookEvents;
  const del = async (id: string) => {
    if (!(await confirmDialog("Delete endpoint?", "Beyond stops sending events to it.", "Delete"))) return;
    try { await api("DELETE", `/api/workspace/webhooks/${id}`); reload(); } catch (e) { fail(e); }
  };
  const add = () => modal({
    title: "Add webhook endpoint",
    body: (
      <div className="stack">
        <Field label="URL"><Input k="url" placeholder="https://yourapp.com/beyond-webhook" /></Field>
        <div><label className="label">Events</label>
          <div className="stack gap-1.5">
            <label className="chk"><input type="checkbox" data-ev="*" defaultChecked /> All events</label>
            {Object.entries(events).map(([k, l]) => <label key={k} className="chk"><input type="checkbox" data-ev={k} /> <span className="mono">{k}</span> <span className="hint m-0">{l}</span></label>)}
          </div>
        </div>
      </div>
    ),
    actions: [{ label: "Cancel" }, {
      label: "Add", kind: "primary", run: async (el) => {
        const evs = [...el.querySelectorAll<HTMLInputElement>("[data-ev]")].filter((c) => c.checked).map((c) => c.dataset.ev);
        await api("POST", "/api/workspace/webhooks", { url: readForm(el).url, events: evs });
        reload();
      },
    }],
  });
  return (
    <div className="stack">
      <div className="card">
        <div className="card-pad row pb-2.5">
          <div className="flex-1"><h2>Webhooks</h2><p className="sub m-0">Beyond POSTs JSON to your URL when things happen. Verify <code>X-Beyond-Signature: t=…,v1=…</code> = HMAC-SHA256(secret, &quot;t.body&quot;). Failed deliveries retry 3 times.</p></div>
          <button className="btn primary sm" id="newHook" onClick={add}>{ICON.plus} Add endpoint</button>
        </div>
        {data.hooks.length ? data.hooks.map((h) => (
          <div key={h.id} className="source">
            <div className="grow"><div className="t mono">{h.url}</div>
              <div className="d">{h.events.includes("*") ? "All events" : h.events.join(", ")} · secret <span className="mono">{h.secret.slice(0, 12)}…</span> <button className="linkish" onClick={() => copy(h.secret)}>copy</button></div>
            </div>
            <label className="switch mini"><input type="checkbox" defaultChecked={h.enabled} aria-label="Enabled" onChange={(e) => api("PUT", `/api/workspace/webhooks/${h.id}`, { enabled: e.target.checked }).catch(fail)} /></label>
            <button className="btn ghost sm danger" aria-label="Delete endpoint" onClick={() => del(h.id)}>{ICON.trash}</button>
          </div>
        )) : <div className="empty">No endpoints yet.</div>}
      </div>
      <div className="card">
        <div className="card-pad pb-2"><h2>Recent deliveries</h2></div>
        <table className="table">
          <thead><tr><th>Event</th><th>Result</th><th>Attempt</th><th>When</th></tr></thead>
          <tbody>
            {data.deliveries.length ? data.deliveries.map((d, i) => (
              <tr key={d.id || i}><td className="mono">{d.event}</td><td>{d.error ? <span className="error">{d.error}</span> : <span className="pill ok">{d.status}</span>}</td><td>{d.attempt}</td><td>{ago(d.at)}</td></tr>
            )) : <tr><td colSpan={4} className="hint">Nothing sent yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---------------- Billing ----------------
function Billing() {
  const { me, refreshMe } = useDash();
  const root = useRef<HTMLDivElement>(null);
  const w = me.workspace, cr = w.credits, plans = me.plans;
  const portal = async () => { try { const r = await api("POST", "/api/workspace/billing/portal"); if (r.url) location.assign(r.url); } catch (e) { fail(e); } };
  const saveAr = async () => {
    const v = (id: string) => root.current!.querySelector<HTMLInputElement>(`#${id}`)!;
    try {
      await api("PUT", "/api/workspace/billing/auto-recharge", { enabled: v("arOn").checked, threshold: v("arTh").value, credits: v("arCr").value, maxPerMonth: v("arMax").value });
      await refreshMe(); toast("Auto-recharge saved");
    } catch (e) { fail(e); }
  };
  const topup = async (n: number) => {
    try {
      const r = await api("POST", "/api/workspace/billing/topup", { credits: n });
      if (r.checkoutUrl) location.assign(r.checkoutUrl);
      else { await refreshMe(); toast(`Added ${fmt(r.entry.credits)} credits`); }
    } catch (e) { fail(e); }
  };
  const choose = async (plan: string) => {
    try {
      const r = await api("POST", "/api/workspace/billing/plan", { plan });
      if (r.checkoutUrl) location.assign(r.checkoutUrl);
      else { await refreshMe(); toast("Plan updated"); }
    } catch (e) { fail(e); }
  };
  return (
    <div className="stack" ref={root}>
      <div className="card card-pad">
        <div className="row">
          <div className="flex-1"><h2>Usage this period</h2>
            <p className="sub m-0">Each AI reply uses one message credit. {cr.metered ? null : <><b>Metering is off</b> on this self-hosted server, so limits aren&apos;t enforced. Set <code>BEYOND_METERED=1</code> to enforce them.</>}</p>
          </div>
          <span className="pill">{cr.planName} plan</span>
          {cr.stripe && w.hasStripeCustomer ? <button className="btn sm" onClick={portal}>Manage billing</button> : null}
        </div>
        <div className="meter"><i style={{ width: `${Math.min(100, (cr.used / cr.limit) * 100)}%` }} /></div>
        <div className="row"><b>{fmt(cr.used)}</b><span className="hint m-0">of {fmt(cr.limit)} credits · resets {new Date(new Date(cr.periodStart).getTime() + 30 * 864e5).toLocaleDateString()}</span></div>
      </div>
      <div className="plans">
        {Object.entries(plans).map(([k, p]: [string, any]) => (
          <div key={k} className={`card card-pad plan ${w.plan === k ? "current" : ""}`}>
            <div className="eyebrow">{p.name}</div>
            <div className="price">{p.price === null ? "Custom" : <>${p.price}<small>/mo</small></>}</div>
            <ul className="plain">
              <li>{fmt(p.credits)} message credits</li>
              <li>{p.agents >= 1000 ? "Unlimited" : p.agents} agent{p.agents > 1 ? "s" : ""}</li>
              <li>{p.members >= 1000 ? "Unlimited" : p.members} member{p.members > 1 ? "s" : ""}</li>
              <li>{p.whiteLabel ? "Remove Beyond branding" : "Beyond branding"}</li>
            </ul>
            {w.plan === k ? <button className="btn" disabled>Current plan</button> : <button className={`btn ${k === "standard" ? "accent" : ""}`} onClick={() => choose(k)}>{p.price === null ? "Switch" : "Choose"}</button>}
          </div>
        ))}
      </div>
      <div className="grid-2 even">
        <div className="card card-pad stack" key={JSON.stringify(cr.autoRecharge)}>
          <h2>Auto-recharge</h2>
          <p className="sub m-0">Top up automatically when credits run low, so your agents never stop answering. {cr.stripe ? `Charged to the card on file at $${(cr.pricePer1000 / 100).toFixed(2)} per 1,000 credits.` : "This server has no Stripe key, so recharges add credits without charging."}</p>
          <label className="switch"><input type="checkbox" id="arOn" defaultChecked={cr.autoRecharge.enabled} /><div><b>Auto-recharge</b>{cr.metered ? null : <span>Only runs when metering is on (BEYOND_METERED=1).</span>}</div></label>
          <div className="grid-3">
            <div><label className="label">When below</label><input className="input" id="arTh" type="number" min={0} defaultValue={cr.autoRecharge.threshold} /></div>
            <div><label className="label">Add credits</label><input className="input" id="arCr" type="number" min={100} step={100} defaultValue={cr.autoRecharge.credits} /></div>
            <div><label className="label">Max per month</label><input className="input" id="arMax" type="number" min={1} max={50} defaultValue={cr.autoRecharge.maxPerMonth} /></div>
          </div>
          <div className="row"><span className="spacer" /><button className="btn primary sm" id="arSave" onClick={saveAr}>Save auto-recharge</button></div>
        </div>
        <div className="card card-pad stack">
          <h2>Buy credits</h2>
          <p className="sub m-0">One-off top-up that never expires. {cr.stripe ? "Opens Stripe Checkout and saves your card for auto-recharge." : ""}</p>
          <div className="row">{[1000, 5000, 20000].map((n) => <button key={n} className="btn" onClick={() => topup(n)}>{fmt(n)}{cr.stripe ? ` · $${((n / 1000) * cr.pricePer1000 / 100).toFixed(0)}` : ""}</button>)}</div>
          <div className="eyebrow mt-1.5">History</div>
          {cr.recharges.length ? (
            <table className="table"><tbody>
              {cr.recharges.map((x: any, i: number) => (
                <tr key={x.id || i}><td>{ago(x.at)}</td><td>+{fmt(x.credits)}</td><td>{x.reason}</td>
                  <td>{x.ok ? (x.amountCents ? `$${(x.amountCents / 100).toFixed(2)}` : <span className="pill ok">added</span>) : <span className="error">{x.error || "failed"}</span>}</td></tr>
              ))}
            </tbody></table>
          ) : <div className="hint">No top-ups yet.</div>}
        </div>
      </div>
      <p className="hint">With Stripe configured (<code>STRIPE_SECRET_KEY</code>, <code>STRIPE_PRICE_&lt;PLAN&gt;</code>, <code>STRIPE_WEBHOOK_SECRET</code>), choosing a plan opens Stripe Checkout. Without it, owners can switch plans directly.</p>
    </div>
  );
}

// ---------------- Audit ----------------
function Audit() {
  const { data, error } = useLoad(() => api<any[]>("GET", "/api/workspace/audit"), []);
  if (error) return <PageError message={error} />;
  if (!data) return null;
  return (
    <div className="card table-wrap">
      <table className="table">
        <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Details</th><th>IP</th></tr></thead>
        <tbody>
          {data.length ? data.map((a, i) => (
            <tr key={a.id || i}><td title={a.at}>{ago(a.at)}</td><td>{a.user || "system"}</td><td className="mono">{a.action}</td><td className="mono clip">{a.target || ""}</td>
              <td className="mono clip">{a.meta ? JSON.stringify(a.meta).slice(0, 120) : ""}</td><td className="mono">{a.ip || ""}</td></tr>
          )) : <tr><td colSpan={6} className="hint">Nothing yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// ---------------- Profile ----------------
function Profile() {
  const { me, refreshMe } = useDash();
  const root = useRef<HTMLDivElement>(null);
  const u = me.user;
  const save = async () => {
    const f = readForm(root.current);
    if (!f.newPassword) { delete f.newPassword; delete f.currentPassword; }
    try { await api("PUT", "/api/me", f); toast("Profile saved"); await refreshMe(); } catch (e) { fail(e); }
  };
  return (
    <div className="stack narrow" ref={root}>
      <div className="card card-pad stack"><h2>Your profile</h2>
        <Field label="Name"><Input k="name" value={u.name} /></Field>
        <Field label="Email"><input className="input" value={u.email} disabled readOnly /></Field>
      </div>
      {u.sso ? null : (
        <div className="card card-pad stack"><h2>Change password</h2>
          <Field label="Current password"><Input k="currentPassword" type="password" autoComplete="current-password" /></Field>
          <Field label="New password"><Input k="newPassword" type="password" autoComplete="new-password" minLength={8} /></Field>
        </div>
      )}
      <div className="row"><span className="spacer" /><button className="btn primary" id="save" onClick={save}>Save</button></div>
    </div>
  );
}
