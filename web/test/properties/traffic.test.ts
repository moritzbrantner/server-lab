import { describe, expect, test } from "bun:test";
import * as fc from "fast-check";

import { type AdmissionPolicy, simulateAdmission } from "../../lib/admission-model";
import { simulateFlow } from "../../lib/flow-model";
import { failureDomainAvailability, simulateElection, simulateRecovery } from "../../lib/recovery";
import { type SimulationConfig, simulate } from "../../lib/simulation";
import { settings } from "./settings";

const whole = (min: number, max: number) => fc.integer({ min, max });

const service = fc.record<SimulationConfig>({
  requestCount: whole(1, 120),
  requestsPerSecond: whole(5, 200),
  policy: fc.constantFrom("round-robin", "least-connections", "random"),
  overloadPolicy: fc.constantFrom("queue", "reject", "shed-load"),
  maxQueueWaitMs: whole(0, 300),
  backpressureLimit: whole(0, 20),
  seed: whole(0, 0xffffffff),
  latencyJitterMs: whole(0, 30),
  nodes: fc
    .array(
      fc.record({
        serviceTimeMs: whole(1, 200),
        networkLatencyMs: whole(0, 60),
        maxConcurrentRequests: whole(1, 4),
        queueCapacity: whole(0, 10),
        failures: fc.array(
          fc.tuple(whole(0, 2000), whole(1, 1500)).map(([startMs, length]) => ({
            startMs,
            endMs: startMs + length,
          })),
          { maxLength: 2 },
        ),
      }),
      { minLength: 1, maxLength: 5 },
    )
    .map((nodes) => nodes.map((node, index) => ({ ...node, id: `replica-${index}` }))),
});

/** One replica as a real queue, one millisecond at a time. Shares no code with the model. */
function replicaByMillisecond(input: {
  requests: number;
  interval: number;
  serviceTime: number;
  workers: number;
  capacity: number;
}) {
  const waiting: number[] = [];
  const running: { request: number; left: number }[] = [];
  const waited: (number | null)[] = Array.from({ length: input.requests }, () => null);
  const arrival = (request: number) => request * input.interval;
  for (let now = 0, next = 0; next < input.requests || waiting.length > 0; now += 1) {
    for (const job of running) job.left -= 1;
    for (let index = running.length - 1; index >= 0; index -= 1) {
      if (running[index]!.left === 0) running.splice(index, 1);
    }
    const start = () => {
      while (running.length < input.workers && waiting.length > 0) {
        const request = waiting.shift()!;
        waited[request] = now - arrival(request);
        running.push({ request, left: input.serviceTime });
      }
    };
    start();
    if (next < input.requests && now === arrival(next)) {
      if (running.length < input.workers || waiting.length < input.capacity) waiting.push(next);
      next += 1;
      start();
    }
  }
  return waited;
}

describe("requests at replicas", () => {
  test("one replica matches a queue that is stepped every millisecond", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(1, 2, 4, 5, 8, 10, 20, 25, 40),
        whole(1, 90),
        whole(1, 4),
        whole(0, 10),
        whole(1, 80),
        (interval, serviceTime, workers, capacity, requests) => {
          const result = simulate({
            requestCount: requests,
            requestsPerSecond: 1000 / interval,
            policy: "round-robin",
            overloadPolicy: "queue",
            maxQueueWaitMs: 0,
            backpressureLimit: 0,
            seed: 1,
            latencyJitterMs: 0,
            nodes: [
              {
                id: "only",
                serviceTimeMs: serviceTime,
                networkLatencyMs: 0,
                maxConcurrentRequests: workers,
                queueCapacity: capacity,
              },
            ],
          });
          expect(result.requests.map((request) => request.queueDelayMs)).toEqual(
            replicaByMillisecond({ requests, interval, serviceTime, workers, capacity }),
          );
        },
      ),
      settings,
    );
  });

  test("every request ends once, and Little's law holds", () => {
    fc.assert(
      fc.property(service, (config) => {
        const result = simulate(config);
        expect(result.successfulRequests + result.failedRequests).toBe(config.requestCount);
        expect(result.averageInSystem).toBeCloseTo(result.littleLawEstimate, 6);
        for (const [index, node] of result.nodeMetrics.entries()) {
          const { maxConcurrentRequests, queueCapacity } = config.nodes[index]!;
          expect(node.successfulRequests + node.rejectedRequests).toBe(node.routedRequests);
          expect(node.peakQueueDepth).toBeLessThanOrEqual(queueCapacity);
          expect(node.peakInFlight).toBeLessThanOrEqual(maxConcurrentRequests + queueCapacity);
        }
        for (const request of result.requests) {
          const node = config.nodes.find(({ id }) => id === request.nodeId);
          const failed = node?.failures?.some(
            ({ startMs, endMs }) => request.arrivalMs >= startMs && request.arrivalMs < endMs,
          );
          expect(failed ?? false).toBe(false);
        }
      }),
      settings,
    );
  });
});

