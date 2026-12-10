import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The app is a client-driven cabinet (JWT in the browser), so Cache Components / PPR are not used.
  cacheComponents: false,
  output: "standalone",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
