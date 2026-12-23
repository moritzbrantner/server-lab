"use client";

import { useMemo } from "react";

import { ms, percent, words } from "@/lib/format";
import {
  type ReadConsistency,
  type ReplicationMode,
  type ReplicationOperationResult,
  simulateReplication,
} from "@/lib/replication";

import {
  BarList,
  DataTable,
  EventStrip,
  Experiment,
  Findings,
  Numbers,
  Outcome,
  Presets,
  Readings,
  SeedControl,
  SelectControl,
  SwitchControl,
  type Tone,
  useSettings,
} from "./experiment";

const writeModes: Record<ReplicationMode, string> = {
  asynchronous: "The leader alone",
  quorum: "A majority",
  synchronous: "All followers",
};
const readModes: Record<ReadConsistency, string> = {
  eventual: "Any follower",
  leader: "The leader",
  "read-your-writes": "A follower that has my writes",
  quorum: "The newest of a majority",
};
const operationCount = 24;

const initial = {
  replicaCount: 3,
  replicationMode: "asynchronous" as ReplicationMode,
  readConsistency: "eventual" as ReadConsistency,
  replicationDelayMs: 220,
  replicationJitterMs: 20,
  operationIntervalMs: 90,
  writeEvery: 4,
  writeTimeoutMs: 450,
  readTimeoutMs: 300,
  partitioned: false,
  seed: 17,
};
const base: Partial<typeof initial> = { ...initial, replicationJitterMs: 0, seed: undefined };
delete base.seed;
const quorum: Partial<typeof initial> = {
  ...base,
  replicationMode: "quorum",
  readConsistency: "quorum",
  replicationDelayMs: 140,
};

const writeFindings: Record<ReplicationMode, string> = {
  asynchronous:
    "The leader confirms at once, so followers can be behind a write that was already confirmed.",
  quorum: "A write waits for a majority. One slow or cut-off follower does not block it.",
  synchronous: "A write waits for every follower. One that cannot be reached uses up the timeout.",
};

function outcome(operation: ReplicationOperationResult) {
  if (!operation.success) return words(operation.failureReason ?? "failed");
  if (operation.stale) return "stale";
  if (operation.fallbackToLeader) return "asked the leader";
  return operation.partitionedReplicaIds.length > 0 ? "current, link cut" : "current";
}

function tone(operation: ReplicationOperationResult): Tone {
  if (!operation.success) return "destructive";
  if (operation.stale) return "warning";
  return operation.kind === "write" ? "primary" : "muted";
}

