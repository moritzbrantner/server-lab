import { ServiceFailureExperiment } from "@/components/service-failure";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/failure/");

export default function Page() {
  return <ServiceFailureExperiment />;
}
