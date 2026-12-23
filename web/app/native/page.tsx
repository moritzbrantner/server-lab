import { NativeExperiments } from "@/components/native";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/native/");

export default function Page() {
  return <NativeExperiments />;
}