describe("admission", () => {
  test("each limit keeps its promise", () => {
    const config = fc.record({
      requestCount: whole(0, 150),
      baseRequestsPerSecond: whole(1, 100),
      burstMultiplier: whole(1, 10),
      serviceTimeMs: whole(0, 500),
      backendConcurrency: whole(1, 20),
      tokenCapacity: whole(0, 30),
      tokenRefillPerSecond: whole(0, 60),
    });
    fc.assert(
      fc.property(config, (shared) => {
        const run = (policy: AdmissionPolicy) => simulateAdmission({ ...shared, policy });
        expect(run("none").admitted).toBe(shared.requestCount);
        const limited = run("concurrency-limit");
        expect(limited.peakInFlight).toBeLessThanOrEqual(shared.backendConcurrency);
        expect(limited.overCapacityAdmissions).toBe(0);
        // Between any two requests, the bucket cannot give more than its content and its refill.
        const admitted = run("token-bucket").requests.filter((request) => request.admitted);
        admitted.forEach((first, start) =>
          admitted.slice(start).forEach((last, count) => {
            const refill =
              ((last.arrivalMs - first.arrivalMs) / 1000) * shared.tokenRefillPerSecond;
            expect(count + 1).toBeLessThanOrEqual(shared.tokenCapacity + refill + 1e-6);
          }),
        );
      }),
      { ...settings, numRuns: 100 },
    );
  });
});

describe("connection pools", () => {
  test("another connection never makes a request slower when all are open already", () => {
    const config = fc.record({
      parentRequests: whole(1, 30),
      fanout: whole(1, 8),
      poolSize: whole(1, 12),
      normalServiceMs: whole(1, 40),
      slowServiceMs: whole(40, 400),
      slowEvery: whole(0, 9),
      handshakeMs: fc.constant(0),
      reuseConnections: fc.boolean(),
      parentArrivalIntervalMs: whole(0, 80),
    });
    fc.assert(
      fc.property(config, (small) => {
        const before = simulateFlow(small);
        const after = simulateFlow({ ...small, poolSize: small.poolSize + 1 });
        expect(before.totalChildren).toBe(small.parentRequests * small.fanout);
        const freeAt = Array.from({ length: small.poolSize }, () => 0);
        for (const child of before.children) {
          freeAt.sort((left, right) => left - right);
          const start = Math.max(child.arrivalMs, freeAt[0]!);
          expect(child.startMs).toBe(start);
          freeAt[0] = start + (child.slow ? small.slowServiceMs : small.normalServiceMs);
        }
        after.children.forEach((child, index) =>
          expect(child.startMs).toBeLessThanOrEqual(before.children[index]!.startMs),
        );
      }),
      settings,
    );
  });
});

