"use client";
// The chat widget. Runs full-page at /widget/:id, inside the embed iframe (?embed=1) and as the dashboard preview (?preview=1).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { markdown, readSse } from "@/lib/md";

// ---------- i18n ----------
const I18N: Record<string, Record<string, string>> = {
  en: { placeholder: "Type your question…", online: "Online · replies instantly", demo: "Demo mode · retrieval only", human: "Talk to a person", waiting: "A teammate will reply here.", rate: "How did we do?", thanks: "Thanks for your feedback!", comment: "Anything to add? (optional)", submit: "Send", confirm: "Confirm", cancel: "Cancel", confirmed: "Confirmed", cancelled: "Cancelled", powered: "Powered by", sent: "Sent", teammate: "Teammate", newChat: "New conversation", error: "Couldn't reach the assistant.", listening: "Listening…" },
  es: { placeholder: "Escribe tu pregunta…", online: "En línea · responde al instante", human: "Hablar con una persona", waiting: "Un compañero responderá aquí.", rate: "¿Qué tal lo hicimos?", thanks: "¡Gracias por tu opinión!", comment: "¿Algo más? (opcional)", submit: "Enviar", confirm: "Confirmar", cancel: "Cancelar", confirmed: "Confirmado", cancelled: "Cancelado", powered: "Con tecnología de", sent: "Enviado", teammate: "Agente", listening: "Escuchando…" },
  fr: { placeholder: "Posez votre question…", online: "En ligne · répond instantanément", human: "Parler à une personne", waiting: "Un collègue va répondre ici.", rate: "Comment avons-nous fait ?", thanks: "Merci pour votre avis !", comment: "Un commentaire ? (facultatif)", submit: "Envoyer", confirm: "Confirmer", cancel: "Annuler", confirmed: "Confirmé", cancelled: "Annulé", powered: "Propulsé par", sent: "Envoyé", teammate: "Conseiller", listening: "J'écoute…" },
  de: { placeholder: "Ihre Frage…", online: "Online · antwortet sofort", human: "Mit einer Person sprechen", waiting: "Ein Teammitglied antwortet hier.", rate: "Wie war's?", thanks: "Danke für Ihr Feedback!", comment: "Noch etwas? (optional)", submit: "Senden", confirm: "Bestätigen", cancel: "Abbrechen", confirmed: "Bestätigt", cancelled: "Abgebrochen", powered: "Bereitgestellt von", sent: "Gesendet", teammate: "Mitarbeiter", listening: "Ich höre zu…" },
  hi: { placeholder: "अपना सवाल लिखें…", online: "ऑनलाइन · तुरंत जवाब", human: "किसी व्यक्ति से बात करें", waiting: "हमारी टीम यहीं जवाब देगी।", rate: "हमारी सेवा कैसी रही?", thanks: "आपकी प्रतिक्रिया के लिए धन्यवाद!", comment: "कुछ और? (वैकल्पिक)", submit: "भेजें", confirm: "पुष्टि करें", cancel: "रद्द करें", confirmed: "पुष्टि हुई", cancelled: "रद्द", powered: "द्वारा संचालित", sent: "भेजा गया", teammate: "टीम सदस्य", listening: "सुन रहे हैं…" },
  pt: { placeholder: "Digite sua pergunta…", online: "Online · responde na hora", human: "Falar com uma pessoa", waiting: "Um colega vai responder aqui.", rate: "Como foi o atendimento?", thanks: "Obrigado pelo feedback!", comment: "Algo a acrescentar? (opcional)", submit: "Enviar", confirm: "Confirmar", cancel: "Cancelar", confirmed: "Confirmado", cancelled: "Cancelado", powered: "Desenvolvido por", sent: "Enviado", teammate: "Atendente", listening: "Ouvindo…" },
};
let lang = "en";
const t = (k: string) => I18N[lang]?.[k] || I18N.en[k];

const AVATARS: Record<string, ReactNode> = {
  spark: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" opacity=".7" /></svg>,
  chat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>,
  bolt: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>,
  leaf: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15" /><path d="M5 19l7-7" /></svg>,
};

