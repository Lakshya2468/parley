"use client";
// Small UI kit: toast, modal, confirm dialog, form fields and icons. Class names follow the dashboard stylesheet.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";

// ---------- tiny external store ----------
function store<T>(initial: T) {
  let value = initial;
  const subs = new Set<() => void>();
  return {
    get: () => value,
    set: (v: T) => { value = v; subs.forEach((f) => f()); },
    subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
  };
}

// ---------- toast ----------
const toastStore = store<{ msg: string; err: boolean; show: boolean; n: number }>({ msg: "", err: false, show: false, n: 0 });
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string, err = false) {
  toastStore.set({ msg, err, show: true, n: toastStore.get().n + 1 });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastStore.set({ ...toastStore.get(), show: false }), 2600);
}
export const fail = (e: unknown) => toast((e as Error)?.message || String(e), true);

export async function copy(text: string) {
  try { await navigator.clipboard.writeText(text); toast("Copied to clipboard"); }
  catch { toast("Couldn't copy. Select the text and copy it instead.", true); }
}

export function ToastHost() {
  const t = useSyncExternalStore(toastStore.subscribe, toastStore.get, toastStore.get);
  return <div className={"toast" + (t.show ? " show" : "") + (t.err ? " err" : "")} id="toast" role="status" aria-live="polite">{t.msg}</div>;
}

// ---------- modal ----------
export type ModalAction = { label: string; kind?: string; run?: (el: HTMLElement) => unknown | Promise<unknown> };
export type ModalOptions = {
  title: string;
  body: ReactNode | ((close: () => void) => ReactNode);
  actions?: ModalAction[];
  wide?: boolean;
  onClose?: () => void;
};
type OpenModal = ModalOptions & { id: number };
const modalStore = store<OpenModal[]>([]);
let modalId = 0;

export function modal(opts: ModalOptions) {
  const id = ++modalId;
  const close = () => {
    if (!modalStore.get().some((m) => m.id === id)) return;
    modalStore.set(modalStore.get().filter((m) => m.id !== id));
    opts.onClose?.();
  };
  modalStore.set([...modalStore.get(), { ...opts, id }]);
  return { close };
}
const closeModal = (id: number) => {
  const m = modalStore.get().find((x) => x.id === id);
  modalStore.set(modalStore.get().filter((x) => x.id !== id));
  m?.onClose?.();
};

export const confirmDialog = (title: string, text: ReactNode, label = "Confirm", kind = "danger") =>
  new Promise<boolean>((resolve) => {
    let answered = false;
    const answer = (v: boolean) => { if (!answered) { answered = true; resolve(v); } };
    modal({
      title,
      body: <p className="m-0 text-(color:--ink-2)">{text}</p>,
      actions: [{ label: "Cancel", run: () => answer(false) }, { label, kind, run: () => answer(true) }],
      onClose: () => answer(false),
    });
  });

function ModalView({ m }: { m: OpenModal }) {
  const ref = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const close = () => closeModal(m.id);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("input,textarea,select")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const all = modalStore.get();
      if (all[all.length - 1]?.id === m.id) closeModal(m.id);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [m.id]);
  const run = async (a: ModalAction, i: number) => {
    try {
      setBusy(i);
      if ((await a.run?.(ref.current!)) !== false) close();
    } catch (e) { fail(e); }
    finally { setBusy(null); }
  };
  return (
    <div className="modal-wrap" ref={ref} onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className={`modal ${m.wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={m.title}>
        <header><h3>{m.title}</h3><button className="icon" aria-label="Close" onClick={close}>✕</button></header>
        <div className="modal-body">{typeof m.body === "function" ? m.body(close) : m.body}</div>
        {m.actions?.length ? (
          <footer>{m.actions.map((a, i) => <button key={i} className={`btn ${a.kind || ""}`} disabled={busy === i} onClick={() => run(a, i)}>{a.label}</button>)}</footer>
        ) : null}
      </div>
    </div>
  );
}

export function ModalHost() {
  const list = useSyncExternalStore(modalStore.subscribe, modalStore.get, modalStore.get);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  return createPortal(<>{list.map((m) => <ModalView key={m.id} m={m} />)}</>, document.body);
}

// ---------- form fields (uncontrolled, read with readForm) ----------
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  // A real <label> around the control, so clicking the text focuses it and screen readers announce it.
  return <div><label className="block"><span className="label">{label}</span>{children}</label>{hint ? <div className="hint">{hint}</div> : null}</div>;
}
type InputProps = React.InputHTMLAttributes<HTMLInputElement> & { k?: string; list?: boolean };
export function Input({ k, value, list, className, ...rest }: InputProps) {
  return <input className={className ?? "input"} data-k={k} data-list={list ? "" : undefined} defaultValue={(value ?? "") as string} {...rest} />;
}
type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement> & { k?: string };
export function Textarea({ k, value, rows = 4, className, ...rest }: TextareaProps) {
  return <textarea className={className ?? "textarea"} data-k={k} rows={rows} defaultValue={(value ?? "") as string} {...rest} />;
}
type SelectProps = Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value"> & { k?: string; value?: unknown; options: [unknown, string][] };
export function Select({ k, value, options, className, ...rest }: SelectProps) {
  return (
    <select className={className ?? "select"} data-k={k} defaultValue={String(value ?? "")} {...rest}>
      {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
    </select>
  );
}
type ToggleProps = { k?: string; checked?: boolean; title: ReactNode; sub?: ReactNode; className?: string } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "title">;
export function Toggle({ k, checked, title, sub, className, ...rest }: ToggleProps) {
  return (
    <label className={className ?? "switch"}>
      <input type="checkbox" data-k={k} defaultChecked={!!checked} {...rest} />
      <div><b>{title}</b>{sub ? <span>{sub}</span> : null}</div>
    </label>
  );
}

export const Spin = () => <span className="spin" />;
export const Empty = ({ children, className = "empty" }: { children: ReactNode; className?: string }) => <div className={className}>{children}</div>;

// ---------- icons ----------
const S = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
export const ICON: Record<string, ReactNode> = {
  text: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h10" /></svg>,
  file: <svg viewBox="0 0 24 24" {...S}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>,
  url: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>,
  crawl: <svg viewBox="0 0 24 24" {...S}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9h18M8 4v5" /></svg>,
  qa: <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="9" /><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01" /></svg>,
  notion: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7v10M8 7l8 10M16 7v10" /></svg>,
  trash: <svg viewBox="0 0 24 24" width="16" height="16" {...S}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>,
  plus: <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  refresh: <svg viewBox="0 0 24 24" width="15" height="15" {...S}><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.3L3 16M3 21v-5h5" /></svg>,
};
