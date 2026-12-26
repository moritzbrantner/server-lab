"use client";

import { useMemo } from "react";

import {
  type AdmissionPolicy,
  type AdmissionRequest,
  simulateAdmission,
} from "@/lib/admission-model";
import { type CacheInvalidationMode, type CacheOperation, simulateCache } from "@/lib/cache-model";
import { type CapOperation, type PartitionStrategy, simulateCap } from "@/lib/cap-model";
import { simulateFlow } from "@/lib/flow-model";
import { ms, percent, plural } from "@/lib/format";
import { type ShardingStrategy, simulateSharding } from "@/lib/sharding-model";

import {
  DataTable,
  Experiment,
  Numbers,
  Outcome,
  Presets,
  Readings,
  SelectControl,
  SettingGroup,
  SwitchControl,
  useSettings,
} from "./experiment";
import { BarList, EventStrip, Legend } from "./pictures";

const invalidationModes: Record<CacheInvalidationMode, string> = {
  "invalidate-on-write": "A write removes it",
  "ttl-only": "It expires",
};
const invalidationHints: Record<CacheInvalidationMode, string> = {
  "invalidate-on-write": "The next read then has to ask the database.",
  "ttl-only": "Until then, reads can return the old value.",
};
const cacheInitial = {
  invalidationMode: "invalidate-on-write" as CacheInvalidationMode,
  cacheCapacity: 3,
  ttlOperations: 12,
  writeEvery: 8,
};

function describeCache(operation: CacheOperation) {
  const start = `Operation ${operation.index + 1}`;
  if (operation.type === "write")
    return `${start} writes version ${operation.originVersion} of "${operation.key}" to the database.`;
  if (!operation.hit)
    return `${start} reads "${operation.key}" from the database in ${ms(operation.latencyMs, 0)}, because the cache does not have it.`;
  return `${start} reads "${operation.key}" from the cache in ${ms(operation.latencyMs, 0)}. ${
    operation.stale
      ? `It is version ${operation.cacheVersion}, but the database has version ${operation.originVersion}.`
      : "It is up to date."
  }`;
}

export function CacheExperiment() {
  const [settings, update] = useSettings(cacheInitial);
  const result = useMemo(
    () => simulateCache({ ...settings, requestCount: 40, cacheLatencyMs: 1, originLatencyMs: 20 }),
    [settings],
  );
  return (
    <Experiment
      path="/systems/"
      note="40 operations on keys of different popularity. The cache answers in 1 ms and the database in 20 ms. A full cache drops the value that was used least recently."
      presets={
        <Presets
          initial={cacheInitial}
          settings={settings}
          update={update}
          items={[
            ["Removed on write", { ...cacheInitial }],
            ["Only expires", { ...cacheInitial, invalidationMode: "ttl-only" }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.staleReads === 0
              ? "No read returned an old value."
              : `${result.staleReads} of ${result.reads} reads returned an old value.`}
          </strong>{" "}
          The cache answered {percent(result.hitRate, 0)} of the reads, so a read took{" "}
          {ms(result.meanReadLatencyMs)} on average instead of 20 ms.
        </>
      }
      controls={
        <>
          <SettingGroup title="Cache">
            <SelectControl
              label="An old value leaves the cache when"
              value={settings.invalidationMode}
              options={invalidationModes}
              hints={invalidationHints}
              onChange={(invalidationMode) => update({ invalidationMode })}
            />
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "ttlOperations",
                  label: "Expires after",
                  hint: "Operations since it was stored.",
                  min: 2,
                  max: 40,
                  unit: "ops",
                },
                {
                  key: "cacheCapacity",
                  label: "Cache places",
                  hint: "Values it can hold.",
                  min: 0,
                  max: 6,
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "writeEvery",
                  label: "One write in",
                  hint: "0 means no writes.",
                  min: 0,
                  max: 16,
                  unit: "ops",
                },
              ]}
            />
          </SettingGroup>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Hit rate", percent(result.hitRate)],
              ["Stale reads", result.staleReads],
              ["Mean read latency", ms(result.meanReadLatencyMs)],
              ["Database reads", result.originFetches],
              ["Removed by a write", result.invalidations],
              ["Dropped for space", result.evictions],
            ]}
          />
          <DataTable
            title="First 12 operations"
            columns={[
              "Operation",
              "Kind",
              "Key",
              "Cached version",
              "Current version",
              "Result",
              "Latency",
            ]}
            rows={result.operations.slice(0, 12).map((operation) => [
              operation.index + 1,
              operation.type,
              operation.key,
              operation.cacheVersion ?? "none",
              operation.originVersion,
              <Outcome key="result" good={!operation.stale}>
                {operation.type === "write"
                  ? "written"
                  : operation.hit
                    ? operation.stale
                      ? "stale hit"
                      : "hit"
                    : "miss"}
              </Outcome>,
              ms(operation.latencyMs, 0),
            ])}
          />
        </>
      }
    >
      <EventStrip
        label="40 operations in order"
        noun="Operation"
        items={result.operations.map((operation) => ({
          tone:
            operation.type === "write"
              ? "neutral"
              : !operation.hit
                ? "muted"
                : operation.stale
                  ? "warning"
                  : "primary",
          title: describeCache(operation),
        }))}
        legend={[
          ["primary", "from the cache"],
          ["warning", "from the cache, but old"],
          ["muted", "from the database"],
          ["neutral", "write"],
        ]}
      />
    </Experiment>
  );
}

