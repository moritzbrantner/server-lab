"use client";

import { useMemo } from "react";

import { ms, percent, plural, words } from "@/lib/format";
import {
  type ReadConsistency,
  type ReplicationMode,
  type ReplicationOperationResult,
  simulateReplication,
} from "@/lib/replication";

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
import { BarList, EventStrip, type Tone } from "./pictures";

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
  replicationJitterMs: 0,
  operationIntervalMs: 90,
  writeEvery: 4,
  writeTimeoutMs: 450,
  readTimeoutMs: 300,
  partitioned: false,
  seed: 17,
};
const { seed: _seed, ...base } = initial;
const quorum: Partial<typeof initial> = {
  ...base,
  replicationMode: "quorum",
  readConsistency: "quorum",
  replicationDelayMs: 140,
};

const writeHints: Record<ReplicationMode, string> = {
  asynchronous:
    "The leader confirms at once, so followers can be behind a write that was already confirmed.",
  quorum: "A write waits for a majority. One slow or cut-off follower does not block it.",
  synchronous: "A write waits for every follower. One that cannot be reached uses up the timeout.",
};
const readHints: Record<ReadConsistency, string> = {
  eventual: "Fast, but a follower can be behind.",
  leader: "Always current, but the leader has to answer every read.",
  "read-your-writes":
    "A read waits until the follower has the client's own last write, or asks the leader.",
  quorum: "With majority writes, every read majority contains a node that has the last write.",
};

function outcome(operation: ReplicationOperationResult) {
  if (!operation.success) return words(operation.failureReason ?? "failed");
  if (operation.stale) return "stale";
  if (operation.fallbackToLeader) return "asked the leader";
  return operation.partitionedReplicaIds.length > 0 ? "current, link cut" : "current";
}

function describe(operation: ReplicationOperationResult) {
  const start = `Operation ${operation.operationId + 1}, a ${operation.kind} at ${ms(operation.startedAtMs, 0)}`;
  if (!operation.success)
    return `${start}: ${outcome(operation)} after ${ms(operation.waitMs, 0)}.`;
  if (operation.kind === "write")
    return `${start}: confirmed as version ${operation.version} after ${ms(operation.waitMs, 0)}.`;
  return `${start}: asked ${operation.targetNodeIds.join(" and ")} and got version ${operation.version}, ${operation.stale ? "which is out of date" : "the newest"}.`;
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

  const cut = result.operations
    .filter((operation) => operation.partitionedReplicaIds.length > 0)
    .map((operation) => operation.operationId);

  return (
    <Experiment
      path="/replication/"
      note="The model tracks one value and its version number. It is not a database or a consensus protocol, and the leader itself never fails here."
      presets={
        <Presets
          initial={initial}
          settings={settings}
          update={update}
          items={[
            ["Any follower", base],
            ["Own writes", { ...base, readConsistency: "read-your-writes" }],
            ["Majority", quorum],
            ["Link cut", { ...quorum, partitioned: true }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.staleReads === 0
              ? `None of ${result.successfulReads} reads returned an old value.`
              : `${result.staleReads} of ${result.successfulReads} reads returned an old value.`}
          </strong>{" "}
          {result.failedWrites > 0
            ? `${plural(result.failedWrites, "write")} failed because the confirmation took too long. `
            : ""}
          {result.successfulWrites > 0
            ? `A write is confirmed after ${ms(result.meanWriteAckLatencyMs, 0)} on average, and a read waits ${ms(result.meanReadWaitMs, 0)}.`
            : null}
        </>
      }
      controls={
        <>
          <SettingGroup title="Rules">
            <SelectControl
              label="A write is confirmed by"
              value={settings.replicationMode}
              options={writeModes}
              hints={writeHints}
              onChange={(replicationMode) => update({ replicationMode })}
            />
            <SelectControl
              label="A read asks"
              value={settings.readConsistency}
              options={readModes}
              hints={readHints}
              onChange={(readConsistency) => update({ readConsistency })}
            />
          </SettingGroup>
          <SettingGroup title="Servers and network">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "replicaCount",
                  label: "Nodes",
                  hint: "One leader, the others are followers.",
                  min: 2,
                  max: 5,
                },
                {
                  key: "replicationDelayMs",
                  label: "Replication delay",
                  hint: "Until a write reaches a follower.",
                  min: 0,
                  max: 600,
                  step: 10,
                  unit: "ms",
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Failure">
            <SwitchControl
              label="Cut the last follower's link"
              hint="It still answers clients, but no longer hears from the leader."
              checked={settings.partitioned}
              onChange={(partitioned) => update({ partitioned })}
            />
          </SettingGroup>
          <More title="Traffic, timeouts and seed">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "operationIntervalMs",
                  label: "Time between operations",
                  min: 30,
                  max: 300,
                  step: 10,
                  unit: "ms",
                },
                {
                  key: "writeEvery",
                  label: "One write in",
                  hint: "Operations are reads and writes.",
                  min: 2,
                  max: 8,
                  unit: "ops",
                },
                {
                  key: "replicationJitterMs",
                  label: "Jitter",
                  hint: "How much the delay varies.",
                  min: 0,
                  max: 180,
                  step: 10,
                  unit: "ms",
                },
                {
                  key: "writeTimeoutMs",
                  label: "Write timeout",
                  hint: "After this a write fails.",
                  min: 50,
                  max: 1200,
                  step: 50,
                  unit: "ms",
                },
                {
                  key: "readTimeoutMs",
                  label: "Read timeout",
                  hint: "After this a read asks the leader.",
                  min: 0,
                  max: 800,
                  step: 25,
                  unit: "ms",
                },
              ]}
            />
            <SeedControl value={settings.seed} onCommit={(seed) => update({ seed })} />
          </More>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Stale reads", `${result.staleReads} of ${result.successfulReads}`],
              ["Stale share", percent(result.staleReadRate)],
              ["Mean write time", ms(result.meanWriteAckLatencyMs)],
              ["Mean read wait", ms(result.meanReadWaitMs)],
              ["Writes confirmed", result.successfulWrites],
              ["Writes failed", result.failedWrites],
              ["Reads that asked the leader instead", result.leaderFallbackReads],
              ["Versions behind, at most", result.maxReplicaLagVersions],
              ["Majority", `${result.quorumSize} of ${settings.replicaCount}`],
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
        </>
      }
    >
      <EventStrip
        label={`${operationCount} operations of one client`}
        noun="Operation"
        startAt="warning"
        spans={
          cut.length > 0
            ? [
                {
                  from: cut[0],
                  to: cut.at(-1)!,
                  label: `replica-${settings.replicaCount - 1} is cut off`,
                },
              ]
            : []
        }
        tick={(index) => ms(result.operations[index].startedAtMs, 0)}
        items={result.operations.map((operation) => ({
          tone: tone(operation),
          title: describe(operation),
        }))}
        legend={[
          ["primary", "write"],
          ["muted", "current read"],
          ["warning", "stale read: an old value"],
          ["destructive", "failed"],
        ]}
      />
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">
          Version on each node at the end. Every write makes a new version.
        </h2>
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
                : `version ${node.appliedVersion}, at times ${node.maxLagVersions} behind`,
          }))}
        />
      </section>
    </Experiment>
  );
}
