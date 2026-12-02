import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here shows live data (your harness files, running test comparisons), so there is nothing
  // to prerender. Cache Components' static shell also cannot carry the per-request nonce that our
  // Content-Security-Policy needs (see src/proxy.ts), so it stays off and pages render per request.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  poweredByHeader: false,
};

export default nextConfig;
