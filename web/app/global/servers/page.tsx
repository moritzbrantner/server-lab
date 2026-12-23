import { ServerDistributionExperiment } from "@/components/global";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/servers/");

export default function Page() {
  return <ServerDistributionExperiment />;
}
