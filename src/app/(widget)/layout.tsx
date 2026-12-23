import type { Metadata, Viewport } from "next";
import { mona } from "@/lib/fonts";
import "@/styles/widget.css";

export const metadata: Metadata = {
  title: "Chat",
  robots: { index: false, follow: false },
  icons: { icon: { url: "/favicon.svg", type: "image/svg+xml" } },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function WidgetLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={mona.variable} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
