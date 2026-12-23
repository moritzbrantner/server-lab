"use client";

import { useMemo } from "react";

import { type AdmissionPolicy, simulateAdmission } from "@/lib/admission-model";
import { type CacheInvalidationMode, simulateCache } from "@/lib/cache-model";
import { type PartitionStrategy, simulateCap } from "@/lib/cap-model";
import { simulateFlow } from "@/lib/flow-model";
import { ms, percent } from "@/lib/format";
import { type ShardingStrategy, simulateSharding } from "@/lib/sharding-model";

import {
  BarList,
  DataTable,
  EventStrip,
  Experiment,
  Numbers,
  Outcome,
  Readings,
  SelectControl,
  SwitchControl,
  useSettings,
} from "./experiment";

const invalidationModes: Record<CacheInvalidationMode, string> = {
  "invalidate-on-write": "A write removes it",
  "ttl-only": "It expires",
};

export function CacheExperiment() {
  const [settings, update] = useSettings({
    invalidationMode: "invalidate-on-write" as CacheInvalidationMode,
    cacheCapacity: 3,
    ttlOperations: 12,
    writeEvery: 8,
  });
  const result = useMemo(
    () => simulateCache({ ...settings, requestCount: 40, cacheLatencyMs: 1, originLatencyMs: 20 }),
    [settings],
  );
  return (
    <Experiment
      path="/systems/"
      note="40 operations on keys of different popularity. The cache answers in 1 ms and the database in 20 ms. A full cache drops the value that was used least recently."
      controls={
        <>
          <SelectControl
            label="An old value leaves the cache when"
            value={settings.invalidationMode}
            options={invalidationModes}
            onChange={(invalidationMode) => update({ invalidationMode })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "cacheCapacity", label: "Cache places", min: 0, max: 6 },
              { key: "ttlOperations", label: "Expires after", min: 2, max: 40, unit: "ops" },
              { key: "writeEvery", label: "One write in", min: 0, max: 16, unit: "ops" },
            ]}
          />
        </>
      }
    >
      <EventStrip
        label="Operations"
        items={result.operations.map((operation) => ({
          tone:
            operation.type === "write"
              ? "destructive"
              : !operation.hit
                ? "muted"
                : operation.stale
                  ? "warning"
                  : "primary",
          title: `Operation ${operation.index + 1}: ${operation.type} ${operation.key}`,
        }))}
        legend={[
          ["primary", "from the cache"],
          ["warning", "from the cache, but old"],
          ["muted", "from the database"],
          ["destructive", "write"],
        ]}
      />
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
    </Experiment>
  );
}

const shardingStrategies: Record<ShardingStrategy, string> = {
  "consistent-hash": "Consistent hashing",
  modulo: "Hash modulo node count",
};

export function ShardingExperiment() {
  const [settings, update] = useSettings({
    strategy: "consistent-hash" as ShardingStrategy,
    nodeCount: 3,
    virtualNodesPerNode: 64,
    hotKeyWeight: 1,
  });
  const result = useMemo(() => simulateSharding({ ...settings, keyCount: 1000 }), [settings]);
  return (
    <Experiment
      path="/systems/sharding/"
      note="The bars show the load after the new node joined. A popular key stays on one node, however evenly the keys are spread."
      controls={
        <>
          <SelectControl
            label="Placement"
            value={settings.strategy}
            options={shardingStrategies}
            onChange={(strategy) => update({ strategy })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "nodeCount", label: "Nodes before", min: 2, max: 8 },
              {
                key: "virtualNodesPerNode",
                label: "Ring points per node",
                min: 8,
                max: 128,
                step: 8,
              },
              { key: "hotKeyWeight", label: "Popular key", min: 1, max: 500, unit: "×" },
            ]}
          />
        </>
      }
    >
      <BarList
        label="Load per node"
        max={result.maxWeightedLoad}
        items={result.after.map((node) => ({
          name: node.nodeId,
          value: node.weightedRequests,
          text: `${node.keys} keys, ${node.weightedRequests.toFixed(0)} requests`,
        }))}
      />
      <Readings
        items={[
          ["Keys moved", `${result.movedKeys} of 1,000`],
          ["Share moved", percent(result.movedFraction)],
          ["Busiest node against the mean", `${result.imbalanceRatio.toFixed(2)}×`],
          ["Popular key on", result.hotKeyNode],
        ]}
      />
    </Experiment>
  );
}

const admissionPolicies: Record<AdmissionPolicy, string> = {
  "concurrency-limit": "Work in progress",
  "token-bucket": "Requests per second",
  none: "Nothing",
};

