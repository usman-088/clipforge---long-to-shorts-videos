import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Local-first app: all data is live, so we keep the classic dynamic model.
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
