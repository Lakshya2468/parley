import type { Metadata, Viewport } from "next";
import { mona } from "@/lib/fonts";
import "@/styles/site.css";

// Saved theme applies before first paint.
const BOOT = `(function(){var d=document.documentElement;d.classList.add("js");try{var m=localStorage.getItem("beyond:mode");if(m==="dark"||m==="light")d.dataset.mode=m}catch(e){}})()`;

export const metadata: Metadata = {
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#eeeee8" },
    { media: "(prefers-color-scheme: dark)", color: "#08070c" },
  ],
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={mona.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