function contrastInk(hex: string) {
  const m = String(hex).replace("#", "").match(/.{2}/g);
  if (!m) return "#fff";
  const [r, g, b] = m.map((x) => parseInt(x, 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? "#17150f" : "#ffffff";
}
const safeUrl = (u: unknown) => (typeof u === "string" && /^https?:\/\//.test(u) ? u : null);

type Block = Record<string, any> & { type: string };
type Msg = {
  key: number; role: "user" | "assistant" | "human" | "system"; content: string;
  ui?: Block[]; sources?: { title: string; url: string | null }[]; id?: string; rating?: "up" | "down" | null;
  author?: { name?: string }; pending?: boolean; working?: boolean; error?: string; welcome?: boolean; noBubble?: boolean;
};
type Promised = { messageId: string; what: string; dueAt: string; status: string };
type Session = { conversationId: string | null; token: string | null };
let keySeq = 0;
const nextKey = () => ++keySeq;

export function ChatWidget({ agentId }: { agentId: string }) {
  const [mode, setMode] = useState<{ embedded: boolean; preview: boolean; page: string | null } | null>(null);
  const [cfg, setCfg] = useState<any>(null);
  const [appearance, setAppearance] = useState<any>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [promises, setPromises] = useState<Promised[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const [demo, setDemo] = useState(false);
  const [listening, setListening] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const session = useRef<Session>({ conversationId: null, token: null });
  const identity = useRef<unknown>(null);
  const events = useRef<EventSource | null>(null);
  const waitingShown = useRef(false);
  const logRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const resetRef = useRef<() => void>(() => {});

  const channel = mode?.preview ? "playground" : "web";
  const storeKey = `beyond:${agentId}:${channel}`;
  const storage = () => (mode?.preview ? sessionStorage : localStorage);
  const persist = () => { try { storage().setItem(storeKey, JSON.stringify(session.current)); } catch { /* storage may be blocked */ } };

  // New content may be drawn a frame or two after it is set, so the jump to the end also runs after the next draw.
  const toEnd = useRef(false);
  const jump = useCallback(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, []);
  const scroll = useCallback(() => { toEnd.current = true; requestAnimationFrame(jump); }, [jump]);
  useEffect(() => { if (toEnd.current) { toEnd.current = false; jump(); } }, [messages, promises, jump]);
  const update = (key: number, patch: Partial<Msg> | ((m: Msg) => Partial<Msg>)) =>
    setMessages((list) => list.map((m) => (m.key === key ? { ...m, ...(typeof patch === "function" ? patch(m) : patch) } : m)));

  // ---------- mode, from the URL ----------
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const embedded = p.get("embed") === "1";
    lang = (navigator.language || "en").slice(0, 2);
    if (embedded) document.body.classList.add("embedded");
    setMicOk(!!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition));
    setMode({ embedded, preview: p.get("preview") === "1", page: p.get("page") });
  }, []);

  // ---------- appearance ----------
  useEffect(() => {
    if (!appearance) return;
    const root = document.documentElement;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => { root.dataset.theme = appearance.theme === "dark" || (appearance.theme === "auto" && mq.matches) ? "dark" : "light"; };
    apply();
    mq.addEventListener("change", apply);
    root.lang = lang;
    root.style.setProperty("--accent", appearance.accent);
    root.style.setProperty("--accent-ink", contrastInk(appearance.accent));
    document.title = appearance.displayName || "Chat";
    return () => mq.removeEventListener("change", apply);
  }, [appearance]);

  // ---------- live replies from a teammate ----------
  const listenRef = useRef<() => void>(() => {});
  const listen = useCallback(() => {
    const s = session.current;
    if (!s.conversationId || events.current) return;
    const es = new EventSource(`/api/public/${agentId}/conversations/${s.conversationId}/events?token=${s.token}`);
    events.current = es;
    es.addEventListener("message", (e) => {
      const { message: m } = JSON.parse((e as MessageEvent).data);
      setMessages((list) => (list.some((x) => x.id && x.id === m.id) ? list : [...list, { ...m, key: nextKey() }]));
      scroll();
      if (m.role === "human" && new URLSearchParams(location.search).get("embed") === "1") parent.postMessage({ type: "beyond:unread" }, "*");
    });
    es.addEventListener("promise", (e) => {
      const p = JSON.parse((e as MessageEvent).data) as Promised;
      setPromises((list) => [...list.filter((x) => !(x.messageId === p.messageId && x.what === p.what)), ...(p.status === "dismissed" ? [] : [p])]);
      scroll();
    });
    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data);
      if (d.csat) { setMessages((list) => [...list, { key: nextKey(), role: "assistant", content: "", noBubble: true, ui: [{ type: "csat" }] }]); scroll(); }
    });
    es.onerror = () => { es.close(); events.current = null; setTimeout(() => listenRef.current(), 4000); };
  }, [agentId, scroll]);
  useEffect(() => { listenRef.current = listen; }, [listen]);
  useEffect(() => () => { events.current?.close(); events.current = null; }, []);

  // ---------- first load ----------
  useEffect(() => {
    if (!mode) return;
    let stored: Session | null = null;
    try { stored = JSON.parse(storage().getItem(storeKey) || "null"); } catch { stored = null; }
    session.current = stored || { conversationId: null, token: null };
    (async () => {
      try {
        const r = await fetch(`/api/public/${agentId}`);
        if (!r.ok) throw new Error("This assistant is unavailable.");
        const c = await r.json();
        if (c.status === "paused") throw new Error("This assistant is taking a break. Please check back soon.");
        const s = session.current;
        if (s.conversationId) {
          const h = await fetch(`/api/public/${agentId}/conversations/${s.conversationId}?token=${s.token}`);
          if (h.ok) { const d = await h.json(); setMessages(d.messages.map((m: any) => ({ ...m, key: nextKey() }))); setPromises(d.promises || []); }
          else session.current = { conversationId: null, token: null };
        }
        setCfg(c);
        setAppearance(c.appearance);
        listen();
        scroll();
        if (mode.embedded) parent.postMessage({ type: "beyond:ready", appearance: c.appearance }, "*");
      } catch (err) { setLoadError((err as Error).message); }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, agentId]);

  const post = (path: string, body: Record<string, unknown>) =>
    fetch(`/api/public/${agentId}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ conversationId: session.current.conversationId, token: session.current.token, ...body }) })
      .then((r) => r.json()).catch(() => ({}));

  // ---------- ask ----------
  const busyRef = useRef(false);
  const ask = async (question: string | null, extra: Record<string, unknown> = {}) => {
    if (busyRef.current || !mode) return;
    if (question !== null && !String(question || "").trim()) return;
    busyRef.current = true; setBusy(true);
    const bmKey = nextKey();
    setMessages((list) => [
      ...list,
      ...(question ? [{ key: nextKey(), role: "user" as const, content: question }] : []),
      { key: bmKey, role: "assistant", content: "", ui: [], pending: true },
    ]);
    if (question) setText("");
    scroll();
    let content = "";
    try {
      const res = await fetch(`/api/public/${agentId}/chat`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ message: question, conversationId: session.current.conversationId, token: session.current.token, channel, identity: identity.current, page: mode.embedded ? mode.page : location.href, ...extra }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
      await readSse(res, (ev, data) => {
        if (ev === "meta") { session.current = { conversationId: data.conversationId, token: data.token }; persist(); listen(); }
        else if (ev === "delta") { content += data.text; update(bmKey, { content, pending: false, working: false }); scroll(); }
        else if (ev === "ui") { update(bmKey, (m) => ({ ui: [...(m.ui || []), data.block] })); scroll(); }
        else if (ev === "tool") { if (!content) update(bmKey, { working: true }); }
        else if (ev === "queued") {
          setMessages((list) => {
            const rest = list.filter((m) => m.key !== bmKey);
            if (waitingShown.current) return rest;
            waitingShown.current = true;
            return [...rest, { key: nextKey(), role: "system", content: t("waiting") }];
          });
        } else if (ev === "done") {
          update(bmKey, (m) => ({ id: data.messageId, sources: data.sources, pending: false, working: false, noBubble: !content && !!m.ui?.length }));
          if (data.mode === "demo") setDemo(true);
        } else if (ev === "error") throw new Error(data.message);
      });
    } catch (err) {
      update(bmKey, { pending: false, working: false, error: (err as Error).message || t("error") });
    } finally {
      busyRef.current = false; setBusy(false);
      scroll();
      if (!matchMedia("(pointer: coarse)").matches) inputRef.current?.focus();
    }
  };

  const reset = () => {
    events.current?.close(); events.current = null;
    session.current = { conversationId: null, token: null };
    waitingShown.current = false;
    setMessages([]); setPromises([]);
    persist();
    inputRef.current?.focus();
  };
  useEffect(() => { resetRef.current = reset; });

  // ---------- messages from the host page or the dashboard ----------
  useEffect(() => {
    if (!mode) return;
    const onMessage = (e: MessageEvent) => {
      if (mode.preview && e.origin === location.origin) {
        if (e.data?.type === "beyond:appearance") setAppearance(e.data.appearance);
        if (e.data?.type === "beyond:reset") resetRef.current();
      }
      // The host page passes signed identity via embed.js.
      if (mode.embedded && e.source === parent && e.data?.type === "beyond:identify") identity.current = e.data.identity || null;
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [mode]);

  // ---------- composer ----------
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 120) + "px";
  }, [text]);

  const human = async () => {
    if (!session.current.conversationId) { await ask(t("human")); return; }
    const r = await post("handoff", {});
    if (r.ui?.length) { setMessages((list) => [...list, { key: nextKey(), role: "assistant", content: "", noBubble: true, ui: r.ui }]); scroll(); }
  };
  const mic = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    const rec = new SR();
    rec.lang = navigator.language || "en-US";
    rec.interimResults = true;
    setListening(true);
    const before = inputRef.current?.value || "";
    rec.onresult = (e: any) => setText((before ? before + " " : "") + [...e.results].map((r: any) => r[0].transcript).join(""));
    rec.onend = () => { setListening(false); setTimeout(() => { if (inputRef.current?.value.trim()) formRef.current?.requestSubmit(); }, 0); };
    rec.start();
  };

  const a = appearance;
  const br = cfg?.whiteLabel ? cfg.branding : null;
  const visible = messages.filter((m) => !(m.role === "user" && /^\[(Form submitted|Customer pressed)/.test(m.content)));
  // Once a teammate has joined, the header says who the customer is talking to.
  const helper = [...messages].reverse().find((m) => m.role === "human" || m.role === "assistant");
  const showStarters = a && !busy && !messages.some((m) => m.role === "user");
  const placeholder = listening ? t("listening") : a?.placeholder && a.placeholder !== "Type your question…" ? a.placeholder : t("placeholder");

  return (
    <div className="chat" id="chat">
      <header className="head">
        {a?.avatar === "letter"
          ? <div className="avatar letter" id="avatar" aria-hidden="true">{(a.displayName || "A").trim()[0].toUpperCase()}</div>
          : <div className="avatar" id="avatar" aria-hidden="true">{a ? AVATARS[a.avatar] || AVATARS.spark : null}</div>}
        <div className="who">
          <div className="name" id="name">{a?.displayName || "Assistant"}</div>
          <div className="status"><span className="dot" id="dot" /><span id="statusText">{a ? (helper?.role === "human" && helper.author?.name ? helper.author.name : t(demo ? "demo" : "online")) : ""}</span></div>
        </div>
        <button className="icon-btn" id="humanBtn" title={t("human")} aria-label="Talk to a person" onClick={human}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
        </button>
        <button className="icon-btn" id="resetBtn" title={t("newChat")} aria-label="Start a new conversation" onClick={reset}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></svg>
        </button>
        <button className="icon-btn" id="closeBtn" title="Close" aria-label="Close chat" onClick={() => parent.postMessage({ type: "beyond:close" }, "*")}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>

      <main className="log" id="log" aria-live="polite" ref={logRef}>
        {loadError ? <p className="error p-4">{loadError}</p> : a ? (
          <>
            <Bubble m={{ key: 0, role: "assistant", content: a.welcome || "Hi! How can I help?", welcome: true }} appearance={a} ask={ask} post={post} />
            {visible.map((m) => <Bubble key={m.key} m={m} appearance={a} ask={ask} post={post} onRate={(rating) => update(m.key, { rating })} promises={m.id ? promises.filter((p) => p.messageId === m.id) : undefined} />)}
          </>
        ) : null}
      </main>
      <div className="starters" id="starters">
        {showStarters ? (a.starters || []).filter((q: string) => q.trim()).map((q: string, i: number) => <button key={i} className="starter" type="button" onClick={() => ask(q)}>{q}</button>) : null}
      </div>

      <form className="composer" id="form" ref={formRef} onSubmit={(e) => { e.preventDefault(); ask(text.trim()); }}>
        <textarea id="input" rows={1} aria-label="Message" ref={inputRef} value={text} placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); formRef.current?.requestSubmit(); } }} />
        <button className={`mic ${listening ? "on" : ""}`} id="mic" type="button" aria-label="Speak" hidden={!(a?.voiceInput && micOk)} onClick={mic}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
        </button>
        <button className="send" id="send" type="submit" aria-label="Send" disabled={busy || !text.trim()}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
        </button>
      </form>
      <div className="brand" id="brand">
        {!cfg ? null : br ? (br.name ? (safeUrl(br.url) ? <a href={br.url} target="_blank" rel="noopener">{br.name}</a> : br.name) : null) : <>{t("powered")} <b>Beyond</b></>}
      </div>
    </div>
  );
}

type Ask = (q: string | null, extra?: Record<string, unknown>) => void;
type Post = (path: string, body: Record<string, unknown>) => Promise<any>;

function Bubble({ m, appearance, ask, post, onRate, promises }: { m: Msg; appearance: any; ask: Ask; post: Post; onRate?: (r: "up" | "down" | null) => void; promises?: Promised[] }) {
  if (m.role === "system") return <div className="sys">{m.content}</div>;
  const finished = !m.welcome && m.role === "assistant" && !m.pending && !m.error && !!m.content;
  return (
    <div className={`msg ${m.role === "user" ? "user" : "bot"} ${m.role === "human" ? "human" : ""}`}>
      {m.role === "human" ? <div className="author">{m.author?.name || t("teammate")}</div> : null}
      {m.noBubble ? null : (
        <div className={`bubble ${m.content || m.error ? "" : "pending"}`}>
          {m.error ? <span className="error">{m.error}</span>
            : m.role === "user" ? m.content.split("\n").map((line, i, all) => <span key={i}>{line}{i < all.length - 1 ? <br /> : null}</span>)
            : m.content ? <span dangerouslySetInnerHTML={{ __html: markdown(m.content) }} />
            : <><span className="typing"><i /><i /><i /></span>{m.working ? <span className="working">…</span> : null}</>}
        </div>
      )}
      {promises?.map((p) => (
        <div key={p.what} className={`kept ${p.status === "kept" ? "done" : ""}`} title={p.what}>
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20.5 11.5a8.5 8.5 0 1 1-4.6-7" /><path d="M8.5 11.5l3 3L21 5" /></svg>
          {p.status === "kept" ? "Done" : p.status === "broken" ? "Taking longer than we said" : `By ${new Date(p.dueAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
        </div>
      ))}
      <div className="blocks">{(m.ui || []).map((b, i) => <UiBlock key={i} b={b} ask={ask} post={post} />)}</div>
      <div className="meta">{finished ? <Meta m={m} appearance={appearance} post={post} onRate={onRate} /> : null}</div>
    </div>
  );
}

