"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Field, fail } from "../ui";
import { PreviewFrame, useAgent } from "./shared";

const PALETTE = ["#5B2BFF", "#2563EB", "#0F8B8D", "#14A06A", "#E8A317", "#FF5B37", "#D9468F", "#17150F"];
const AVATARS: Record<string, React.ReactNode> = {
  spark: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l1.9 6.1L20 10l-6.1 1.9L12 18l-1.9-6.1L4 10l6.1-1.9z" /></svg>,
  chat: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>,
  bolt: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>,
  leaf: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 19c0-8 6-14 15-14 0 9-6 15-14 15" /><path d="M5 19l7-7" /></svg>,
  letter: "Aa",
};
const LANGS: [string, string][] = [["auto", "Match the visitor"], ["English", "English"], ["Hindi", "Hindi"], ["Spanish", "Spanish"], ["French", "French"], ["German", "German"], ["Portuguese", "Portuguese"], ["Arabic", "Arabic"], ["Japanese", "Japanese"], ["Chinese", "Chinese"]];

export function AppearanceTab() {
  const { agent, save, remount } = useAgent();
  const [a, setA] = useState<any>(() => structuredClone(agent.appearance));
  const [starters, setStarters] = useState<string[]>(() => [...(agent.appearance.starters || []), "", "", "", ""].slice(0, 4));
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(a);
  useEffect(() => { latest.current = a; }, [a]);

  const push = useCallback((value = latest.current) => frame.current?.contentWindow?.postMessage({ type: "beyond:appearance", appearance: value }, location.origin), []);
  // Every change shows in the preview right away.
  useEffect(() => { push(a); }, [a, push]);
  const set = (patch: Record<string, unknown>) => setA((x: any) => ({ ...x, ...patch }));
  const setStarter = (i: number, v: string) => {
    const next = starters.map((s, j) => (j === i ? v : s));
    setStarters(next);
    set({ starters: next.map((s) => s.trim()).filter(Boolean) });
  };
  const onLoad = () => setTimeout(() => push(), 200);
  const custom = !PALETTE.some((c) => c.toLowerCase() === String(a.accent).toLowerCase());

  return (
    <div className="grid-2">
      <div className="stack">
        <div className="card card-pad stack">
          <div><h2>Identity</h2></div>
          <Field label="Display name"><input className="input" id="aName" value={a.displayName} onChange={(e) => set({ displayName: e.target.value })} /></Field>
          <div><label className="label">Avatar</label>
            <div className="avatars" id="aAv">{Object.entries(AVATARS).map(([k, svg]) => <button key={k} className={`av ${a.avatar === k ? "on" : ""}`} data-av={k} aria-label={k} onClick={() => set({ avatar: k })}>{svg}</button>)}</div>
          </div>
          <Field label="Welcome message"><textarea className="textarea" id="aWelcome" rows={3} value={a.welcome} onChange={(e) => set({ welcome: e.target.value })} /></Field>
          <div><label className="label">Suggested questions</label>
            <div className="stack gap-2">{starters.map((s, i) => <input key={i} className="input" value={s} placeholder={`Suggested question ${i + 1}`} onChange={(e) => setStarter(i, e.target.value)} />)}</div>
          </div>
          <Field label="Input placeholder"><input className="input" id="aPh" value={a.placeholder} onChange={(e) => set({ placeholder: e.target.value })} /></Field>
          <Field label="Reply language"><select className="select" id="aLang" value={a.language} onChange={(e) => set({ language: e.target.value })}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
        </div>
        <div className="card card-pad stack">
          <div><h2>Style</h2></div>
          <div><label className="label">Accent colour</label>
            <div className="swatches" id="aSw">
              {PALETTE.map((c) => <button key={c} className={`sw ${!custom && a.accent.toLowerCase() === c.toLowerCase() ? "on" : ""}`} style={{ background: c }} data-c={c} aria-label={c} onClick={() => set({ accent: c })} />)}
              <input type="color" className="sw-custom" id="aCustom" aria-label="Custom colour" value={a.accent} onChange={(e) => set({ accent: e.target.value })} />
            </div>
          </div>
          <div className="row wrap gap-7">
            <div><label className="label">Theme</label>
              <div className="seg" id="aTheme"><button className={a.theme !== "dark" ? "on" : ""} onClick={() => set({ theme: "light" })}>Light</button><button className={a.theme === "dark" ? "on" : ""} onClick={() => set({ theme: "dark" })}>Dark</button></div>
            </div>
            <div><label className="label">Bubble position</label>
              <div className="seg" id="aPos"><button className={a.position === "left" ? "on" : ""} onClick={() => set({ position: "left" })}>Left</button><button className={a.position !== "left" ? "on" : ""} onClick={() => set({ position: "right" })}>Right</button></div>
            </div>
          </div>
          <Field label="Bubble call-out (optional)"><input className="input" id="aLabel" value={a.bubbleLabel || ""} placeholder="Questions? Ask me" onChange={(e) => set({ bubbleLabel: e.target.value })} /></Field>
        </div>
        <div className="card card-pad stack">
          <div><h2>Features</h2></div>
          <label className="switch"><input type="checkbox" id="fVoice" checked={!!a.voiceInput} onChange={(e) => set({ voiceInput: e.target.checked })} /><div><b>Voice input</b><span>Visitors can speak instead of type (uses the browser&apos;s speech recognition).</span></div></label>
          <label className="switch"><input type="checkbox" id="fSrc" checked={!!a.showSources} onChange={(e) => set({ showSources: e.target.checked })} /><div><b>Show sources</b><span>Cite the pages and documents each answer used.</span></div></label>
          <label className="switch"><input type="checkbox" id="fFb" checked={!!a.collectFeedback} onChange={(e) => set({ collectFeedback: e.target.checked })} /><div><b>Collect feedback</b><span>Thumbs up/down on answers and a rating when a ticket is resolved.</span></div></label>
        </div>
        <div className="row sticky-save">
          <span className="spacer" />
          <button className="btn ghost" id="aRevert" onClick={remount}>Revert</button>
          <button className="btn primary" id="aSave" onClick={() => save({ appearance: a, versionNote: "Edited appearance" }, "Appearance saved").catch(fail)}>Save appearance</button>
        </div>
      </div>
      <PreviewFrame agentId={agent.id} frameRef={frame} onLoad={onLoad} />
    </div>
  );
}
