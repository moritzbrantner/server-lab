"use client";

import { useMemo } from "react";

import { ms, percent, words } from "@/lib/format";
import {
  type LoadBalancingPolicy,
  type OverloadPolicy,
  type RequestResult,
  type ServerNodeConfig,
  simulate,
} from "@/lib/simulation";

import {
  BarList,
  DataTable,
  Experiment,
  Findings,
  Numbers,
  Outcome,
  Presets,
  Readings,
  Route,
  SeedControl,
  SelectControl,
  SwitchControl,
  useSettings,
} from "./experiment";

const policies: Record<LoadBalancingPolicy, string> = {
  "round-robin": "Round robin",
  "least-connections": "Least connections",
  random: "Random",
};
const overloadPolicies: Record<OverloadPolicy, string> = {
  queue: "Wait in a bounded queue",
  reject: "Reject when busy",
  "shed-load": "Drop when the wait is too long",
};
const requestCount = 120;

const initial = {
  policy: "round-robin" as LoadBalancingPolicy,
  overloadPolicy: "queue" as OverloadPolicy,
  replicas: 3,
  requestsPerSecond: 20,
  networkLatencyMs: 25,
  serviceTimeMs: 40,
  latencyJitterMs: 8,
  maxConcurrentRequests: 2,
  queueCapacity: 6,
  maxQueueWaitMs: 120,
  burst: false,
  burstMultiplier: 4,
  backpressure: false,
  backpressureLimit: 8,
  failure: true,
  slowReplica: false,
  seed: 7,
};
type Settings = typeof initial;

const calm: Partial<Settings> = {
  failure: false,
  slowReplica: false,
  backpressure: false,
  burst: false,
  policy: "least-connections",
  overloadPolicy: "queue",
  networkLatencyMs: 20,
  latencyJitterMs: 4,
  serviceTimeMs: 40,
  maxQueueWaitMs: 120,
};

function run(settings: Settings) {
  const spanMs = ((requestCount - 1) * 1000) / settings.requestsPerSecond;
  const nodes = Array.from({ length: settings.replicas }, (_, index): ServerNodeConfig => {
    const slow = settings.slowReplica && settings.replicas > 1 && index === settings.replicas - 1;
    return {
      id: `server-${index + 1}`,
      serviceTimeMs: slow ? settings.serviceTimeMs * 4 : settings.serviceTimeMs,
      networkLatencyMs: settings.networkLatencyMs,
      maxConcurrentRequests: settings.maxConcurrentRequests,
      queueCapacity: settings.queueCapacity,
      failures:
        settings.failure && index === 0
          ? [{ startMs: spanMs * 0.35, endMs: spanMs * 0.7 }]
          : undefined,
    };
  });
  const result = simulate({
    requestCount,
    requestsPerSecond: settings.requestsPerSecond,
    policy: settings.policy,
    overloadPolicy: settings.overloadPolicy,
    maxQueueWaitMs: settings.maxQueueWaitMs,
    backpressureLimit: settings.backpressure ? settings.backpressureLimit : 0,
    burst: settings.burst
      ? {
          startRequest: Math.floor(requestCount * 0.35),
          requestCount: Math.floor(requestCount * 0.3),
          multiplier: settings.burstMultiplier,
        }
      : undefined,
    seed: settings.seed,
    latencyJitterMs: settings.latencyJitterMs,
    nodes,
  });
  return { nodes, result };
}

