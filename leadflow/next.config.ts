import type { NextConfig } from "next";

// React needs eval() for development tooling only; production keeps the strict policy.
const dev = process.env.NODE_ENV === "development";
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  {
    key: "Content-Security-Policy",
    // Next injects inline bootstrap scripts; a nonce-based policy is the
    // documented hardening step in SECURITY.md once the host is fixed.
    value:
      `default-src 'self'; script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://login.microsoftonline.com`,
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Migrations are read from disk at start-up; this keeps them in the traced output (serverless hosts ship only traced files).
  outputFileTracingIncludes: { "/**": ["./drizzle/**/*"] },
  poweredByHeader: false,
  // Internal, per-user, always-fresh operational data: no static caching.
  serverExternalPackages: ["@electric-sql/pglite", "pg", "@azure/msal-node"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The service worker stores nothing (see public/sw.js); it must itself never be cached.
      { source: "/sw.js", headers: [
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self'" },
      ] },
    ];
  },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
