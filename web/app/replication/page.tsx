import { ReplicationExperiment } from "@/components/replication";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/replication/");

export default function Page() {
  return <ReplicationExperiment />;
}
