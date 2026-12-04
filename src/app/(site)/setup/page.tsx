import { AuthPage } from "@/site/auth-page";

export const metadata = { title: "Create your workspace | Parley", robots: { index: false } };

export default function SetupPage() {
  return <AuthPage mode="setup" />;
}