const shardingStrategies: Record<ShardingStrategy, string> = {
  "consistent-hash": "Consistent hashing",
  modulo: "Hash modulo node count",
};
const shardingHints: Record<ShardingStrategy, string> = {
  "consistent-hash":
    "Nodes and keys lie on a ring, and a key belongs to the next node. A new node takes keys only from its neighbours.",
  modulo: "The remainder of a division picks the node. Another node count changes most remainders.",
};
const shardingInitial = {
  strategy: "consistent-hash" as ShardingStrategy,
  nodeCount: 3,
  virtualNodesPerNode: 64,
  hotKeyWeight: 1,
};

export function ShardingExperiment() {
  const [settings, update] = useSettings(shardingInitial);
  const result = useMemo(() => simulateSharding({ ...settings, keyCount: 1000 }), [settings]);
  const fairShare = Math.round(1000 / (settings.nodeCount + 1));
  const busiest = Math.max(
    ...[...result.before, ...result.after].map((node) => node.weightedRequests),
  );
  return (
    <Experiment
      path="/systems/sharding/"
      note="Every key gets one request, except the popular one. A popular key stays on one node, however evenly the keys are spread."
      presets={
        <Presets
          initial={shardingInitial}
          settings={settings}
          update={update}
          items={[
            ["Consistent hashing", { ...shardingInitial }],
            ["Hash modulo", { ...shardingInitial, strategy: "modulo" }],
            ["One popular key", { ...shardingInitial, hotKeyWeight: 300 }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.movedKeys} of 1,000 keys move when a node joins {settings.nodeCount} others.
          </strong>{" "}
          The new node&apos;s fair share would be {fairShare}. The busiest node then gets{" "}
          {result.imbalanceRatio.toFixed(1)} times the mean load.
        </>
      }
      controls={
        <>
          <SettingGroup title="Placement">
            <SelectControl
              label="Placement"
              value={settings.strategy}
              options={shardingStrategies}
              hints={shardingHints}
              onChange={(strategy) => update({ strategy })}
            />
            <Numbers
              settings={settings}
              update={update}
              fields={[{ key: "nodeCount", label: "Nodes before", min: 2, max: 8 }]}
            />
            {settings.strategy === "consistent-hash" ? (
              <Numbers
                settings={settings}
                update={update}
                fields={[
                  {
                    key: "virtualNodesPerNode",
                    label: "Ring points per node",
                    hint: "More points spread the keys more evenly.",
                    min: 8,
                    max: 128,
                    step: 8,
                  },
                ]}
              />
            ) : null}
          </SettingGroup>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "hotKeyWeight",
                  label: "Popular key",
                  hint: "One key gets this many times more requests.",
                  min: 1,
                  max: 500,
                  unit: "×",
                },
              ]}
            />
          </SettingGroup>
        </>
      }
      details={
        <Readings
          items={[
            ["Keys moved", `${result.movedKeys} of 1,000`],
            ["Share moved", percent(result.movedFraction)],
            ["Busiest node against the mean", `${result.imbalanceRatio.toFixed(2)}×`],
            ["Popular key on", result.hotKeyNode],
          ]}
        />
      }
    >
      <div className="grid gap-6 sm:grid-cols-2">
        {(
          [
            ["Before", result.before],
            ["After the new node joined", result.after],
          ] as const
        ).map(([title, nodes]) => (
          <section key={title} className="grid content-start gap-3">
            <h2 className="text-sm font-medium">{title}</h2>
            <BarList
              label={title}
              max={busiest}
              items={nodes.map((node) => ({
                name: node.nodeId,
                value: node.weightedRequests,
                text: `${node.keys} keys, ${node.weightedRequests.toFixed(0)} requests`,
              }))}
            />
          </section>
        ))}
      </div>
    </Experiment>
  );
}

