"use client";
import { createContext, useContext } from "react";

export type AgentApi = {
  agent: any;
  setAgent: (a: any) => void;
  /** PUT a patch, refresh the sidebar, toast. Returns the saved agent. */
  save: (patch: Record<string, unknown>, msg?: string) => Promise<any>;
  /** Re-read the agent from the server. */
  reload: () => Promise<any>;
  /** Throw away the tab's local edits and draw it again from the agent. */
  remount: () => void;
};
export const AgentCtx = createContext<AgentApi | null>(null);
export function useAgent() {
  const c = useContext(AgentCtx);
  if (!c) throw new Error("useAgent must be used inside an agent page");
  return c;
}

/** The live widget preview shown beside Playground and Appearance. */
export function PreviewFrame({ agentId, frameRef, onLoad }: { agentId: string; frameRef: React.RefObject<HTMLIFrameElement | null>; onLoad?: () => void }) {
  const reset = () => frameRef.current?.contentWindow?.postMessage({ type: "beyond:reset" }, location.origin);
  return (
    <div className="preview">
      <div className="preview-cap"><span>Live preview</span><button className="btn ghost sm" id="pv-reset" onClick={reset}>Reset chat</button></div>
      <div className="preview-frame"><iframe id="pv" ref={frameRef} src={`/widget/${agentId}?preview=1`} title="Chat preview" onLoad={onLoad} /></div>
    </div>
  );
}

/** Replace the item at `i` in a list held in state. */
export const patchAt = <T,>(list: T[], i: number, patch: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...patch } : x));