export function ReplicationExperiment() {
  const [settings, update] = useSettings(initial);
  const result = useMemo(() => {
    const { partitioned, ...config } = settings;
    const durationMs = Math.max(1, (operationCount - 1) * config.operationIntervalMs);
    return simulateReplication({
      ...config,
      operationCount,
      partition: partitioned
        ? {
            replicaId: `replica-${config.replicaCount - 1}`,
            startMs: durationMs * 0.28,
            endMs: durationMs * 0.72,
          }
        : undefined,
    });
  }, [settings]);

  const readFindings: Record<ReadConsistency, string> = {
    eventual: `Followers returned an old value ${result.staleReads} times.`,
    leader: "Reads are always current, but the leader has to answer all of them.",
    "read-your-writes": `A read waits until the follower has the client's own last write. The leader had to answer ${result.leaderFallbackReads} times.`,
    quorum: "With majority writes, every read majority contains a node that has the last write.",
  };

  return (
    <Experiment
      path="/replication/"
      note="The model tracks one value and its version number. It is not a database or a consensus protocol, and the leader itself never fails here."
      controls={
        <>
          <Presets
            items={[
              ["Any follower", () => update(base)],
              ["Own writes", () => update({ ...base, readConsistency: "read-your-writes" })],
              ["Majority", () => update(quorum)],
              ["Link cut", () => update({ ...quorum, partitioned: true })],
            ]}
          />
          <SelectControl
            label="A write is confirmed by"
            value={settings.replicationMode}
            options={writeModes}
            onChange={(replicationMode) => update({ replicationMode })}
          />
          <SelectControl
            label="A read asks"
            value={settings.readConsistency}
            options={readModes}
            onChange={(readConsistency) => update({ readConsistency })}
          />
          <SwitchControl
            label="Cut the last follower's link"
            checked={settings.partitioned}
            onChange={(partitioned) => update({ partitioned })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "replicaCount", label: "Nodes", min: 2, max: 5 },
              {
                key: "replicationDelayMs",
                label: "Replication delay",
                min: 0,
                max: 600,
                step: 10,
                unit: "ms",
              },
              {
                key: "replicationJitterMs",
                label: "Jitter",
                min: 0,
                max: 180,
                step: 10,
                unit: "ms",
              },
              {
                key: "operationIntervalMs",
                label: "Time between operations",
                min: 30,
                max: 300,
                step: 10,
                unit: "ms",
              },
              { key: "writeEvery", label: "One write in", min: 2, max: 8, unit: "ops" },
              {
                key: "writeTimeoutMs",
                label: "Write timeout",
                min: 50,
                max: 1200,
                step: 50,
                unit: "ms",
              },
              {
                key: "readTimeoutMs",
                label: "Read timeout",
                min: 0,
                max: 800,
                step: 25,
                unit: "ms",
              },
            ]}
          />
          <SeedControl value={settings.seed} onCommit={(seed) => update({ seed })} />
        </>
      }
    >
      <EventStrip
        label={`${operationCount} operations of one client`}
        items={result.operations.map((operation) => ({
          tone: tone(operation),
          title: `Operation ${operation.operationId + 1}: ${operation.kind}, ${outcome(operation)}`,
        }))}
        legend={[
          ["primary", "write"],
          ["muted", "current read"],
          ["warning", "stale read"],
          ["destructive", "failed"],
        ]}
      />
      <BarList
        label="Version on each node at the end"
        max={Math.max(1, result.finalCommittedVersion)}
        items={result.replicaMetrics.map((node) => ({
          name: node.nodeId,
          value: node.appliedVersion,
          tone: node.lagVersions > 0 ? "warning" : "primary",
          text:
            node.role === "leader"
              ? `version ${node.appliedVersion}`
              : `version ${node.appliedVersion}, up to ${node.maxLagVersions} behind, ${node.pendingUpdates} on the way`,
        }))}
      />
      <Readings
        items={[
          ["Stale reads", `${result.staleReads} of ${result.successfulReads}`],
          ["Stale share", percent(result.staleReadRate)],
          ["Mean write time", ms(result.meanWriteAckLatencyMs)],
          ["Mean read wait", ms(result.meanReadWaitMs)],
          ["Writes confirmed", result.successfulWrites],
          ["Writes failed", result.failedWrites],
          ["Versions behind, at most", result.maxReplicaLagVersions],
          ["Majority", `${result.quorumSize} of ${settings.replicaCount}`],
        ]}
      />
      <Findings
        items={[
          ["Writes", writeFindings[settings.replicationMode]],
          ["Reads", readFindings[settings.readConsistency]],
          ...(settings.partitioned
            ? ([
                [
                  "Cut link",
                  "The cut-off follower still answers clients. It just no longer hears from the leader.",
                ],
              ] as const)
            : []),
        ]}
      />
      <DataTable
        title="First 16 operations"
        columns={["Operation", "Start", "Kind", "Nodes", "Version", "Wait", "Result"]}
        rows={result.operations.slice(0, 16).map((operation) => [
          operation.operationId + 1,
          ms(operation.startedAtMs, 0),
          operation.kind,
          operation.targetNodeIds.join(", "),
          operation.version ?? "none",
          ms(operation.waitMs, 0),
          <Outcome key="result" good={operation.success && !operation.stale}>
            {outcome(operation)}
          </Outcome>,
        ])}
      />
    </Experiment>
  );
}