const admissionPolicies: Record<AdmissionPolicy, string> = {
  "concurrency-limit": "Work in progress",
  "token-bucket": "Requests per second",
  none: "Nothing",
};
const admissionHints: Record<AdmissionPolicy, string> = {
  "concurrency-limit": "Rejects a request while the server is at its safe level.",
  "token-bucket":
    "Every request takes a token, and 20 new ones arrive per second. Saved tokens let a burst through.",
  none: "Every request gets in.",
};
const admissionInitial = {
  policy: "concurrency-limit" as AdmissionPolicy,
  burstMultiplier: 6,
  backendConcurrency: 2,
  tokenCapacity: 8,
};
const admissionBurst = { from: 42, to: 77 };

function describeAdmission(request: AdmissionRequest) {
  return `Request ${request.requestId + 1} at ${ms(request.arrivalMs, 0)}, with ${request.inFlightBefore} in progress: ${
    request.admitted
      ? "admitted"
      : request.reason === "rate-limited"
        ? "rejected, no token left"
        : "rejected, the safe level is reached"
  }.`;
}

export function AdmissionExperiment() {
  const [settings, update] = useSettings(admissionInitial);
  const result = useMemo(
    () =>
      simulateAdmission({
        ...settings,
        requestCount: 120,
        baseRequestsPerSecond: 20,
        serviceTimeMs: 80,
        tokenRefillPerSecond: 20,
      }),
    [settings],
  );
  return (
    <Experiment
      path="/systems/admission/"
      note="120 requests at 20 per second, each with 80 ms of work. The burst is in the middle. The token bucket refills with 20 tokens per second."
      presets={
        <Presets
          initial={admissionInitial}
          settings={settings}
          update={update}
          items={[
            ["Limit work", { ...admissionInitial }],
            ["Limit rate", { ...admissionInitial, policy: "token-bucket" }],
            ["No limit", { ...admissionInitial, policy: "none" }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.rejected === 0
              ? `All ${result.offered} requests got in.`
              : `${result.rejected} of ${result.offered} requests were rejected.`}
          </strong>{" "}
          At most {result.peakInFlight} were in progress at once, and {settings.backendConcurrency}{" "}
          {settings.backendConcurrency === 1 ? "is" : "are"} safe.{" "}
          {result.overCapacityAdmissions > 0
            ? `${plural(result.overCapacityAdmissions, "request")} got in above the safe level.`
            : "The server was never overloaded."}
        </>
      }
      controls={
        <>
          <SettingGroup title="Protection">
            <SelectControl
              label="Limit"
              value={settings.policy}
              options={admissionPolicies}
              hints={admissionHints}
              onChange={(policy) => update({ policy })}
            />
            {settings.policy === "token-bucket" ? (
              <Numbers
                settings={settings}
                update={update}
                fields={[
                  {
                    key: "tokenCapacity",
                    label: "Token bucket size",
                    hint: "Tokens that can be saved.",
                    min: 1,
                    max: 30,
                  },
                ]}
              />
            ) : null}
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "backendConcurrency",
                  label: "Safe parallel work",
                  hint: "Requests the server can work on at once.",
                  min: 1,
                  max: 8,
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "burstMultiplier",
                  label: "Burst rate",
                  hint: "Times the normal 20 per second.",
                  min: 1,
                  max: 10,
                  unit: "×",
                },
              ]}
            />
          </SettingGroup>
        </>
      }
      details={
        <Readings
          items={[
            ["Admitted", `${result.admitted} of ${result.offered}`],
            ["Rejected", result.rejected],
            ["Most work at once", result.peakInFlight],
            ["Admitted above the safe level", result.overCapacityAdmissions],
            ["Capacity", `${result.nominalCapacityPerSecond.toFixed(1)}/s`],
            ["Arriving", `${result.measuredOfferedRatePerSecond.toFixed(1)}/s`],
          ]}
        />
      }
    >
      <EventStrip
        label="All 120 requests in order of arrival"
        noun="Request"
        startAt="destructive"
        spans={
          settings.burstMultiplier > 1
            ? [{ ...admissionBurst, label: `Burst, ${settings.burstMultiplier}× faster` }]
            : []
        }
        tick={(index) => `${(result.requests[index].arrivalMs / 1000).toFixed(1)} s`}
        items={result.requests.map((request) => ({
          tone: !request.admitted
            ? "destructive"
            : request.inFlightBefore >= settings.backendConcurrency
              ? "warning"
              : "primary",
          title: describeAdmission(request),
        }))}
        legend={[
          ["primary", "admitted"],
          ["warning", "admitted above the safe level"],
          ["destructive", "rejected"],
        ]}
      />
    </Experiment>
  );
}

