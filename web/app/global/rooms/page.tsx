import { RoomOwnerExperiment } from "@/components/global";
import { pageMetadata } from "@/lib/pages";

export const metadata = pageMetadata("/global/rooms/");

export default function Page() {
  return <RoomOwnerExperiment />;
}
