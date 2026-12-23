import { FleetPlacementExperiment } from "@/components/global";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/placement/");

export default function Page() {
  return <FleetPlacementExperiment />;
}
