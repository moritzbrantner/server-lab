import init, { TwoRegionList } from "../wasm/server_lab_two_region_list.js";

let ready: Promise<unknown> | undefined;

/** Loads the Rust module once. It decides which writes are accepted and how they merge. */
export function loadTwoRegionList() {
  ready ??= init().catch((cause: unknown) => {
    // A later call may try again.
    ready = undefined;
    throw cause;
  });
  return ready;
}

export type RegionView = {
  items: { items: { id: string; value: string }[] };
  unsent: number;
  accepted: number;
  rejected: number;
};
export type TwoRegionView = { regions: RegionView[]; connected: boolean; sameState: boolean };

export function readTwoRegionView(list: TwoRegionList): TwoRegionView {
  return JSON.parse(list.view_json()) as TwoRegionView;
}

export { TwoRegionList };
