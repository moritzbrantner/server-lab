import { CacheExperiment } from "@/components/systems";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/systems/");

export default function Page() {
  return <CacheExperiment />;
}