export function RoutingExperiment() {
  const [settings, update] = useSettings(initial);
  const { nodes, result } = useMemo(() => run(settings), [settings]);
  const peakRouted = Math.max(1, ...result.nodeMetrics.map((metric) => metric.routedRequests));

  return (
    <Experiment
      path="/"
      note="The model replays the same requests for the same settings and seed. It is not a benchmark. Requests end when the reply arrives, so the network delay counts twice."
      controls={
        <>
          <Presets
            items={[
              [
                "Steady",
                () =>
                  update({
                    ...calm,
                    replicas: 3,
                    requestsPerSecond: 20,
                    maxConcurrentRequests: 2,
                    queueCapacity: 6,
                  }),
              ],
              [
                "Saturated",
                () =>
                  update({
                    ...calm,
                    replicas: 2,
                    requestsPerSecond: 70,
                    maxConcurrentRequests: 1,
                    queueCapacity: 4,
                  }),
              ],
              [
                "Burst",
                () =>
                  update({
                    ...calm,
                    replicas: 2,
                    requestsPerSecond: 20,
                    maxConcurrentRequests: 1,
                    queueCapacity: 5,
                    burst: true,
                    burstMultiplier: 5,
                  }),
              ],
            ]}
          />
          <SelectControl
            label="Load balancer"
            value={settings.policy}
            options={policies}
            onChange={(policy) => update({ policy })}
          />
          <SelectControl
            label="When all workers are busy"
            value={settings.overloadPolicy}
            options={overloadPolicies}
            onChange={(overloadPolicy) => update({ overloadPolicy })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "replicas", label: "Replicas", min: 1, max: 6 },
              { key: "requestsPerSecond", label: "Requests", min: 2, max: 100, unit: "per s" },
              { key: "maxConcurrentRequests", label: "Workers per replica", min: 1, max: 8 },
              { key: "queueCapacity", label: "Queue places", min: 0, max: 24 },
              {
                key: "networkLatencyMs",
                label: "One-way delay",
                min: 0,
                max: 160,
                step: 5,
                unit: "ms",
              },
              {
                key: "serviceTimeMs",
                label: "Service time",
                min: 5,
                max: 240,
                step: 5,
                unit: "ms",
              },
              { key: "latencyJitterMs", label: "Jitter", min: 0, max: 60, step: 2, unit: "ms" },
            ]}
          />
          {settings.overloadPolicy === "shed-load" ? (
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "maxQueueWaitMs",
                  label: "Longest wait",
                  min: 0,
                  max: 500,
                  step: 10,
                  unit: "ms",
                },
              ]}
            />
          ) : null}
          <SwitchControl
            label="Burst in the middle"
            checked={settings.burst}
            onChange={(burst) => update({ burst })}
          />
          {settings.burst ? (
            <Numbers
              settings={settings}
              update={update}
              fields={[{ key: "burstMultiplier", label: "Burst rate", min: 2, max: 8, unit: "×" }]}
            />
          ) : null}
          <SwitchControl
            label="Client limits open requests"
            checked={settings.backpressure}
            onChange={(backpressure) => update({ backpressure })}
          />
          {settings.backpressure ? (
            <Numbers
              settings={settings}
              update={update}
              fields={[{ key: "backpressureLimit", label: "Open requests", min: 1, max: 32 }]}
            />
          ) : null}
          <SwitchControl
            label="server-1 fails in the middle"
            checked={settings.failure}
            onChange={(failure) => update({ failure })}
          />
          <SwitchControl
            label="Last replica is 4× slower"
            checked={settings.slowReplica}
            onChange={(slowReplica) => update({ slowReplica })}
          />
          <SeedControl value={settings.seed} onCommit={(seed) => update({ seed })} />
        </>
      }
    >
      <Route
        label="Request path"
        items={[
          {
            title: "Clients",
            value: `${settings.requestsPerSecond} requests/s`,
            detail: settings.burst ? `${settings.burstMultiplier}× during the burst` : undefined,
          },
          { title: "Load balancer", value: policies[settings.policy] },
          {
            title: "Replicas",
            value: `${settings.replicas} × ${settings.maxConcurrentRequests} workers`,
            detail: `${result.nominalServiceCapacityPerSecond.toFixed(1)} requests/s capacity`,
          },
        ]}
      />
      <LatencyColumns requests={result.requests} />
      <BarList
        label="Requests per replica"
        max={peakRouted}
        items={result.nodeMetrics.map((metric, index) => {
          const notes = [
            nodes[index].failures ? "fails" : "",
            nodes[index].serviceTimeMs === settings.serviceTimeMs ? "" : "slow",
            metric.rejectedRequests > 0 ? `${metric.rejectedRequests} dropped` : "",
          ].filter(Boolean);
          return {
            name: metric.nodeId,
            value: metric.routedRequests,
            note: notes.join(", "),
            text: `${metric.successfulRequests} of ${metric.routedRequests} completed, at most ${metric.peakQueueDepth} queued, ${metric.peakInFlight} open`,
          };
        })}
      />
      <Readings
        items={[
          ["Availability", percent(result.availability)],
          ["Completed", `${result.successfulRequests} of ${result.attemptedRequests}`],
          ["Median latency", ms(result.p50LatencyMs)],
          ["95th percentile latency", ms(result.p95LatencyMs)],
          ["Requests queued", result.queuedRequests],
          ["95th percentile queue wait", ms(result.p95QueueDelayMs)],
          ["Arriving", `${result.measuredArrivalRatePerSecond.toFixed(1)}/s`],
          ["Completing", `${result.throughputPerSecond.toFixed(1)}/s`],
          ["Capacity", `${result.nominalServiceCapacityPerSecond.toFixed(1)}/s`],
          ["Dropped by overload", result.overloadDroppedRequests],
        ]}
      />
      <Findings
        items={[
          [
            "Queues",
            `${result.queuedRequests} requests waited for a worker. A queue turns overload into latency. It adds no capacity.`,
          ],
          [
            "Load balancing",
            "Round robin gives every replica the same number of requests. Least connections sends fewer to a slow one.",
          ],
          [
            "Overload",
            `${result.overloadDroppedRequests} requests were dropped. Rejecting early keeps the latency of the others low.`,
          ],
          [
            "Failure",
            settings.failure
              ? `server-1 is gone for 35% of the run, and ${percent(result.availability)} of the requests still succeed.`
              : "No replica fails in this run.",
          ],
          [
            "Bursts",
            settings.burst
              ? `30% of the requests arrive ${settings.burstMultiplier}× faster. That can overflow a queue even when the average rate is safe.`
              : "All requests arrive at an even rate.",
          ],
          [
            "Client limit",
            settings.backpressure
              ? `The client held requests back for ${result.meanBackpressureDelayMs.toFixed(1)} ms on average, so they wait there and not on the server.`
              : "The client sends every request at once, however many are open.",
          ],
        ]}
      />
      <DataTable
        title="Little's law: open requests = completion rate × mean latency"
        columns={["Mean open requests", "Completed", "Mean latency", "Rate × latency"]}
        rows={[
          [
            result.averageInSystem.toFixed(2),
            `${result.throughputPerSecond.toFixed(2)}/s`,
            ms(result.meanLatencyMs),
            result.littleLawEstimate.toFixed(2),
          ],
        ]}
      />
      <DataTable
        title="First 12 requests"
        columns={[
          "Request",
          "Planned",
          "Sent",
          "Replica",
          "Result",
          "Queue",
          "Held back",
          "Latency",
        ]}
        rows={result.requests.slice(0, 12).map((request) => [
          request.requestId + 1,
          ms(request.scheduledArrivalMs, 0),
          ms(request.arrivalMs, 0),
          request.nodeId ?? "none",
          <Outcome key="result" good={request.success}>
            {request.success ? "completed" : words(request.failureReason ?? "failed")}
          </Outcome>,
          ms(request.queueDelayMs),
          ms(request.backpressureDelayMs),
          ms(request.latencyMs),
        ])}
      />
    </Experiment>
  );
}