const poolInitial = { poolSize: 3, fanout: 3, slowEvery: 5, reuseConnections: true };

export function PoolExperiment() {
  const [settings, update] = useSettings(poolInitial);
  const result = useMemo(
    () =>
      simulateFlow({
        ...settings,
        parentRequests: 20,
        normalServiceMs: 10,
        slowServiceMs: 120,
        handshakeMs: 15,
        parentArrivalIntervalMs: 20,
      }),
    [settings],
  );
  const end = Math.max(1, ...result.children.map((child) => child.completionMs));
  const connections = Array.from({ length: settings.poolSize }, (_, index) =>
    result.children.filter((child) => child.connectionId === index),
  );
  return (
    <Experiment
      path="/systems/pools/"
      note="20 requests arrive 20 ms apart. A call takes 10 ms, a slow one 120 ms, and opening a connection 15 ms. Calls are served in order of arrival."
      presets={
        <Presets
          initial={poolInitial}
          settings={settings}
          update={update}
          items={[
            ["Some slow calls", { ...poolInitial }],
            ["No slow calls", { ...poolInitial, slowEvery: 0 }],
            ["Larger pool", { ...poolInitial, poolSize: 8 }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            A call waited {ms(result.meanQueueDelayMs, 0)} on average for a free connection, at most{" "}
            {ms(result.maxQueueDelayMs, 0)}.
          </strong>{" "}
          {result.slowChildren === 0
            ? "No call was slow."
            : `Only ${result.slowChildren} of ${result.totalChildren} calls were slow, but the others wait behind them.`}
        </>
      }
      controls={
        <>
          <SettingGroup title="Pool">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "poolSize",
                  label: "Connections",
                  hint: "Each carries one call at a time.",
                  min: 1,
                  max: 8,
                },
              ]}
            />
            <SwitchControl
              label="Keep connections open"
              hint="Otherwise every call opens a new one, which takes 15 ms."
              checked={settings.reuseConnections}
              onChange={(reuseConnections) => update({ reuseConnections })}
            />
          </SettingGroup>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                { key: "fanout", label: "Calls per request", min: 1, max: 6 },
                {
                  key: "slowEvery",
                  label: "One slow call in",
                  hint: "0 means no slow calls.",
                  min: 0,
                  max: 12,
                },
              ]}
            />
          </SettingGroup>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["95 of 100 requests are faster than", ms(result.p95ParentLatencyMs)],
              ["Mean wait for a connection", ms(result.meanQueueDelayMs)],
              ["95 of 100 calls wait at most", ms(result.p95QueueDelayMs)],
              ["Longest wait", ms(result.maxQueueDelayMs)],
              ["Connections opened", result.handshakes],
              ["Slow calls", `${result.slowChildren} of ${result.totalChildren}`],
            ]}
          />
          <DataTable
            title="First 12 calls"
            columns={["Request", "Call", "Connection", "Start", "Waited", "Work", "Done"]}
            rows={result.children.slice(0, 12).map((child) => [
              child.parentId + 1,
              child.childId + 1,
              child.connectionId + 1,
              ms(child.startMs, 0),
              ms(child.queueDelayMs, 0),
              <Outcome key="work" good={!child.slow}>
                {child.serviceMs} ms{child.slow ? ", slow" : ""}
              </Outcome>,
              ms(child.completionMs, 0),
            ])}
          />
        </>
      }
    >
      <figure className="grid gap-2">
        <figcaption className="text-sm font-medium">
          Calls on each connection, the long ones are slow
        </figcaption>
        <div role="img" aria-label="Calls on each connection" className="grid gap-1">
          {connections.map((children, index) => (
            <span key={index} className="grid grid-cols-[1rem_minmax(0,1fr)] items-center text-xs">
              <span className="text-muted-foreground tabular-nums">{index + 1}</span>
              <span className="relative h-7 rounded-xs bg-muted">
                {children.map((child) => (
                  <span
                    key={`${child.parentId}-${child.childId}`}
                    title={`Request ${child.parentId + 1}, call ${child.childId + 1}: waited ${ms(child.queueDelayMs, 0)}`}
                    className={`absolute border-r border-background ${child.slow ? "inset-y-0 bg-warning" : "inset-y-1 bg-primary"}`}
                    style={{
                      left: `${(child.startMs / end) * 100}%`,
                      width: `${((child.completionMs - child.startMs) / end) * 100}%`,
                    }}
                  />
                ))}
              </span>
            </span>
          ))}
        </div>
        <div
          aria-hidden="true"
          className="flex justify-between pl-4 text-xs text-muted-foreground tabular-nums"
        >
          {[0, 0.5, 1].map((share) => (
            <span key={share}>{ms(share * end, 0)}</span>
          ))}
        </div>
        <Legend
          items={[
            [
              <span key="mark" aria-hidden="true" className="h-2.5 w-2 bg-primary" />,
              "normal call",
            ],
            [<span key="mark" aria-hidden="true" className="h-4 w-5 bg-warning" />, "slow call"],
            [
              <span key="mark" aria-hidden="true" className="h-4 w-3 border bg-muted" />,
              "connection is free",
            ],
          ]}
        />
      </figure>
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">Time per call</h2>
        <BarList
          label="Time per call"
          max={Math.max(120, result.maxQueueDelayMs)}
          items={[
            { name: "Work of a normal call", value: 10, text: "10 ms" },
            {
              name: "Mean wait for a connection",
              value: result.meanQueueDelayMs ?? 0,
              text: ms(result.meanQueueDelayMs, 0),
              tone: "muted",
            },
            {
              name: "Longest wait for a connection",
              value: result.maxQueueDelayMs,
              text: ms(result.maxQueueDelayMs, 0),
              tone: "muted",
            },
          ]}
        />
      </section>
    </Experiment>
  );
}

