import { TwoWritersExperiment } from "@/components/two-writers";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/replication/two-writers/");

export default function Page() {
  return <TwoWritersExperiment />;
}
