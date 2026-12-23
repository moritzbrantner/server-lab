import path from "node:path";

import type { NextConfig } from "next";

import { basePath } from "./lib/site";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath,
  // Both are used from source, which needs no build when they are installed.
  transpilePackages: ["@moritzbrantner/charts", "@moritzbrantner/tables"],
  images: { unoptimized: true },
  // The benchmarks page imports `.performance/results.json` from the repository root.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
