import { AuthPage } from "@/site/auth-page";

export const metadata = { title: "Accept invite | Parley", robots: { index: false } };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  return <AuthPage mode="invite" token={(await params).token} />;
}
