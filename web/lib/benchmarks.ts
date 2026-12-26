import committed from "../../.performance/results.json";
import { type Row, type Workload, workloads } from "./workloads";

/** The committed results that CI reproduces exactly. */
export function committedRows(workload: Workload): Row[] {
  const found = committed.find((entry) => entry.id === workload.id);
  if (!found) throw new Error(`no committed results for ${workload.id}`);
  return found.results as Row[];
}

export function findWorkload(id: string | null | undefined): Workload {
  return workloads.find((workload) => workload.id === id) ?? workloads[0];
}

/** What the committed counts say at the largest size: the answer, then the comparison. */
export function conclusion(workload: Workload): [answer: string, comparison: string] {
  const largest = Math.max(...workload.size.values);
  const count = (variant: string, quantity: string) => {
    const row = committedRows(workload).find(
      (entry) => entry.variant === variant && entry.size === largest,
    );
    const value = row?.counts[quantity];
    if (value === undefined) throw new Error(`no count ${quantity} for ${variant}`);
    return value.toLocaleString("en");
  };
  const size = largest.toLocaleString("en");
  switch (workload.id) {
    case "sharding":
      return [
        "A ring of hashes moves the fewest keys.",
        `When a ninth node joins ${size} keys, a ring with 100 points per node moves ${count("ring-100", "moved_keys")} of them. Hash modulo moves ${count("modulo", "moved_keys")}. One point per node also moves few, but leaves ${count("ring-1", "fullest_node_keys")} keys on the fullest node.`,
      ];
    case "slow-replica":
      return [
        "Sending requests to the replica with the fewest open ones avoids the slow one.",
        `Of ${size} requests it drops ${count("least-connections", "dropped")}. Round robin drops ${count("round-robin", "dropped")} and a random choice ${count("random", "dropped")}.`,
      ];
    case "host-failure":
      return [
        "Rendezvous hashing disturbs the fewest rooms.",
        `When a host with some of ${size} rooms fails, it moves ${count("rendezvous", "extra_moves")} rooms without need. Round robin moves ${count("round-robin", "extra_moves")} and least loaded ${count("least-loaded", "extra_moves")}. In return, its fullest process carries ${count("rendezvous", "fullest_process_units")} units instead of ${count("least-loaded", "fullest_process_units")}.`,
      ];
    default:
      throw new Error(`no conclusion for ${workload.id}`);
  }
}

/** How many counts of a new run differ from the committed ones. */
export function countDifferences(workload: Workload, rows: Row[]) {
  const expected = committedRows(workload).flatMap((row) => Object.values(row.counts));
  const actual = rows.flatMap((row) => Object.values(row.counts));
  return {
    counts: expected.length,
    different: expected.filter((value, index) => value !== actual[index]).length,
  };
}
