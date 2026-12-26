import { Benchmarks } from "@/components/benchmarks";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/benchmarks/");

export default function BenchmarksPage() {
  return (
    <Benchmarks source="https://github.com/moritzbrantner/server-lab/blob/main/web/lib/workloads.ts" />
  );
}
