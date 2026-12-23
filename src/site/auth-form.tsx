"use client";
// Sign in, first-run setup, sign-up and invite acceptance: one form, four modes.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Mark } from "./chrome";

export type AuthMode = "login" | "setup" | "signup" | "invite" | "forgot" | "reset";
export type InviteInfo = { email: string; role: string; workspace?: string; hasAccount: boolean } | { error: string };

type Field = { name: string; label: string; type?: string; autoComplete?: string; minLength?: number };
const F = {
  name: { name: "name", label: "Your name", autoComplete: "name" },
  email: { name: "email", label: "Work email", type: "email", autoComplete: "email" },
  newPassword: { name: "password", label: "Password (8+ characters)", type: "password", autoComplete: "new-password", minLength: 8 },
  workspace: { name: "workspaceName", label: "Company or workspace name" },
} satisfies Record<string, Field>;

async function post(url: string, body: unknown) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-requested-with": "beyond" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Something went wrong");
  return d;
}

export function AuthForm({ mode, ssoConfigured, ssoLabel, mailReady, signupsOpen, signedIn, invite, inviteToken, error, plan }: {
  mode: AuthMode; ssoConfigured: boolean; ssoLabel?: string; mailReady?: boolean; signupsOpen: boolean; signedIn: boolean;
  invite?: InviteInfo | null; inviteToken?: string; error?: string; plan?: string;
}) {
  const [err, setErr] = useState(error || "");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const inv = invite && !("error" in invite) ? invite : null;
  const inviteError = invite && "error" in invite ? invite.error : null;

  let title = "Sign in", sub: React.ReactNode = "Welcome back.", submit = "Sign in";
  let fields: Field[] = [{ name: "email", label: "Email", type: "email", autoComplete: "email" }, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }];
  if (mode === "setup") {
    title = "Create your workspace"; sub = "You'll be the owner. Takes 20 seconds."; submit = "Create workspace";
    fields = [F.name, F.email, F.newPassword, F.workspace];
  } else if (mode === "signup") {
    title = "Create your account"; sub = "Build your first support agent in a few minutes."; submit = "Create account";
    fields = [F.name, F.email, F.newPassword, F.workspace];
  } else if (mode === "forgot") {
    title = "Reset your password"; sub = "We'll email you a link that works for one hour."; submit = "Send link";
    fields = [{ name: "email", label: "Email", type: "email", autoComplete: "email" }];
  } else if (mode === "reset") {
    title = "Choose a new password"; sub = "You'll be signed out everywhere else."; submit = "Save password";
    fields = [{ ...F.newPassword, label: "New password (8+ characters)" }];
  } else if (mode === "invite") {
    if (inviteError || !inv) { title = "Invite unavailable"; sub = inviteError || "This invite link is invalid or has expired."; fields = []; }
    else {
      title = `Join ${inv.workspace}`; sub = <>Invited as <b>{inv.role}</b> · {inv.email}</>; submit = "Accept invite";
      fields = signedIn ? [] : inv.hasAccount
        ? [{ name: "password", label: "Your password", type: "password", autoComplete: "current-password" }]
        : [{ name: "name", label: "Your name" }, { name: "password", label: "Choose a password (8+ characters)", type: "password", autoComplete: "new-password", minLength: 8 }];
    }
  }

  useEffect(() => { formRef.current?.querySelector("input")?.focus(); }, [mode]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setErr("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    try {
      let next = "/app";
      if (mode === "setup") await post("/api/auth/setup", data);
      else if (mode === "signup") { await post("/api/auth/signup", data); if (plan && plan !== "free") next = "/app/settings/billing"; }
      else if (mode === "invite") { const r = await post(`/api/invites/${inviteToken}/accept`, data); try { localStorage.setItem("beyond:ws", r.workspaceId); } catch {} }
      else if (mode === "forgot") { await post("/api/auth/forgot", data); setDone("If that email has an account, a reset link is on its way. Check your spam folder too."); return; }
      else if (mode === "reset") { await post("/api/auth/reset", { ...data, token: inviteToken }); setDone("Your password is changed. You can sign in now."); return; }
      else await post("/api/auth/login", data);
      location.replace(next);
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
      formRef.current?.querySelector("input")?.focus();
    }
  }

  const blocked = mode === "invite" && !inv;
  return (
    <main id="main" className="auth">
      <section className="auth-side desk">
        <a className="wordmark" href="/" aria-label="Beyond home"><Mark /><span>Beyond</span></a>
        <div className="auth-card">
          <p className="auth-quote">Support that keeps its word.</p>
          <p>Train on your content, connect your tools, and put it on your website, WhatsApp, Slack, email and phone.</p>
        </div>
        <p className="muted small"><a href="/">Back to the website</a></p>
      </section>
      <section className="auth-pane">
        <form ref={formRef} id="form" className="form auth-form" autoComplete="on" noValidate onSubmit={onSubmit}>
          <h1 id="title">{title}</h1>
          <p className="lead" id="sub" role={done ? "status" : undefined}>{done || sub}</p>
          <div id="fields" className="form">
            {(done ? [] : fields).map((f) => (
              <div className="field" key={f.name}>
                <label htmlFor={f.name}>{f.label}</label>
                <input className="input" id={f.name} name={f.name} type={f.type || "text"} autoComplete={f.autoComplete} minLength={f.minLength} required />
              </div>
            ))}
          </div>
          <p className="help is-error" id="err" role="alert">{err}</p>
          {!blocked && !done && <button className="btn btn--ink" id="submit" type="submit" disabled={busy} aria-busy={busy || undefined}>{submit}</button>}
          {ssoConfigured && mode === "login" && <div id="ssoBox"><a className="btn btn--card auth-sso" href="/auth/sso/start">{ssoLabel === "Google" ? "Continue with Google" : "Sign in with SSO"}</a></div>}
          <p className="muted" id="alt">
            {mode === "login" && mailReady && <><a href="/forgot">Forgot your password?</a><br /></>}
            {(mode === "forgot" || mode === "reset") && <a href="/login">Back to sign in</a>}
            {mode === "login" && signupsOpen && <>New to Beyond? <a href="/signup">Create an account</a></>}
            {mode === "signup" && <>Already have an account? <a href="/login">Sign in</a></>}
          </p>
        </form>
      </section>
    </main>
  );
}
