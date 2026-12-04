import { redirect } from "next/navigation";
import { signupsOpen } from "@/server/routes/auth";
import { SIGNUP } from "@/site/registry";
import { siteState } from "@/site/state";
import { AuthPage } from "@/site/auth-page";
import { SitePageView, pageMetadata } from "../view";

export const generateMetadata = () => pageMetadata(SIGNUP);

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const state = await siteState();
  if (state.user) redirect("/app");
  if (state.needsSetup) redirect("/setup");
  if (signupsOpen()) return <AuthPage mode="signup" plan={(await searchParams).plan} />;
  return <SitePageView page={SIGNUP} />;
}
