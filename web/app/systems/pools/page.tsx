import { PoolExperiment } from "@/components/systems";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/systems/pools/");

export default function Page() {
  return <PoolExperiment />;
}
