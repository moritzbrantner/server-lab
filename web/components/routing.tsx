"use client";

import { useMemo } from "react";

import { ms, percent, plural, words } from "@/lib/format";
import {
  type FailureReason,
  type LoadBalancingPolicy,
  type OverloadPolicy,
  type RequestResult,
  type ServerNodeConfig,
  simulate,
} from "@/lib/simulation";

import {
  DataTable,
  Experiment,
  More,
  Numbers,
  Outcome,
  Presets,
  Readings,
  SeedControl,
  SelectControl,
  SettingGroup,
  SwitchControl,
  useSettings,
} from "./experiment";
import { BarList, Legend, Phases, Route, type Span, Timeline } from "./pictures";

const policies: Record<LoadBalancingPolicy, string> = {
  "round-robin": "Round robin",
  "least-connections": "Least connections",
  random: "Random",
};
const policyHints: Record<LoadBalancingPolicy, string> = {
  "round-robin": "Takes the replicas in turn, so every one gets the same number of requests.",
  "least-connections":
    "Picks the replica with the fewest open requests, so a slow one gets fewer of them.",
  random: "Picks any working replica.",
};
const overloadPolicies: Record<OverloadPolicy, string> = {
  queue: "Wait in a bounded queue",
  reject: "Reject when busy",
  "shed-load": "Drop when the wait is too long",
};
const overloadHints: Record<OverloadPolicy, string> = {
  queue:
    "Requests wait in line until all queue places are taken. A queue adds waiting time, not capacity.",
  reject: "Nobody waits. A rejected request fails at once, and the others stay fast.",
  "shed-load": "Requests wait only if their turn comes soon enough.",
};
const failureTexts: Record<FailureReason, string> = {
  "no-healthy-node": "no replica was working",
  "over-capacity": "all workers were busy",
  "queue-full": "all workers and queue places were taken",
  "shed-load": "the wait would have been too long",
};
const requestCount = 120;
const burst = {
  startRequest: Math.floor(requestCount * 0.35),
  requestCount: Math.floor(requestCount * 0.3),
};

const calm = {
  failure: false,
  slowReplica: false,
  backpressure: false,
  burst: false,
  policy: "least-connections" as LoadBalancingPolicy,
  overloadPolicy: "queue" as OverloadPolicy,
  networkLatencyMs: 20,
  latencyJitterMs: 4,
  serviceTimeMs: 40,
  maxQueueWaitMs: 120,
};
const burstExample = {
  ...calm,
  replicas: 2,
  requestsPerSecond: 20,
  maxConcurrentRequests: 1,
  queueCapacity: 5,
  burst: true,
  burstMultiplier: 5,
};
const initial = { ...burstExample, backpressureLimit: 8, seed: 7 };
type Settings = typeof initial;

const examples: readonly (readonly [string, Partial<Settings>])[] = [
  [
    "Steady",
    {
      ...calm,
      replicas: 3,
      requestsPerSecond: 20,
      maxConcurrentRequests: 2,
      queueCapacity: 6,
    },
  ],
  [
    "Saturated",
    {
      ...calm,
      replicas: 2,
      requestsPerSecond: 70,
      maxConcurrentRequests: 1,
      queueCapacity: 4,
    },
  ],
  ["Burst", burstExample],
  [
    "Server fails",
    {
      ...calm,
      failure: true,
      policy: "round-robin",
      replicas: 3,
      requestsPerSecond: 20,
      maxConcurrentRequests: 2,
      queueCapacity: 6,
      networkLatencyMs: 25,
      latencyJitterMs: 8,
    },
  ],
];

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
    burst: settings.burst ? { ...burst, multiplier: settings.burstMultiplier } : undefined,
    seed: settings.seed,
    latencyJitterMs: settings.latencyJitterMs,
    nodes,
  });
  return { nodes, result };
}

/** What happened, the reason, and the price. */
function summarize(settings: Settings, { nodes, result }: ReturnType<typeof run>) {
  const answered = result.requests.filter((request) => request.success);
  const slowest = answered.reduce<RequestResult | undefined>(
    (found, request) => ((request.latencyMs ?? 0) > (found?.latencyMs ?? -1) ? request : found),
    undefined,
  );
  const unreachable = result.failedRequests - result.overloadDroppedRequests;
  const lost = [
    result.overloadDroppedRequests > 0
      ? `${result.overloadDroppedRequests} of ${requestCount} requests were rejected.`
      : "",
    unreachable > 0 ? `${plural(unreachable, "request")} found no working server.` : "",
  ].filter(Boolean);
  const peak = settings.requestsPerSecond * (settings.burst ? settings.burstMultiplier : 1);
  const capacity = result.nominalServiceCapacityPerSecond;
  const waited = slowest?.queueDelayMs ?? 0;
  return (
    <>
      <strong className="font-medium">
        {lost.length > 0 ? lost.join(" ") : `All ${requestCount} requests were answered.`}
      </strong>{" "}
      {settings.burst ? "During the burst, " : ""}
      {peak} requests arrive per second, and the servers can finish {capacity.toFixed(0)}.{" "}
      {slowest
        ? `The slowest answer took ${ms(slowest.latencyMs, 0)}${waited >= 1 ? `, ${ms(waited, 0)} of it waiting in a queue` : ""}.`
        : null}
      {nodes.some((node) => node.failures) && nodes.length > 1
        ? " While server-1 was down, the others took its requests."
        : null}
    </>
  );
}

