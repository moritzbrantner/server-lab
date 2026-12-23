import { RecoveryExperiment } from "@/components/recovery";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/recovery/");

export default function Page() {
  return <RecoveryExperiment />;
}
