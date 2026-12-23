import path from "node:path";

import type { NextConfig } from "next";

import { basePath } from "./lib/site";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath,
  images: { unoptimized: true },
  // The costs page imports `.performance/results.json` from the repository root.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