export function RoutingExperiment() {
  const [settings, update] = useSettings(initial);
  const outcome = useMemo(() => run(settings), [settings]);
  const { nodes, result } = outcome;
  const peakRouted = Math.max(1, ...result.nodeMetrics.map((metric) => metric.routedRequests));

  return (
    <Experiment
      path="/"
      note="The model replays the same requests for the same settings and seed. It is not a benchmark. A request ends when the reply arrives, so the network delay counts twice."
      result={summarize(settings, outcome)}
      presets={<Presets initial={initial} settings={settings} update={update} items={examples} />}
      controls={
        <>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                { key: "requestsPerSecond", label: "Requests", min: 2, max: 100, unit: "per s" },
              ]}
            />
            <SwitchControl
              label="Burst in the middle"
              checked={settings.burst}
              onChange={(next) => update({ burst: next })}
            />
            {settings.burst ? (
              <Numbers
                settings={settings}
                update={update}
                fields={[
                  {
                    key: "burstMultiplier",
                    label: "Burst rate",
                    hint: "36 requests arrive this much faster.",
                    min: 2,
                    max: 8,
                    unit: "×",
                  },
                ]}
              />
            ) : null}
          </SettingGroup>
          <SettingGroup title="Servers">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "replicas",
                  label: "Replicas",
                  hint: "Identical servers.",
                  min: 1,
                  max: 6,
                },
                {
                  key: "maxConcurrentRequests",
                  label: "Workers per replica",
                  hint: "Requests that one server handles at once.",
                  min: 1,
                  max: 8,
                },
                {
                  key: "serviceTimeMs",
                  label: "Service time",
                  hint: "Work for one request.",
                  min: 5,
                  max: 240,
                  step: 5,
                  unit: "ms",
                },
              ]}
            />
            <SelectControl
              label="Load balancer"
              value={settings.policy}
              options={policies}
              hints={policyHints}
              onChange={(policy) => update({ policy })}
            />
            <SelectControl
              label="When all workers are busy"
              value={settings.overloadPolicy}
              options={overloadPolicies}
              hints={overloadHints}
              onChange={(overloadPolicy) => update({ overloadPolicy })}
            />
            {settings.overloadPolicy === "reject" ? null : (
              <Numbers
                settings={settings}
                update={update}
                fields={[
                  {
                    key: "queueCapacity",
                    label: "Queue places",
                    hint: "Waiting requests per replica.",
                    min: 0,
                    max: 24,
                  },
                ]}
              />
            )}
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
          </SettingGroup>
          <SettingGroup title="Failures">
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
          </SettingGroup>
          <More title="Network, client limit and seed">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "networkLatencyMs",
                  label: "One-way delay",
                  hint: "From the client to a server.",
                  min: 0,
                  max: 160,
                  step: 5,
                  unit: "ms",
                },
                {
                  key: "latencyJitterMs",
                  label: "Jitter",
                  hint: "How much the delay varies from request to request.",
                  min: 0,
                  max: 60,
                  step: 2,
                  unit: "ms",
                },
              ]}
            />
            <SwitchControl
              label="Client limits open requests"
              hint="Also called backpressure: the client waits for answers before it sends more."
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
            <SeedControl value={settings.seed} onCommit={(seed) => update({ seed })} />
          </More>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Answered", `${result.successfulRequests} of ${result.attemptedRequests}`],
              ["Availability", percent(result.availability)],
              ["Dropped by overload", result.overloadDroppedRequests],
              ["Requests queued", result.queuedRequests],
              ["Half are faster than", ms(result.p50LatencyMs)],
              ["95 of 100 are faster than", ms(result.p95LatencyMs)],
              ["95 of 100 wait at most", ms(result.p95QueueDelayMs)],
              ["Held back by the client, mean", ms(result.meanBackpressureDelayMs)],
              ["Arriving, mean", `${result.measuredArrivalRatePerSecond.toFixed(1)} per s`],
              ["Finishing, mean", `${result.throughputPerSecond.toFixed(1)} per s`],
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
            value: `${settings.replicas} × ${settings.maxConcurrentRequests} ${settings.maxConcurrentRequests === 1 ? "worker" : "workers"}`,
            detail: `finish ${result.nominalServiceCapacityPerSecond.toFixed(0)} requests/s`,
          },
        ]}
      />
      <LatencyTimeline
        requests={result.requests}
        nodes={nodes}
        burst={settings.burst ? settings.burstMultiplier : undefined}
      />
      <section className="grid gap-2">
        <h2 className="text-sm font-medium">Requests per replica</h2>
        <BarList
          label="Requests per replica"
          max={peakRouted}
          items={result.nodeMetrics.map((metric, index) => {
            const notes = [
              nodes[index].failures ? "down for a while" : "",
              nodes[index].serviceTimeMs === settings.serviceTimeMs ? "" : "slow",
              metric.rejectedRequests > 0 ? `${metric.rejectedRequests} rejected` : "",
            ].filter(Boolean);
            return {
              name: metric.nodeId,
              value: metric.routedRequests,
              note: notes.join(", "),
              text: `${metric.successfulRequests} of ${metric.routedRequests} answered, up to ${metric.peakQueueDepth} waiting`,
            };
          })}
        />
      </section>
    </Experiment>
  );
}

