// Generated from the original server-rendered page; edit freely.
import type { PageProps } from "../types";

export default function AgenciesPage({ act }: PageProps) {
  return (
    <>
      <section className="opener">
        <div className="container opener-grid">
          <div className="opener-text">
            <nav className="crumbs" aria-label="Breadcrumb"><ol><li><a href="/">Home</a></li><li><a href="/solutions/agencies" aria-current="page">Parley for agencies</a></li></ol></nav>
            <h1>One workspace per client, your name on it</h1>
            <p className="lead">Build agents for clients in separate workspaces, with your brand on the chat instead of ours.</p>
            <div className="actions"><a className="btn btn--ink" href={act.href}>{act.label}</a></div>
          </div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Clients kept apart</h2><p>Each client gets a workspace with its own agents, inbox, members and audit log.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>Workspaces</dt><dd>One per client</dd></div><div><dt>Roles</dt><dd>Your builders, their support agents</dd></div><div><dt>Audit log</dt><dd>Per workspace</dd></div></dl></div></div>
        </div>
      </section><section className="row">
        <div className="container row-grid">
          <div className="row-text"><h2>Your brand on the widget</h2><p>Remove “Powered by Parley” on the Standard plan and up, and set the client’s name, colours and avatar.</p></div>
          <div className="row-proof"><div className="stock proof-panel"><dl className="facts"><div><dt>White label</dt><dd>Standard plan and up</dd></div><div><dt>Appearance</dt><dd>Name, colours, avatar, welcome</dd></div><div><dt>Versions</dt><dd>Roll back a client change</dd></div></dl></div></div>
        </div>
      </section><section className="close board">
        <div className="container close-grid">
          <h2>Add Parley to your service list.</h2>
          <div className="close-act"><p>Start with one client on the free plan.</p><a className="btn btn--paper" href={act.href}>{act.label}</a></div>
        </div>
      </section>
    </>
  );
}
