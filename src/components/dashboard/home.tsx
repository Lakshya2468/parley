"use client";
// /app: open the first agent, or invite the user to create one.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useDash } from "./context";
import { useNewAgent } from "./shell";

export function Home() {
  const { agents } = useDash();
  const router = useRouter();
  const newAgent = useNewAgent();
  // Decide once, on arrival: an agent created from this page navigates on its own.
  const [first] = useState(() => agents[0]?.id);
  useEffect(() => { if (first) router.replace(`/app/agents/${first}/playground`); }, [first, router]);
  if (first) return null;
  return (
    <div className="hello">
      <div className="eyebrow">Welcome to Parley</div>
      <h1 className="serif">Build your first agent</h1>
      <p>Give it your docs and FAQs, choose how it looks, then deploy it anywhere.</p>
      <button className="btn accent" id="helloNew" onClick={newAgent}>Create an agent</button>
    </div>
  );
}
