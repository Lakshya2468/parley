import type { Metadata, Viewport } from "next";
import { redirect } from "next/navigation";
import { siteState } from "@/site/state";
import { Shell } from "@/components/dashboard/shell";
import { mona } from "@/lib/fonts";
import "@/styles/dashboard.css";

export const metadata: Metadata = {
  title: "Beyond",
  robots: { index: false, follow: false },
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
};
// The saved theme (shared with the marketing site) applies before first paint.
const BOOT = `try{var m=localStorage.getItem("beyond:mode");if(m==="dark"||m==="light")document.documentElement.dataset.mode=m}catch(e){}`;

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Signed-out visitors go to sign in (or to first-run setup) before any dashboard code loads.
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const s = await siteState();
  if (!s.user) redirect(s.needsSetup ? "/setup" : "/login");
  return (
    <html lang="en" className={mona.variable} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: BOOT }} /></head>
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
