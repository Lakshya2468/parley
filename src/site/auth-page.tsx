// Server side of the sign-in pages: decides the mode and sends signed-in people on.
import { redirect } from "next/navigation";
import { ssoConfigured, ssoLabel } from "@/server/auth";
import { mailConfigured } from "@/server/mail";
import { signupsOpen } from "@/server/routes/auth";
import { getDb } from "@/server/db";
import { db, T, getWorkspace, userByEmail } from "@/server/repo";
import { sha256, now } from "@/server/util";
import { and, eq, gt } from "drizzle-orm";
import { siteState } from "./state";
import { AuthForm, type AuthMode, type InviteInfo } from "./auth-form";

export async function AuthPage({ mode: wanted, token, error, plan }: { mode: AuthMode; token?: string; error?: string; plan?: string }) {
  const state = await siteState();
  if (state.user && wanted !== "invite") redirect("/app");
  let mode: AuthMode = wanted;
  if (wanted === "login" || wanted === "setup") mode = state.needsSetup ? "setup" : "login";
  if (wanted === "signup") {
    if (state.needsSetup) mode = "setup";
    else if (!signupsOpen()) mode = "login";
  }
  let invite: InviteInfo | null = null;
  if (mode === "invite" && token) {
    await getDb();
    const [inv] = await db().select().from(T.invites).where(and(eq(T.invites.tokenHash, sha256(token)), gt(T.invites.expiresAt, now())));
    invite = inv
      ? { email: inv.email, role: inv.role, workspace: (await getWorkspace(inv.workspaceId))?.name, hasAccount: !!(await userByEmail(inv.email)) }
      : { error: "This invite link is invalid or has expired." };
  }
  return <AuthForm mode={mode} ssoConfigured={ssoConfigured()} ssoLabel={ssoLabel()} mailReady={mailConfigured()} signupsOpen={signupsOpen()} signedIn={!!state.user} invite={invite} inviteToken={token} error={error} plan={plan} />;
}
