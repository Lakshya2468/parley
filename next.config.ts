import type { NextConfig } from "next";

const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Lets the test suite run its own dev server next to `npm run dev`.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  // Native/wasm and Node-only packages stay out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "postgres", "imapflow", "mailparser", "nodemailer", "unpdf", "mammoth"],
  // Migrations are read at runtime when the app migrates on boot (local dev / BEYOND_AUTO_MIGRATE=1).
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  async redirects() {
    return [
      { source: "/index.html", destination: "/", permanent: true },
      { source: "/favicon.ico", destination: "/favicon.svg", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: security },
      // The widget needs the microphone for voice input; nothing else does.
      { source: "/:path((?!widget).*)", headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }] },
      { source: "/widget/:path*", headers: [{ key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" }] },
      // Pages that should never be framed (the widget sets its own frame-ancestors in proxy.ts).
      { source: "/app/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/login", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/setup", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/forgot", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/reset/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/signup", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/invite/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }] },
      { source: "/embed.js", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }, { key: "Cache-Control", value: "public, max-age=300" }] },
    ];
  },
};

export default nextConfig;
