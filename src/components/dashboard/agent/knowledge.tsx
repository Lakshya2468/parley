"use client";
import { useRef, useState } from "react";
import { ago, api, fmt, readForm, watchJob } from "../core";
import { Field, ICON, Input, Select, Textarea, confirmDialog, fail, modal, toast } from "../ui";
import { useAgent } from "./shared";

const KINDS: [string, string][] = [["text", "Text"], ["file", "Files"], ["url", "Website"], ["notion", "Notion"], ["qa", "Q&A"]];
const FILE_TYPES = ".pdf,.docx,.txt,.md,.markdown,.csv,.json,.html,.htm,.xml,.yaml,.yml";

export function Knowledge() {
  const { agent, reload } = useAgent();
  const [kind, setKind] = useState("text");
  const [rev, setRev] = useState(0);
  const sources: any[] = agent.sources || [];
  const chars = sources.reduce((n, s) => n + (s.chars || 0), 0);
  const by = (t: string) => sources.filter((s) => s.type === t).length;
  // After a change, re-read the agent and start the add form fresh, as the old page redraw did.
  const done = async (msg?: string) => { await reload(); setRev((n) => n + 1); if (msg) toast(msg); };

  return (
    <>
      <div className="kpis">
        <div className="card kpi"><div className="v">{sources.length}</div><div className="l">Sources</div></div>
        <div className="card kpi"><div className="v">{fmt(chars)}</div><div className="l">Characters</div></div>
        <div className="card kpi"><div className="v">{by("url") + by("crawl")}</div><div className="l">Web sources</div></div>
        <div className="card kpi"><div className="v">{by("qa")}</div><div className="l">Q&amp;A pairs</div></div>
      </div>
      <div className="grid-2 even">
        <div className="card card-pad">
          <h2>Add knowledge</h2>
          <p className="sub">Each question searches everything here and gives the best passages to the agent, with citations.</p>
          <div className="seg wrap" id="kind">{KINDS.map(([k, l]) => <button key={k} data-k={k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}</div>
          <div id="kindForm" className="mt-4.5"><AddForm key={`${kind}:${rev}`} kind={kind} agentId={agent.id} done={done} /></div>
        </div>
        <div className="card">
          <div className="card-pad pb-2.5"><h2>Sources</h2></div>
          <div className="sources" id="srcList">
            {sources.length ? sources.slice().reverse().map((s) => <SourceRow key={s.id} s={s} agentId={agent.id} done={done} />)
              : <div className="empty">No sources yet. Paste text, upload files, crawl your website, import Notion, or write a Q&amp;A.</div>}
          </div>
        </div>
      </div>
    </>
  );
}

function SourceRow({ s, agentId, done }: { s: any; agentId: string; done: (m?: string) => Promise<void> }) {
  const [refreshing, setRefreshing] = useState(false);
  const typeLabel = s.notion ? "notion" : s.type === "qa" ? "Q&A" : s.type;
  const url = (id: string) => `/api/agents/${agentId}/sources/${id}`;
  const remove = async () => {
    if (!(await confirmDialog("Remove source?", "The agent will stop using it immediately.", "Remove"))) return;
    try { await api("DELETE", url(s.id)); await done("Source removed"); } catch (e) { fail(e); }
  };
  const refresh = async () => {
    setRefreshing(true);
    try { await api("POST", `${url(s.id)}/refresh`); await done("Refreshed"); } catch (e) { fail(e); }
    setRefreshing(false);
  };
  const view = async () => {
    try {
      const d = await api("GET", url(s.id));
      modal({
        title: d.title, wide: true,
        body: d.pages
          ? <ul className="plain">{d.pages.map((p: any, i: number) => <li key={i}><a href={p.url} target="_blank" rel="noopener">{p.title}</a> <span className="hint">{fmt(p.chars)} chars</span></li>)}</ul>
          : <pre className="preview-text">{d.content}</pre>,
      });
    } catch (e) { fail(e); }
  };
  const edit = async () => {
    try {
      const d = await api("GET", url(s.id));
      modal({
        title: "Edit source", wide: true,
        body: d.type === "qa"
          ? <div className="stack"><Field label="Question"><Input k="question" value={d.question} /></Field><Field label="Answer"><Textarea k="answer" value={d.answer} rows={6} /></Field></div>
          : <div className="stack"><Field label="Title"><Input k="title" value={d.title} /></Field><Field label="Content"><Textarea k="content" value={d.content} rows={14} /></Field></div>,
        actions: [{ label: "Cancel" }, { label: "Save", kind: "primary", run: async (el) => { await api("PUT", url(d.id), readForm(el)); await done("Saved"); } }],
      });
    } catch (e) { fail(e); }
  };
  const toggle = async (on: boolean) => {
    try { await api("PUT", url(s.id), { enabled: on }); toast(on ? "Source enabled" : "Source disabled"); } catch (e) { fail(e); }
  };
  const web = s.type === "url" || s.type === "crawl";
  return (
    <div className={`source ${s.enabled === false ? "off" : ""}`}>
      <div className="ic">{ICON[s.notion ? "notion" : s.type] || ICON.text}</div>
      <div className="grow">
        <div className="t">{s.title}</div>
        <div className="d">
          {web ? (s.url || "") + (s.pageCount ? ` · ${s.pageCount} pages` : "") : s.preview || ""} · {fmt(s.chars)} chars · {ago(s.refreshedAt || s.createdAt)}
          {s.refresh && s.refresh !== "never" ? ` · refreshes ${s.refresh}` : ""}
          {s.refreshError ? <> · <span className="error">{s.refreshError}</span></> : null}
        </div>
      </div>
      <span className="pill">{typeLabel}</span>
      <label className="switch mini" title="Use this source"><input type="checkbox" defaultChecked={s.enabled !== false} aria-label="Use this source" onChange={(e) => toggle(e.target.checked)} /></label>
      {web && !s.notion ? <button className="btn ghost sm" title="Re-fetch now" aria-label="Re-fetch now" disabled={refreshing} onClick={refresh}>{refreshing ? <span className="spin" /> : ICON.refresh}</button> : null}
      {["qa", "text"].includes(s.type) ? <button className="btn ghost sm" onClick={edit}>Edit</button> : <button className="btn ghost sm" onClick={view}>View</button>}
      <button className="btn ghost sm danger" aria-label="Remove" onClick={remove}>{ICON.trash}</button>
    </div>
  );
}

function AddForm({ kind, agentId, done }: { kind: string; agentId: string; done: (m?: string) => Promise<void> }) {
  const root = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState("");
  const [mode, setMode] = useState<"crawl" | "url">("crawl");
  const [over, setOver] = useState(false);
  const post = (body: unknown) => api("POST", `/api/agents/${agentId}/sources`, body);

  const simple = async (body: () => Record<string, unknown>) => {
    setBusy(true);
    try { await post(body()); await done("Added"); } catch (e) { fail(e); setBusy(false); }
  };
  const job = async (body: Record<string, unknown>, start: string) => {
    setBusy(true); setProg(start);
    try {
      const { jobId } = await post(body);
      const d = await watchJob(jobId, (x) => { if (x.status === "running") setProg(`Fetched ${x.done} page(s)… ${x.url ? String(x.url).slice(0, 80) : ""}`); });
      if (d.status === "done") await done(`Imported ${d.pages} pages`);
      else { fail(new Error(d.error || "Import failed")); setBusy(false); setProg(""); }
    } catch (e) { fail(e); setBusy(false); setProg(""); }
  };
  const upload = async (files: File[]) => {
    let n = 0;
    for (const f of files) {
      if (f.size > 10e6) { toast(`${f.name} is over 10 MB`, true); continue; }
      setProg(`Reading ${f.name}…`);
      const binary = /\.(pdf|docx)$/i.test(f.name);
      const data = binary
        ? await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(",")[1]); fr.readAsDataURL(f); })
        : await f.text();
      try { await post({ type: "file", name: f.name, data, encoding: binary ? "base64" : "text" }); n++; }
      catch (e) { toast(`${f.name}: ${(e as Error).message}`, true); }
    }
    if (n) await done(`${n} file${n > 1 ? "s" : ""} added`); else setProg("");
  };
  const form = () => readForm(root.current);

  if (kind === "file") return (
    <>
      <label className={`drop ${over ? "over" : ""}`} id="drop"
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload([...e.dataTransfer.files]); }}>
        <input type="file" id="kFile" multiple accept={FILE_TYPES} hidden onChange={(e) => { upload([...(e.target.files || [])]); e.target.value = ""; }} />
        <div><b>Drop files here</b> or click to choose</div>
        <div className="hint">PDF · Word (.docx) · Markdown · CSV · JSON · HTML · TXT, up to 10 MB each</div>
      </label>
      <div id="fileProg" className="hint mt-2.5">{prog}</div>
    </>
  );
  return (
    <div className="stack" ref={root}>
      {kind === "text" ? (
        <>
          <Field label="Title"><Input k="title" placeholder="e.g. Shipping policy" /></Field>
          <Field label="Content"><Textarea k="content" rows={9} placeholder="Paste anything: policies, product details, docs…" /></Field>
          <AddButton busy={busy} label="Add text" onClick={() => simple(() => ({ type: "text", ...form() }))} />
        </>
      ) : kind === "qa" ? (
        <>
          <Field label="Question"><Input k="question" placeholder="Do you ship internationally?" /></Field>
          <Field label="Answer" hint="Use Q&A for answers that must be exact. They rank above other content."><Textarea k="answer" rows={5} placeholder="Yes, to 40+ countries. Delivery takes 5–9 business days." /></Field>
          <AddButton busy={busy} label="Add Q&A" onClick={() => simple(() => ({ type: "qa", ...form() }))} />
        </>
      ) : kind === "url" ? (
        <>
          <Field label="Website URL"><Input k="url" type="url" placeholder="https://yoursite.com/help" /></Field>
          <div className="seg" id="urlMode">
            <button className={mode === "crawl" ? "on" : ""} data-v="crawl" onClick={() => setMode("crawl")}>Crawl the site</button>
            <button className={mode === "url" ? "on" : ""} data-v="url" onClick={() => setMode("url")}>Just this page</button>
          </div>
          <div id="crawlOpts" className="grid-3" hidden={mode !== "crawl"}>
            <Field label="Max pages"><Input k="maxPages" value="30" type="number" min={1} max={200} /></Field>
            <Field label="Only paths matching"><Input k="include" placeholder="/help/ (regex)" /></Field>
            <Field label="Skip paths matching"><Input k="exclude" placeholder="/blog/ (regex)" /></Field>
          </div>
          <Field label="Keep it fresh"><Select k="refresh" value="never" options={[["never", "Don't re-fetch"], ["daily", "Re-fetch daily"], ["weekly", "Re-fetch weekly"]]} /></Field>
          <div className="hint">Uses the sitemap when there is one, otherwise follows links under this path. Pages that only render with JavaScript may come back empty.</div>
          <div id="jobProg" className="hint">{prog}</div>
          <AddButton busy={busy} label="Import" onClick={() => {
            const f = form();
            if (!f.url) return fail(new Error("Enter a URL"));
            if (mode === "url") return simple(() => ({ type: "url", url: f.url, refresh: f.refresh }));
            job({ type: "crawl", ...f }, "Starting crawl…");
          }} />
        </>
      ) : (
        <>
          <Field label="Notion integration token" hint={<>Create an internal integration at notion.so/my-integrations, then share the pages you want with it (&quot;Connections&quot; in the page menu).</>}>
            <Input k="token" type="password" placeholder="secret_… or ntn_…" autoComplete="off" />
          </Field>
          <Field label="Max pages"><Input k="maxPages" value="50" type="number" min={1} max={200} /></Field>
          <div id="jobProg" className="hint">{prog}</div>
          <AddButton busy={busy} label="Import from Notion" onClick={() => job({ type: "notion", ...form() }, "Reading your Notion pages…")} />
        </>
      )}
    </div>
  );
}

function AddButton({ busy, label, onClick }: { busy: boolean; label: string; onClick: () => void }) {
  return <div className="row"><span className="spacer" /><button className="btn primary" id="kAdd" disabled={busy} onClick={onClick}>{busy ? <><span className="spin" /> Working…</> : label}</button></div>;
}
