import { FailureDomainExperiment } from "@/components/recovery";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/recovery/zones/");

export default function Page() {
  return <FailureDomainExperiment />;
}
