import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false, output: "standalone", serverExternalPackages: ["pg", "pdfkit"], outputFileTracingRoot: import.meta.dirname,
  outputFileTracingIncludes: { "/**": ["./db/**/*"] }, experimental: { serverActions: { bodySizeLimit: "4mb" } },
  async headers() { return [{ source: "/(.*)", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" }, { key: "X-Frame-Options", value: "DENY" }, { key: "Cross-Origin-Opener-Policy", value: "same-origin" }, { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] }, { source: "/downloads/:file", headers: [{ key: "Content-Disposition", value: "attachment" }] }]; },
};
export default config;
