import { expect, test } from "bun:test";

import contract from "../../../.performance/contract.json";
import { committedRows, conclusion, countDifferences, findWorkload } from "../../lib/benchmarks";
import { runWorkload, workloads } from "../../lib/workloads";

test("the contract names every workload, variant, size and count", () => {
  expect(
    contract.scenarios.map(({ id, dimensions, metrics }) => ({
      id,
      seed: dimensions.seed,
      variants: dimensions.variants,
      sizes: Object.values(dimensions)[0],
      counts: metrics.map(({ name }) => name),
    })),
  ).toEqual(
    workloads.map(({ id, seed, variants, size, useful, induced }) => ({
      id,
      seed,
      variants: variants.map((variant) => variant.id).join("+"),
      sizes: size.values.join("+"),
      counts: [useful, ...induced].map((quantity) => quantity.id),
    })),
  );
});

test("the conclusions name the best variant of the committed counts", () => {
  const best = {
    sharding: "ring-100",
    "slow-replica": "least-connections",
    "host-failure": "rendezvous",
  };
  const metric = {
    sharding: "moved_keys",
    "slow-replica": "dropped",
    "host-failure": "extra_moves",
  };
  for (const workload of workloads) {
    const id = workload.id as keyof typeof best;
    const [answer, comparison] = conclusion(workload);
    expect(answer).toEndWith(".");
    const largest = committedRows(workload).filter(
      ({ size }) => size === Math.max(...workload.size.values),
    );
    const winner = largest.find(({ variant }) => variant === best[id])!.counts[metric[id]];
    expect(comparison).toContain(winner.toLocaleString("en"));
    // One ring point per node moves even fewer keys, which the text says.
    const others = largest.filter(({ variant }) => variant !== best[id] && variant !== "ring-1");
    for (const { counts } of others) expect(winner).toBeLessThan(counts[metric[id]]);
  }
});

test("a different count is noticed", () => {
  const workload = findWorkload("slow-replica");
  const rows = runWorkload(workload);
  expect(countDifferences(workload, rows)).toEqual({ counts: 45, different: 0 });
  rows[0].counts.waited_ms += 1;
  expect(countDifferences(workload, rows).different).toBe(1);
});

test("every row has every count of its workload", () => {
  for (const workload of workloads) {
    const rows = committedRows(workload);
    expect(rows).toHaveLength(workload.variants.length * workload.size.values.length);
    for (const row of rows) {
      expect(Object.keys(row.counts)).toEqual(
        [workload.useful, ...workload.induced].map(({ id }) => id),
      );
    }
  }
});
