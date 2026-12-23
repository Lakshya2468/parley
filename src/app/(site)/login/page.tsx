import { AuthPage } from "@/site/auth-page";

export const metadata = { title: "Sign in | Beyond", description: "Sign in to your Beyond workspace, create the owner account, or accept an invite.", robots: { index: false } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  return <AuthPage mode="login" error={(await searchParams).error} />;
}
