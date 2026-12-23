import { GameLatencyExperiment } from "@/components/global";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/latency/");

export default function Page() {
  return <GameLatencyExperiment />;
}
