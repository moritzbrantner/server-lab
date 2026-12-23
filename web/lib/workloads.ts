import {
  type RegionOwnedRoom,
  type ServerDistributionPolicy,
  type ServerProcessDefinition,
  compareHostFailure,
} from "./server-distribution";
import { simulateSharding } from "./sharding-model";
import { type LoadBalancingPolicy, simulate } from "./simulation";

/**
 * Workloads that count exact work in the browser models. `scripts/performance.ts` compares them
 * with `.performance/results.json`, and the benchmarks page charts that file and can run them again.
 * They use whole numbers only, so every browser counts the same. They measure no real server.
 */
export type Unit = "keys" | "ms" | "requests" | "rooms" | "units";
export type Quantity = { id: string; label: string; unit: Unit; description?: string };
export type Workload = {
  id: string;
  label: string;
  description: string;
  seed: number;
  size: { label: string; values: readonly number[] };
  variants: readonly { id: string; label: string }[];
  useful: Quantity;
  induced: readonly Quantity[];
  count(variant: string, size: number): Record<string, number>;
};
export type Row = { variant: string; size: number; counts: Record<string, number> };

export const workloads: readonly Workload[] = [
  {
    id: "sharding",
    label: "Adding a shard",
    description: "Keys on eight nodes. A ninth node joins, and some keys have to move.",
    seed: 0,
    size: { label: "Keys", values: [250, 500, 1000, 2000, 4000] },
    variants: [
      { id: "modulo", label: "Hash modulo nodes" },
      { id: "ring-1", label: "Ring, 1 point per node" },
      { id: "ring-100", label: "Ring, 100 points per node" },
    ],
    useful: { id: "keys", label: "Keys", unit: "keys" },
    induced: [
      {
        id: "moved_keys",
        label: "Keys moved",
        unit: "keys",
        description: "An even split needs only one key in nine on the new node.",
      },
      {
        id: "fullest_node_keys",
        label: "Keys on the fullest node",
        unit: "keys",
        description: "After the ninth node joined.",
      },
    ],
    count(variant, size) {
      const [strategy, points] = variant.split("-");
      const result = simulateSharding({
        keyCount: size,
        nodeCount: 8,
        virtualNodesPerNode: Number(points ?? 1),
        strategy: strategy === "modulo" ? "modulo" : "consistent-hash",
        hotKeyWeight: 1,
      });
      return {
        keys: result.after.reduce((sum, node) => sum + node.keys, 0),
        moved_keys: result.movedKeys,
        fullest_node_keys: Math.max(...result.after.map((node) => node.keys)),
      };
    },
  },
  {
    id: "slow-replica",
    label: "One slow replica",
    description:
      "A request arrives every 10 ms at four replicas with one worker each. Three need 30 ms per request and one needs 90 ms, so the load is just below the capacity.",
    seed: 24_311,
    size: { label: "Requests", values: [100, 200, 400, 800, 1600] },
    variants: [
      { id: "round-robin", label: "Round robin" },
      { id: "random", label: "Random" },
      { id: "least-connections", label: "Fewest open requests" },
    ],
    useful: { id: "completed", label: "Requests completed", unit: "requests" },
    induced: [
      {
        id: "dropped",
        label: "Requests dropped",
        unit: "requests",
        description: "Each replica holds up to eight waiting requests.",
      },
      {
        id: "waited_ms",
        label: "Waiting time",
        unit: "ms",
        description: "Simulated time in queues, added up over all completed requests.",
      },
    ],
    count(variant, size) {
      const result = simulate({
        requestCount: size,
        requestsPerSecond: 100,
        policy: variant as LoadBalancingPolicy,
        overloadPolicy: "queue",
        maxQueueWaitMs: 0,
        backpressureLimit: 0,
        seed: this.seed,
        latencyJitterMs: 0,
        nodes: [30, 30, 30, 90].map((serviceTimeMs, index) => ({
          id: `replica-${index + 1}`,
          serviceTimeMs,
          networkLatencyMs: 5,
          maxConcurrentRequests: 1,
          queueCapacity: 8,
        })),
      });
      return {
        completed: result.successfulRequests,
        dropped: result.failedRequests,
        waited_ms: result.requests.reduce((sum, request) => sum + (request.queueDelayMs ?? 0), 0),
      };
    },
  },
  {
    id: "host-failure",
    label: "Losing a host",
    description:
      "Rooms on three hosts with two processes each. One host fails, and the others have enough room.",
    seed: 0,
    size: { label: "Rooms", values: [15, 30, 60, 120, 240] },
    variants: [
      { id: "round-robin", label: "Round robin" },
      { id: "least-loaded", label: "Least loaded" },
      { id: "rendezvous", label: "Rendezvous hash" },
      { id: "power-of-two", label: "Two choices" },
    ],
    useful: {
      id: "rooms_kept",
      label: "Rooms that stay",
      unit: "rooms",
      description: "Their players notice nothing.",
    },
    induced: [
      {
        id: "extra_moves",
        label: "Extra moves",
        unit: "rooms",
        description: "Rooms that move although their own host still works.",
      },
      {
        id: "fullest_process_units",
        label: "Load of the fullest process",
        unit: "units",
        description: "Before the failure. A room counts as one to five units.",
      },
    ],
    count(variant, size) {
      const rooms = Array.from({ length: size }, (_, index): RegionOwnedRoom => ({
        roomId: `room-${index + 1}`,
        regionId: "eu-central",
        demandUnits: 1 + (index % 5),
      }));
      const processes = ["a", "b", "c"].flatMap((host) =>
        [1, 2].map((process): ServerProcessDefinition => ({
          processId: `host-${host}-p${process}`,
          hostId: `host-${host}`,
          failureDomain: `host-${host}`,
          regionId: "eu-central",
          capacityUnits: size * 5,
          healthy: true,
          draining: false,
        })),
      );
      const result = compareHostFailure(
        variant as ServerDistributionPolicy,
        rooms,
        processes,
        "host-a",
      );
      return {
        rooms_kept: result.unchangedRooms,
        extra_moves: result.extraMoves,
        fullest_process_units: Math.max(
          ...result.baseline.processes.map((process) => process.usedUnits),
        ),
      };
    },
  },
];

export function runWorkload(workload: Workload): Row[] {
  return workload.variants.flatMap(({ id }) =>
    workload.size.values.map((size) => ({
      variant: id,
      size,
      counts: workload.count(id, size),
    })),
  );
}

export function runWorkloads() {
  return workloads.map((workload) => ({
    id: workload.id,
    seed: workload.seed,
    results: runWorkload(workload),
  }));
}
