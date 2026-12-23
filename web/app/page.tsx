import { RoutingExperiment } from "@/components/routing";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/");

export default function Page() {
  return <RoutingExperiment />;
}
