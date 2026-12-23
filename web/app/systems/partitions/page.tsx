import { PartitionExperiment } from "@/components/systems";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/systems/partitions/");

export default function Page() {
  return <PartitionExperiment />;
}