export function AdmissionExperiment() {
  const [settings, update] = useSettings({
    policy: "concurrency-limit" as AdmissionPolicy,
    burstMultiplier: 6,
    backendConcurrency: 2,
    tokenCapacity: 8,
  });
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
      controls={
        <>
          <SelectControl
            label="Limit"
            value={settings.policy}
            options={admissionPolicies}
            onChange={(policy) => update({ policy })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "burstMultiplier", label: "Burst rate", min: 1, max: 10, unit: "×" },
              { key: "backendConcurrency", label: "Safe parallel work", min: 1, max: 8 },
              { key: "tokenCapacity", label: "Token bucket size", min: 1, max: 30 },
            ]}
          />
        </>
      }
    >
      <EventStrip
        label="All 120 requests in order of arrival"
        items={result.requests.map((request) => ({
          tone: request.admitted ? "primary" : "destructive",
          title: `Request ${request.requestId + 1}: ${request.admitted ? "admitted" : "rejected"}`,
        }))}
        legend={[
          ["primary", "admitted"],
          ["destructive", "rejected"],
        ]}
      />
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
    </Experiment>
  );
}

export function PoolExperiment() {
  const [settings, update] = useSettings({
    poolSize: 3,
    fanout: 3,
    slowEvery: 5,
    reuseConnections: true,
  });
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
  const slowest = Math.max(1, ...result.children.map((child) => child.completionMs));
  const connections = Array.from({ length: settings.poolSize }, (_, index) =>
    result.children.filter((child) => child.connectionId === index),
  );
  return (
    <Experiment
      path="/systems/pools/"
      note="20 requests arrive 20 ms apart. A call takes 10 ms, a slow one 120 ms, and opening a connection 15 ms. Calls are served in order of arrival."
      controls={
        <>
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "poolSize", label: "Connections", min: 1, max: 8 },
              { key: "fanout", label: "Calls per request", min: 1, max: 6 },
              { key: "slowEvery", label: "One slow call in", min: 0, max: 12 },
            ]}
          />
          <SwitchControl
            label="Keep connections open"
            checked={settings.reuseConnections}
            onChange={(reuseConnections) => update({ reuseConnections })}
          />
        </>
      }
    >
      <figure className="grid gap-2">
        <figcaption className="flex justify-between text-sm">
          <span className="font-medium">Calls on each connection</span>
          <span className="text-muted-foreground tabular-nums">0 to {slowest.toFixed(0)} ms</span>
        </figcaption>
        <div role="img" aria-label="Calls on each connection" className="grid gap-1">
          {connections.map((children, index) => (
            <span key={index} className="relative h-5 rounded-xs bg-muted">
              {children.map((child) => (
                <span
                  key={`${child.parentId}-${child.childId}`}
                  title={`Request ${child.parentId + 1}, call ${child.childId + 1}`}
                  className={`absolute inset-y-0 border-r border-background ${child.slow ? "bg-warning" : "bg-primary"}`}
                  style={{
                    left: `${(child.startMs / slowest) * 100}%`,
                    width: `${((child.completionMs - child.startMs) / slowest) * 100}%`,
                  }}
                />
              ))}
            </span>
          ))}
        </div>
        <p className="flex gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-sm bg-primary" /> normal call
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-sm bg-warning" /> slow call
          </span>
        </p>
      </figure>
      <Readings
        items={[
          ["95th percentile request time", ms(result.p95ParentLatencyMs)],
          ["Mean wait for a connection", ms(result.meanQueueDelayMs)],
          ["95th percentile wait", ms(result.p95QueueDelayMs)],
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
    </Experiment>
  );
}

const partitionStrategies: Record<PartitionStrategy, string> = {
  "quorum-consistency": "Ask a majority",
  "local-availability": "Answer locally",
};

export function PartitionExperiment() {
  const [settings, update] = useSettings({
    strategy: "quorum-consistency" as PartitionStrategy,
    asyncReplicationLagOperations: 3,
    quorumLatencyMs: 80,
  });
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
      controls={
        <>
          <SelectControl
            label="A region should"
            value={settings.strategy}
            options={partitionStrategies}
            onChange={(strategy) => update({ strategy })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              {
                key: "asyncReplicationLagOperations",
                label: "Copy arrives after",
                min: 0,
                max: 8,
                unit: "ops",
              },
              {
                key: "quorumLatencyMs",
                label: "Majority takes",
                min: 20,
                max: 180,
                step: 10,
                unit: "ms",
              },
            ]}
          />
        </>
      }
    >
      <EventStrip
        label="Operations"
        items={result.operations.map((operation) => ({
          tone: !operation.success
            ? "destructive"
            : operation.stale || operation.divergent
              ? "warning"
              : "primary",
          title: `Operation ${operation.index + 1}, ${operation.region}${operation.partitioned ? ", link cut" : ""}`,
        }))}
        legend={[
          ["primary", "consistent"],
          ["warning", "stale or conflicting"],
          ["destructive", "rejected"],
        ]}
      />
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
            {!operation.success
              ? "rejected"
              : operation.divergent
                ? "conflicting"
                : operation.stale
                  ? "stale"
                  : "consistent"}
          </Outcome>,
          operation.observedVersion ?? "none",
          operation.newestVersion,
        ])}
      />
    </Experiment>
  );
}
