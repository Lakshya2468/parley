import type { Metadata, Viewport } from "next";
import "@/styles/site.css";

// Saved theme applies before first paint; fonts load without blocking it (the system face stands in).
const BOOT = `(function(){var d=document.documentElement;d.classList.add("js");try{var m=localStorage.getItem("parley:mode");if(m==="dark"||m==="light")d.dataset.mode=m}catch(e){}
["https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap","https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400&display=swap"].forEach(function(h){var l=document.createElement("link");l.rel="stylesheet";l.href=h;document.head.appendChild(l)})})()`;

export const metadata: Metadata = {
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
};
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f4f1" },
    { media: "(prefers-color-scheme: dark)", color: "#1b1916" },
  ],
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BOOT }} />
        <link rel="preconnect" href="https://api.fontshare.com" crossOrigin="" />
        <link rel="preconnect" href="https://cdn.fontshare.com" crossOrigin="" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <noscript><link rel="stylesheet" href="https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600&display=swap" /></noscript>
      </head>
      <body>{children}</body>
    </html>
  );
}
