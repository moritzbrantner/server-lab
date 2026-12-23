import type { Metadata } from "next";

import { Benchmarks } from "@/components/benchmarks";

const title = "What each choice costs";
const summary =
  "Moved keys, waiting requests and moved rooms, counted for the same tasks at five sizes.";

export const metadata: Metadata = { title, description: summary };

export default function BenchmarksPage() {
  return (
    <Benchmarks
      title={title}
      summary={summary}
      source="https://github.com/moritzbrantner/server-lab/blob/main/web/lib/workloads.ts"
    />
  );
}