function Meta({ m, appearance, post, onRate }: { m: Msg; appearance: any; post: Post; onRate?: (r: "up" | "down" | null) => void }) {
  const rate = (r: "up" | "down") => {
    const next = m.rating === r ? null : r;
    onRate?.(next);
    post("rate", { messageId: m.id, rating: next });
  };
  return (
    <>
      {appearance.showSources !== false ? (m.sources || []).map((s, i) => safeUrl(s.url)
        ? <a key={i} className="src" href={s.url!} target="_blank" rel="noopener noreferrer" title={s.title}>↗ {s.title}</a>
        : <span key={i} className="src" title={s.title}>◆ {s.title}</span>) : null}
      {m.id && appearance.collectFeedback !== false ? (
        <div className={`rate ${m.rating ? "set" : ""}`}>
          <button data-r="up" className={m.rating === "up" ? "on" : ""} aria-label="Helpful" onClick={() => rate("up")}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v11H4V10zM7 10l4-8a3 3 0 0 1 3 3v4h5.5a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18 21H7" /></svg></button>
          <button data-r="down" className={m.rating === "down" ? "on" : ""} aria-label="Not helpful" onClick={() => rate("down")}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 14V3h3v11zM17 14l-4 8a3 3 0 0 1-3-3v-4H4.5a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 6 3h11" /></svg></button>
        </div>
      ) : null}
    </>
  );
}

