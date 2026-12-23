import { AdmissionExperiment } from "@/components/systems";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/systems/admission/");

export default function Page() {
  return <AdmissionExperiment />;
}