function LatencyColumns({ requests }: { requests: readonly RequestResult[] }) {
  const max = Math.max(1, ...requests.map((request) => request.latencyMs ?? 0));
  const share = (value: number) => `${(value / max) * 100}%`;
  return (
    <figure className="grid gap-2 text-xs text-muted-foreground">
      <figcaption className="flex justify-between gap-3">
        <span className="text-sm font-medium text-foreground">Latency of all requests</span>
        <span className="tabular-nums">highest {max.toFixed(0)} ms</span>
      </figcaption>
      <div
        role="img"
        aria-label="Latency of all requests"
        className="flex h-36 items-end gap-px border-y"
      >
        {requests.map((request) => (
          <span
            key={request.requestId}
            title={`Request ${request.requestId + 1}: ${
              request.success ? ms(request.latencyMs) : words(request.failureReason ?? "failed")
            }`}
            className="flex h-full min-w-0 flex-1 flex-col justify-end"
          >
            {request.success && request.latencyMs !== null ? (
              <>
                <span className="bg-warning" style={{ height: share(request.queueDelayMs ?? 0) }} />
                <span
                  className="bg-primary"
                  style={{ height: share(request.latencyMs - (request.queueDelayMs ?? 0)) }}
                />
              </>
            ) : (
              <span className="h-full bg-destructive/50" />
            )}
          </span>
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {(
          [
            ["bg-primary", "network and work"],
            ["bg-warning", "waiting in the queue"],
            ["bg-destructive/50", "failed or dropped"],
          ] as const
        ).map(([tone, label]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 rounded-sm ${tone}`} />
            {label}
          </li>
        ))}
      </ul>
    </figure>
  );
}
