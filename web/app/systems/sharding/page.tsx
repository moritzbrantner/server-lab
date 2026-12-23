import { ShardingExperiment } from "@/components/systems";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/systems/sharding/");

export default function Page() {
  return <ShardingExperiment />;
}
