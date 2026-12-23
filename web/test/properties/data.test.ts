import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import { simulateCache } from "../../lib/cache-model";
import { simulateCap } from "../../lib/cap-model";
import {
  type FleetPlacementPolicy,
  generateRoomWorkload,
  placeFleet,
} from "../../lib/fleet-placement";
import { GLOBAL_REGIONS } from "../../lib/global-ingress";
import { simulateReplication } from "../../lib/replication";
import {
  type RegionOwnedRoom,
  type ServerDistributionPolicy,
  buildServerTopology,
  compareHostFailure,
} from "../../lib/server-distribution";
import { hashString, simulateSharding } from "../../lib/sharding-model";
import { settings } from "./settings";

const whole = (min: number, max: number) => fc.integer({ min, max });

describe("sharding", () => {
  /** Finds the owner by looking at every point instead of searching a sorted ring. */
  function ownerOnRing(key: string, nodes: number, points: number) {
    const target = hashString(key);
    let owner = 0;
    let nearest = Infinity;
    for (let node = 1; node <= nodes; node += 1) {
      for (let point = 0; point < points; point += 1) {
        const distance = (hashString(`node-${node}#${point}`) - target + 2 ** 32) % 2 ** 32;
        if (distance < nearest) [owner, nearest] = [node, distance];
      }
    }
    return owner;
  }

  test("the ring matches a search over all points, and keys move only to the new node", () => {
    fc.assert(
      fc.property(whole(1, 150), whole(2, 8), whole(1, 12), (keyCount, nodeCount, points) => {
        const result = simulateSharding({
          keyCount,
          nodeCount,
          virtualNodesPerNode: points,
          strategy: "consistent-hash",
          hotKeyWeight: 1,
        });
        const keys = Array.from({ length: keyCount }, (_, index) => `key-${index}`);
        for (const [nodes, loads] of [
          [nodeCount, result.before],
          [nodeCount + 1, result.after],
        ] as const) {
          const owners = keys.map((key) => ownerOnRing(key, nodes, points));
          loads.forEach((load, index) =>
            expect(load.keys).toBe(owners.filter((owner) => owner === index + 1).length),
          );
        }
        expect(result.movedKeys).toBe(result.after.at(-1)!.keys);
      }),
      { ...settings, numRuns: 100 },
    );
  });

  test("with 100 points per node, the new node takes about its fair share", () => {
    fc.assert(
      fc.property(whole(500, 3000), whole(2, 12), (keyCount, nodeCount) => {
        const { movedKeys, after } = simulateSharding({
          keyCount,
          nodeCount,
          virtualNodesPerNode: 100,
          strategy: "consistent-hash",
          hotKeyWeight: 1,
        });
        const fair = keyCount / (nodeCount + 1);
        expect(movedKeys).toBeGreaterThan(fair * 0.6);
        expect(movedKeys).toBeLessThan(fair * 1.6);
        expect(Math.max(...after.map(({ keys }) => keys))).toBeLessThan(fair * 1.6);
      }),
      settings,
    );
  });
});

describe("caching", () => {
  const config = fc.record({
    requestCount: whole(0, 200),
    cacheCapacity: whole(0, 5),
    ttlOperations: whole(1, 60),
    writeEvery: whole(0, 15),
    cacheLatencyMs: fc.constant(2),
    originLatencyMs: fc.constant(80),
  });

  test("the cache matches a list ordered by last use", () => {
    fc.assert(
      fc.property(config, fc.boolean(), (shared, invalidate) => {
        const result = simulateCache({
          ...shared,
          invalidationMode: invalidate ? "invalidate-on-write" : "ttl-only",
        });
        let list: { key: string; version: number; stored: number }[] = [];
        const newest: Record<string, number> = {};
        for (const { index, type, key, hit, stale } of result.operations) {
          if (type === "write") {
            newest[key] = (newest[key] ?? 0) + 1;
            if (invalidate) list = list.filter((entry) => entry.key !== key);
            continue;
          }
          const found = list.find(
            (entry) => entry.key === key && index - entry.stored < shared.ttlOperations,
          );
          expect(hit).toBe(found !== undefined);
          expect(stale).toBe(found !== undefined && found.version < (newest[key] ?? 0));
          if (invalidate) expect(stale).toBe(false);
          list = list.filter((entry) => entry.key !== key);
          list.push(found ?? { key, version: newest[key] ?? 0, stored: index });
          list = list.slice(Math.max(0, list.length - shared.cacheCapacity));
        }
        expect(result.hits + result.misses + result.writes).toBe(shared.requestCount);
      }),
      settings,
    );
  });
});

describe("partitions", () => {
  test("a quorum is never stale, and local answers never fail", () => {
    const config = fc
      .tuple(whole(1, 120), whole(0, 120), whole(0, 120), whole(0, 20))
      .map(([operationCount, first, second, lag]) => ({
        operationCount,
        operationsPerSecond: 20,
        localLatencyMs: 5,
        quorumLatencyMs: 80,
        asyncReplicationLagOperations: lag,
        partitionStartOperation: Math.min(first, second, operationCount),
        partitionEndOperation: Math.min(Math.max(first, second), operationCount),
      }));
    fc.assert(
      fc.property(config, (shared) => {
        const quorum = simulateCap({ ...shared, strategy: "quorum-consistency" });
        expect(quorum.staleReads + quorum.divergentWrites).toBe(0);
        for (const operation of quorum.operations) {
          expect(operation.success).toBe(!(operation.partitioned && operation.region === "B"));
        }
        const local = simulateCap({ ...shared, strategy: "local-availability" });
        expect(local.failedOperations).toBe(0);
        expect(local.reconciliationWrites).toBeLessThanOrEqual(local.divergentWrites);
      }),
      settings,
    );
  });
});

