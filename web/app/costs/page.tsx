import type { Metadata } from "next";

import { Costs } from "@/components/costs";

const title = "What each choice costs";
const summary =
  "Moved keys, waiting requests and moved rooms, counted for the same tasks at five sizes.";

export const metadata: Metadata = { title, description: summary };

export default function CostsPage() {
  return (
    <Costs
      title={title}
      summary={summary}
      source="https://github.com/moritzbrantner/server-lab/blob/main/web/lib/workloads.ts"
    />
  );
}
