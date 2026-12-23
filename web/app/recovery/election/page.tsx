import { ElectionExperiment } from "@/components/recovery";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/recovery/election/");

export default function Page() {
  return <ElectionExperiment />;
}