describe("replication", () => {
  test("every consistency rule keeps its promise", () => {
    const config = fc.record({
      replicaCount: whole(2, 7),
      replicationDelayMs: whole(0, 200),
      replicationJitterMs: whole(0, 150),
      writeTimeoutMs: whole(0, 600),
      readTimeoutMs: whole(0, 300),
      operationCount: whole(0, 60),
      operationIntervalMs: whole(0, 80),
      writeEvery: whole(1, 6),
      seed: whole(0, 1_000_000),
      cut: fc.option(fc.tuple(whole(0, 1000), whole(1, 1500)), { nil: undefined }),
    });
    fc.assert(
      fc.property(config, ({ cut, ...shared }) => {
        const base = cut
          ? {
              ...shared,
              partition: { replicaId: "replica-1", startMs: cut[0], endMs: cut[0] + cut[1] },
            }
          : shared;
        const run = (
          replicationMode: "asynchronous" | "quorum" | "synchronous",
          readConsistency: "eventual" | "leader" | "read-your-writes" | "quorum",
        ) => simulateReplication({ ...base, replicationMode, readConsistency });
        expect(run("quorum", "quorum").staleReads).toBe(0);
        expect(run("synchronous", "eventual").staleReads).toBe(0);
        expect(run("asynchronous", "leader").staleReads).toBe(0);
        const own = run("asynchronous", "read-your-writes");
        expect(own.readYourWritesViolations).toBe(0);
        const eventual = run("asynchronous", "eventual");
        expect(eventual.failedWrites).toBe(0);
        expect(eventual.finalCommittedVersion).toBe(eventual.successfulWrites);
      }),
      settings,
    );
  });
});

describe("rooms", () => {
  const rooms = fc.array(
    fc.record({ region: whole(0, 2), demandUnits: whole(1, 9), name: whole(0, 1_000_000) }),
    { maxLength: 60 },
  );
  const toRooms = (generated: { region: number; demandUnits: number; name: number }[]) =>
    generated.map(({ region, demandUnits, name }, index): RegionOwnedRoom => ({
      roomId: `room-${name}-${index}`,
      regionId: GLOBAL_REGIONS[region]!.id,
      demandUnits,
    }));

  test("no server gets more than it can hold or a room of another region", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<ServerDistributionPolicy>(
          "round-robin",
          "least-loaded",
          "rendezvous",
          "power-of-two",
        ),
        rooms,
        whole(1, 60),
        (policy, generated, capacity) => {
          const owned = toRooms(generated);
          const processes = buildServerTopology(capacity);
          const host = processes[0]!.hostId;
          const { baseline, failure, ...moves } = compareHostFailure(
            policy,
            owned,
            processes,
            host,
          );
          for (const { assignments, processes: used } of [baseline, failure]) {
            expect(assignments.map(({ roomId }) => roomId)).toEqual(owned.map((r) => r.roomId));
            for (const process of used) {
              const placed = assignments.filter((room) => room.processId === process.processId);
              const units = placed.reduce((sum, room) => sum + room.demandUnits, 0);
              expect(process.usedUnits).toBe(units);
              expect(units).toBeLessThanOrEqual(capacity);
              expect(placed.every((room) => room.regionId === process.regionId)).toBe(true);
            }
          }
          expect(failure.assignments.some((room) => room.hostId === host)).toBe(false);
          expect(moves.forcedMoves + moves.extraMoves + moves.unchangedRooms).toBe(
            baseline.assignedRooms,
          );
        },
      ),
      settings,
    );
  });

  test("with spare capacity, a rendezvous hash moves only the rooms of the failed host", () => {
    fc.assert(
      fc.property(rooms, (generated) => {
        const processes = buildServerTopology(1000);
        const result = compareHostFailure(
          "rendezvous",
          toRooms(generated),
          processes,
          processes[0]!.hostId,
        );
        expect(result.extraMoves).toBe(0);
        expect(result.rejectedAfterFailure).toBe(0);
      }),
      settings,
    );
  });

  test("no region gets more than it can hold", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<FleetPlacementPolicy>(
          "min-average-rtt",
          "min-worst-rtt",
          "load-aware",
          "rendezvous",
          "power-of-two",
        ),
        whole(1, 240),
        fc.array(fc.tuple(whole(1, 400), fc.boolean()), { minLength: 3, maxLength: 3 }),
        (policy, count, limits) => {
          const workload = generateRoomWorkload(count, "balanced");
          const capacities = limits.map(([capacityUnits, healthy], index) => ({
            regionId: GLOBAL_REGIONS[index]!.id,
            capacityUnits,
            healthy,
          }));
          const result = placeFleet(policy, workload, capacities);
          expect(result.assignedRooms + result.rejectedRooms).toBe(count);
          for (const region of result.regions) {
            const units = result.rooms
              .filter((room) => room.regionId === region.regionId)
              .reduce((sum, room) => sum + room.demandUnits, 0);
            expect(region.usedUnits).toBe(units);
            expect(units).toBeLessThanOrEqual(region.healthy ? region.capacityUnits : 0);
          }
        },
      ),
      settings,
    );
  });
});