/** Requests that were sent while the first server was down. */
function failureSpan(requests: readonly RequestResult[], nodes: readonly ServerNodeConfig[]) {
  const down = nodes[0]?.failures?.[0];
  if (!down) return [];
  const during = requests.filter(
    ({ arrivalMs }) => arrivalMs >= down.startMs && arrivalMs < down.endMs,
  );
  if (during.length === 0) return [];
  return [{ from: during[0].requestId, to: during.at(-1)!.requestId, label: "server-1 is down" }];
}

function LatencyTimeline(props: {
  requests: readonly RequestResult[];
  nodes: readonly ServerNodeConfig[];
  burst: number | undefined;
}) {
  const { requests } = props;
  const max = Math.max(1, ...requests.map((request) => request.latencyMs ?? 0));
  const share = (value: number) => `${(value / max) * 100}%`;
  const spans: Span[] = [
    ...(props.burst
      ? [
          {
            from: burst.startRequest,
            to: burst.startRequest + burst.requestCount - 1,
            label: `Burst, ${props.burst}× faster`,
          },
        ]
      : []),
    ...failureSpan(requests, props.nodes),
  ];
  const slowest = requests.reduce(
    (found, request, index) =>
      (request.latencyMs ?? 0) > (requests[found].latencyMs ?? 0) ? index : found,
    0,
  );
  return (
    <Timeline
      label={`Answer time of every request, up to ${max.toFixed(0)} ms`}
      noun="Request"
      count={requests.length}
      spans={spans}
      tick={(index) => `${(requests[index].arrivalMs / 1000).toFixed(1)} s`}
      height="h-44"
      start={slowest}
      mark={(index) => {
        const request = requests[index];
        const queued = request.queueDelayMs ?? 0;
        // Failed requests hang below the line, so they differ without their colour.
        return (
          <>
            <span className="absolute inset-x-0 top-0 bottom-4 flex flex-col justify-end border-b border-foreground/40">
              {request.success ? (
                <>
                  <span className="bg-warning" style={{ height: share(queued) }} />
                  <span
                    className="bg-primary"
                    style={{ height: share((request.latencyMs ?? 0) - queued) }}
                  />
                </>
              ) : null}
            </span>
            {request.success ? null : (
              <span className="absolute inset-x-0 bottom-0 h-3 bg-destructive" />
            )}
          </>
        );
      }}
      detail={(index) => {
        const request = requests[index];
        const sent = `Request ${index + 1}, sent at ${ms(request.arrivalMs, 0)}`;
        if (!request.success)
          return `${sent}${request.nodeId ? ` to ${request.nodeId}` : ""}, failed: ${failureTexts[request.failureReason ?? "no-healthy-node"]}.`;
        return `${sent} to ${request.nodeId}, answered after ${ms(request.latencyMs, 0)}.`;
      }}
      legend={
        <Legend
          items={[
            [
              <span key="mark" aria-hidden="true" className="h-3 w-2 bg-primary" />,
              "network and work",
            ],
            [
              <span key="mark" aria-hidden="true" className="h-3 w-2 bg-warning" />,
              "on top: waiting in the queue",
            ],
            [
              <span key="mark" aria-hidden="true" className="h-3 w-2 bg-destructive" />,
              "below the line: failed",
            ],
          ]}
        />
      }
    >
      {(index) => {
        const request = requests[index];
        const node = props.nodes.find(({ id }) => id === request.nodeId);
        if (!request.success || !node) return null;
        const queue = request.queueDelayMs ?? 0;
        const reached = (request.serviceStartMs ?? 0) - queue;
        const finished = (request.serviceStartMs ?? 0) + node.serviceTimeMs;
        return (
          <Phases
            label="Path of this request"
            items={[
              { label: "Network", ms: reached - request.arrivalMs, tone: "primary" },
              { label: "Queue", ms: queue, tone: "warning" },
              { label: "Work", ms: node.serviceTimeMs, tone: "primary" },
              {
                label: "Network back",
                ms: (request.completionMs ?? finished) - finished,
                tone: "primary",
              },
            ]}
          />
        );
      }}
    </Timeline>
  );
}