const partitionStrategies: Record<PartitionStrategy, string> = {
  "quorum-consistency": "Ask a majority",
  "local-availability": "Answer locally",
};
const partitionHints: Record<PartitionStrategy, string> = {
  "quorum-consistency":
    "Always consistent, but region B cannot reach a majority during the cut and has to refuse.",
  "local-availability":
    "Always answers, but the regions can disagree and must be reconciled afterwards.",
};
const partitionInitial = {
  strategy: "quorum-consistency" as PartitionStrategy,
  asyncReplicationLagOperations: 3,
  quorumLatencyMs: 80,
};

function outcomeOf(operation: CapOperation) {
  if (!operation.success) return "rejected";
  if (operation.divergent) return "conflicting";
  return operation.stale ? "stale" : "consistent";
}

const partitionTexts: Record<ReturnType<typeof outcomeOf>, string> = {
  rejected: "rejected, because the majority is out of reach",
  conflicting: "accepted, but the other region does not know",
  stale: "answered with an old value",
  consistent: "consistent",
};

export function PartitionExperiment() {
  const [settings, update] = useSettings(partitionInitial);
  const result = useMemo(
    () =>
      simulateCap({
        ...settings,
        operationCount: 60,
        operationsPerSecond: 10,
        localLatencyMs: 12,
        partitionStartOperation: 20,
        partitionEndOperation: 40,
      }),
    [settings],
  );
  return (
    <Experiment
      path="/systems/partitions/"
      note="60 operations alternate between the regions, 10 per second. A local answer takes 12 ms. The price of consistency also shows without a cut: every operation waits for the majority."
      presets={
        <Presets
          initial={partitionInitial}
          settings={settings}
          update={update}
          items={[
            ["Consistent", { ...partitionInitial }],
            ["Available", { ...partitionInitial, strategy: "local-availability" }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.failedOperations > 0
              ? `${result.failedOperations} of 60 operations were refused, but every answer was right.`
              : `Every operation was answered, but ${plural(result.staleReads, "read")} returned an old value.`}
          </strong>{" "}
          {result.divergentWrites > 0
            ? `${plural(result.divergentWrites, "write")} during the cut had to be reconciled afterwards. `
            : ""}
          An answer took {ms(result.meanLatencyMs, 0)} on average.
        </>
      }
      controls={
        <>
          <SelectControl
            label="A region should"
            value={settings.strategy}
            options={partitionStrategies}
            hints={partitionHints}
            onChange={(strategy) => update({ strategy })}
          />
          {settings.strategy === "local-availability" ? (
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "asyncReplicationLagOperations",
                  label: "Copy arrives after",
                  hint: "Until the other region sees a write.",
                  min: 0,
                  max: 8,
                  unit: "ops",
                },
              ]}
            />
          ) : (
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "quorumLatencyMs",
                  label: "Majority takes",
                  hint: "Until enough copies have answered.",
                  min: 20,
                  max: 180,
                  step: 10,
                  unit: "ms",
                },
              ]}
            />
          )}
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Availability", percent(result.availability)],
              ["Rejected", result.failedOperations],
              ["Mean latency", ms(result.meanLatencyMs)],
              ["Stale reads", result.staleReads],
              ["Conflicting writes", result.divergentWrites],
              ["Writes to reconcile", result.reconciliationWrites],
            ]}
          />
          <DataTable
            title="Operations 17 to 44"
            columns={[
              "Operation",
              "Region",
              "Kind",
              "Link",
              "Result",
              "Seen version",
              "Newest version",
            ]}
            rows={result.operations.slice(16, 44).map((operation) => [
              operation.index + 1,
              operation.region,
              operation.type,
              operation.partitioned ? "cut" : "works",
              <Outcome
                key="result"
                good={operation.success && !operation.divergent && !operation.stale}
              >
                {outcomeOf(operation)}
              </Outcome>,
              operation.observedVersion ?? "none",
              operation.newestVersion,
            ])}
          />
        </>
      }
    >
      <EventStrip
        key={settings.strategy}
        label="60 operations in order, alternating between region A and B"
        noun="Operation"
        startAt={settings.strategy === "quorum-consistency" ? "destructive" : "warning"}
        spans={[{ from: 20, to: 39, label: "Link is cut" }]}
        items={result.operations.map((operation) => {
          const kind = outcomeOf(operation);
          return {
            tone:
              kind === "rejected" ? "destructive" : kind === "consistent" ? "primary" : "warning",
            title: `Operation ${operation.index + 1}, a ${operation.type} in region ${operation.region}: ${partitionTexts[kind]}.`,
          };
        })}
        legend={[
          ["primary", "consistent"],
          ["warning", "stale or conflicting"],
          ["destructive", "rejected"],
        ]}
      />
    </Experiment>
  );
}
