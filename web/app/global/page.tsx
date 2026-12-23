import { IngressExperiment } from "@/components/global";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/");

export default function Page() {
  return <IngressExperiment />;
}