function LinkButtons({ buttons, ask }: { buttons?: { label: string; url?: string }[]; ask: Ask }) {
  return <>{(buttons || []).map((x, i) => safeUrl(x.url)
    ? <a key={i} className="b-btn" href={x.url} target="_blank" rel="noopener">{x.label} ↗</a>
    : <button key={i} className="b-btn" type="button" onClick={() => ask(x.label)}>{x.label}</button>)}</>;
}

function UiBlock({ b, ask, post }: { b: Block; ask: Ask; post: Post }) {
  const [sent, setSent] = useState(!!b.done);
  const [answered, setAnswered] = useState<string | null>(b.answered || null);
  const [score, setScore] = useState(0);
  const [comment, setComment] = useState("");
  const [rated, setRated] = useState(false);
  const head = <>{b.title ? <div className="b-title">{b.title}</div> : null}{b.text ? <div className="b-text">{b.text}</div> : null}</>;
  const cls = `block block-${b.type}`;

  if (b.type === "buttons") return <div className={cls}>{head}<div className="b-row"><LinkButtons buttons={b.buttons} ask={ask} /></div></div>;
  if (b.type === "card") return (
    <div className={cls}>
      {safeUrl(b.image) ? <img src={b.image} alt="" loading="lazy" /> : null}
      <div className="b-pad">{head}{safeUrl(b.url) && !b.buttons?.length ? <a className="b-btn" href={b.url} target="_blank" rel="noopener">Open ↗</a> : null}<div className="b-row"><LinkButtons buttons={b.buttons} ask={ask} /></div></div>
    </div>
  );
  if (b.type === "list") return (
    <div className={cls}>{head}
      <div className="b-list">
        {(b.items || []).map((i: any, n: number) => {
          const inner = <>{safeUrl(i.image) ? <img src={i.image} alt="" loading="lazy" /> : null}<div className="b-item-main"><b>{i.title}</b>{i.subtitle ? <span>{i.subtitle}</span> : null}</div>{i.price ? <span className="price">{i.price}</span> : null}</>;
          return safeUrl(i.url) ? <a key={n} className="b-item" href={i.url} target="_blank" rel="noopener">{inner}</a> : <div key={n} className="b-item">{inner}</div>;
        })}
      </div>
    </div>
  );
  if (b.type === "status") return (
    <div className={cls}>{head}
      <ol className="b-steps">{(b.steps || []).map((s: any, n: number) => <li key={n} className={s.done ? "done" : ""}><span />{s.label}</li>)}</ol>
      {safeUrl(b.url) ? <a className="b-btn" href={b.url} target="_blank" rel="noopener">Track ↗</a> : null}
    </div>
  );
  if (b.type === "form") return (
    <div className={`${cls} ${sent ? "done" : ""}`}>{head}
      <form className="b-form" onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(e.currentTarget));
        setSent(true);
        ask(null, { form: { formType: b.formType || "custom", title: b.title, values } });
      }}>
        {sent ? <div className="b-done">✓ {t("sent")}</div> : (
          <>
            {(b.fields || []).map((f: any, n: number) => (
              <label key={n}><span>{f.label}{f.required ? " *" : ""}</span>
                {f.type === "textarea" ? <textarea name={f.name} rows={2} required={!!f.required} />
                  : f.type === "select" ? <select name={f.name} required={!!f.required}><option value="" />{(f.options || []).map((o: string) => <option key={o}>{o}</option>)}</select>
                  : <input name={f.name} type={f.type || "text"} required={!!f.required} autoComplete={f.type === "email" ? "email" : f.name === "name" ? "name" : f.type === "tel" ? "tel" : undefined} />}
              </label>
            ))}
            <button className="b-btn primary" type="submit">{b.submitLabel || t("submit")}</button>
          </>
        )}
      </form>
    </div>
  );
  if (b.type === "confirm") {
    const answer = (yes: boolean) => { setAnswered(yes ? "yes" : "no"); ask(null, { confirm: { id: b.id, approved: yes } }); };
    return (
      <div className={cls}>
        <div className="b-title">{b.title}</div>{b.text ? <div className="b-text">{b.text}</div> : null}
        <div className="b-row">
          {answered ? <div className="b-done">{answered === "yes" ? "✓ " + t("confirmed") : t("cancelled")}</div>
            : <><button className="b-btn" type="button" onClick={() => answer(false)}>{t("cancel")}</button><button className="b-btn primary" type="button" onClick={() => answer(true)}>{t("confirm")}</button></>}
        </div>
      </div>
    );
  }
  if (b.type === "csat") return (
    <div className={cls}>
      {rated ? <div className="b-done">{t("thanks")}</div> : (
        <>
          <div className="b-title">{t("rate")}</div>
          <div className="stars">{[1, 2, 3, 4, 5].map((s) => <button key={s} type="button" className={s <= score ? "on" : ""} aria-label={`${s} stars`} onClick={() => setScore(s)}>★</button>)}</div>
          <textarea rows={2} placeholder={t("comment")} value={comment} onChange={(e) => setComment(e.target.value)} />
          <button className="b-btn primary" type="button" disabled={!score} onClick={() => { post("csat", { score, comment }); setRated(true); }}>{t("submit")}</button>
        </>
      )}
    </div>
  );
  return null;
}