describe("recovery", () => {
  test("availability matches the sum over every combination of failures", () => {
    const share = whole(0, 10).map((tenths) => tenths / 10);
    const domains = fc.array(
      fc.record({ domainAvailability: share, nodeAvailability: share, replicas: whole(1, 3) }),
      { minLength: 1, maxLength: 3 },
    );
    fc.assert(
      fc.property(domains, (configured) => {
        const parts = configured.flatMap((domain, zone) => [
          { zone, up: domain.domainAvailability, node: false },
          ...Array.from({ length: domain.replicas }, () => ({
            zone,
            up: domain.nodeAvailability,
            node: true,
          })),
        ]);
        let available = 0;
        for (let state = 0; state < 2 ** parts.length; state += 1) {
          const works = parts.map((_, index) => Math.floor(state / 2 ** index) % 2 === 1);
          const answers = parts.some(
            (part, index) =>
              part.node &&
              works[index] &&
              works[parts.findIndex(({ zone, node }) => zone === part.zone && !node)],
          );
          const chance = parts.reduce(
            (product, { up }, i) => product * (works[i] ? up : 1 - up),
            1,
          );
          if (answers) available += chance;
        }
        expect(failureDomainAvailability(configured)).toBeCloseTo(available, 9);
      }),
      { ...settings, numRuns: 60 },
    );
  });

  test("retries stay within their budget and never hide a lost request", () => {
    const config = fc.record({
      start: whole(0, 2000),
      length: whole(1, 3000),
      maxRetries: whole(0, 4),
      active: fc.boolean(),
      breaker: fc.boolean(),
      seed: whole(0, 1_000_000),
    });
    fc.assert(
      fc.property(config, ({ start, length, maxRetries, active, breaker, seed }) => {
        const failure = { startMs: start, endMs: start + length };
        const nodes = ["a", "b"].map((id, index) => ({
          id,
          failureDomain: id,
          serviceTimeMs: 20,
          networkLatencyMs: 5,
          failures: index === 0 ? [failure] : [],
        }));
        const result = simulateRecovery({
          requestCount: 60,
          requestsPerSecond: 20,
          seed,
          nodes,
          healthCheckMode: active ? "active" : "passive",
          healthCheckIntervalMs: 100,
          healthFailureThreshold: 2,
          failoverDelayMs: 200,
          attemptTimeoutMs: 50,
          retry: { maxRetries, baseBackoffMs: 40, jitterMs: 20 },
          circuitBreaker: { enabled: breaker, failureThreshold: 3, openMs: 300 },
        });
        expect(result.successfulRequests + result.failedRequests).toBe(60);
        for (const { attempts, success } of result.requests) {
          expect(attempts.length).toBeLessThanOrEqual(maxRetries + 1);
          expect(attempts.filter((attempt) => attempt.success)).toHaveLength(success ? 1 : 0);
          for (const attempt of attempts) {
            const down =
              attempt.nodeId === "a" &&
              attempt.startMs >= failure.startMs &&
              attempt.startMs < failure.endMs;
            if (attempt.success) expect(down).toBe(false);
          }
        }
      }),
      settings,
    );
  });

  test("a new leader needs a living majority and a later term, after the failure", () => {
    const outage = fc.option(fc.tuple(whole(0, 3000), whole(1, 3000)), { nil: undefined });
    const config = fc.record({
      outages: fc.array(outage, { minLength: 3, maxLength: 7 }),
      heartbeat: whole(20, 300),
      patience: whole(0, 900),
      duration: whole(0, 400),
    });
    fc.assert(
      fc.property(config, ({ outages, heartbeat, patience, duration }) => {
        const nodes = outages.map((window, index) => ({
          id: `node-${index}`,
          failures: window ? [{ startMs: window[0], endMs: window[0] + window[1] }] : [],
        }));
        const result = simulateElection({
          nodes,
          initialLeaderId: "node-0",
          initialTerm: 4,
          heartbeatIntervalMs: heartbeat,
          electionTimeoutMs: heartbeat + patience,
          electionDurationMs: duration,
        });
        const failure = nodes[0]!.failures[0];
        if (!result.electionSucceeded) return;
        const at = result.leaderElectedAtMs!;
        const alive = nodes.filter(
          ({ failures }) => !failures.some(({ startMs, endMs }) => at >= startMs && at < endMs),
        );
        expect(result.detectionAtMs!).toBeGreaterThanOrEqual(failure!.startMs);
        expect(alive.length * 2).toBeGreaterThan(nodes.length);
        expect(alive.map(({ id }) => id)).toContain(result.finalLeaderId!);
        expect(result.finalLeaderId).not.toBe("node-0");
        expect(result.finalTerm).toBe(5);
      }),
      settings,
    );
  });
});
