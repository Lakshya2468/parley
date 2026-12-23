import { AuthPage } from "@/site/auth-page";

export const metadata = { title: "Choose a new password | Beyond", robots: { index: false }, referrer: "no-referrer" as const };

export default async function ResetPage({ params }: { params: Promise<{ token: string }> }) {
  return <AuthPage mode="reset" token={(await params).token} />;
}
