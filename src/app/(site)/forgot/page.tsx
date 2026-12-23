import { AuthPage } from "@/site/auth-page";

export const metadata = { title: "Reset your password | Beyond", robots: { index: false } };

export default function ForgotPage() { return <AuthPage mode="forgot" />; }
