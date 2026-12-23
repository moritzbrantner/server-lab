"use client";

import { useMemo } from "react";

import { ms, percent, words } from "@/lib/format";
import {
  type HealthCheckMode,
  type RecoveryNodeConfig,
  failureDomainAvailability,
  simulateElection,
  simulateRecovery,
} from "@/lib/recovery";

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
  Route,
  SeedControl,
  SelectControl,
  SwitchControl,
  useSettings,
} from "./experiment";
import { NumericControl } from "./numeric-control";

const requestCount = 80;
const failure = { startMs: 900, endMs: 2700 };

const healthModes: Record<HealthCheckMode, string> = {
  active: "Regular health checks",
  passive: "Failed requests",
};

const initial = {
  healthCheckMode: "active" as HealthCheckMode,
  healthCheckIntervalMs: 150,
  healthFailureThreshold: 2,
  failoverDelayMs: 250,
  attemptTimeoutMs: 120,
  requestsPerSecond: 18,
  maxRetries: 2,
  baseBackoffMs: 80,
  retryJitterMs: 20,
  breaker: true,
  breakerThreshold: 3,
  breakerOpenMs: 500,
  zoneOutage: false,
  seed: 17,
};

function run(settings: typeof initial) {
  const node = (id: string, failureDomain: string, fails: boolean): RecoveryNodeConfig => ({
    id,
    failureDomain,
    serviceTimeMs: 35,
    networkLatencyMs: 20,
    failures: fails ? [failure] : undefined,
  });
  return simulateRecovery({
    requestCount,
    requestsPerSecond: settings.requestsPerSecond,
    seed: settings.seed,
    nodes: [
      node("server-1", "zone-a", true),
      node("server-2", "zone-a", settings.zoneOutage),
      node("server-3", "zone-b", false),
    ],
    healthCheckMode: settings.healthCheckMode,
    healthCheckIntervalMs: settings.healthCheckIntervalMs,
    healthFailureThreshold: settings.healthFailureThreshold,
    failoverDelayMs: settings.failoverDelayMs,
    attemptTimeoutMs: settings.attemptTimeoutMs,
    retry: {
      maxRetries: settings.maxRetries,
      baseBackoffMs: settings.baseBackoffMs,
      jitterMs: settings.retryJitterMs,
    },
    circuitBreaker: {
      enabled: settings.breaker,
      failureThreshold: settings.breakerThreshold,
      openMs: settings.breakerOpenMs,
    },
  });
}

export function RecoveryExperiment() {
  const [settings, update] = useSettings(initial);
  const result = useMemo(() => run(settings), [settings]);
  const { seed: _seed, ...base } = initial;
  const attempts = result.requests.flatMap((request) => request.attempts).slice(0, 16);

  return (
    <Experiment
      path="/recovery/"
      note="server-1 and server-2 are in zone A, server-3 is in zone B. One server is active at a time. The model replays the same run for the same settings and seed."
      controls={
        <>
          <Presets
            items={[
              [
                "Fast failover",
                () =>
                  update({
                    ...base,
                    healthCheckIntervalMs: 100,
                    healthFailureThreshold: 1,
                    failoverDelayMs: 100,
                    maxRetries: 1,
                  }),
              ],
              [
                "Retry storm",
                () =>
                  update({
                    ...base,
                    healthCheckMode: "passive",
                    healthFailureThreshold: 8,
                    maxRetries: 5,
                    baseBackoffMs: 20,
                    retryJitterMs: 0,
                    breaker: false,
                    requestsPerSecond: 28,
                  }),
              ],
              [
                "Circuit breaker",
                () =>
                  update({
                    ...base,
                    healthCheckMode: "passive",
                    healthFailureThreshold: 12,
                    maxRetries: 3,
                    breakerThreshold: 2,
                    breakerOpenMs: 700,
                    requestsPerSecond: 28,
                  }),
              ],
              [
                "Zone outage",
                () =>
                  update({
                    ...base,
                    zoneOutage: true,
                    healthCheckIntervalMs: 100,
                    healthFailureThreshold: 1,
                    failoverDelayMs: 150,
                  }),
              ],
            ]}
          />
          <SelectControl
            label="A failure is noticed by"
            value={settings.healthCheckMode}
            options={healthModes}
            onChange={(healthCheckMode) => update({ healthCheckMode })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "requestsPerSecond", label: "Requests", min: 4, max: 40, unit: "per s" },
              {
                key: "healthCheckIntervalMs",
                label: "Check interval",
                min: 50,
                max: 600,
                step: 50,
                unit: "ms",
              },
              { key: "healthFailureThreshold", label: "Failures until unhealthy", min: 1, max: 12 },
              {
                key: "failoverDelayMs",
                label: "Failover delay",
                min: 0,
                max: 1200,
                step: 50,
                unit: "ms",
              },
              {
                key: "attemptTimeoutMs",
                label: "Attempt timeout",
                min: 20,
                max: 500,
                step: 20,
                unit: "ms",
              },
              { key: "maxRetries", label: "Retries", min: 0, max: 6 },
              {
                key: "baseBackoffMs",
                label: "First retry delay",
                min: 0,
                max: 400,
                step: 20,
                unit: "ms",
              },
              {
                key: "retryJitterMs",
                label: "Retry jitter",
                min: 0,
                max: 150,
                step: 10,
                unit: "ms",
              },
            ]}
          />
          <SwitchControl
            label="Circuit breaker"
            checked={settings.breaker}
            onChange={(breaker) => update({ breaker })}
          />
          {settings.breaker ? (
            <Numbers
              settings={settings}
              update={update}
              fields={[
                { key: "breakerThreshold", label: "Failures until open", min: 1, max: 8 },
                {
                  key: "breakerOpenMs",
                  label: "Open for",
                  min: 100,
                  max: 1600,
                  step: 100,
                  unit: "ms",
                },
              ]}
            />
          ) : null}
          <SwitchControl
            label="All of zone A fails"
            checked={settings.zoneOutage}
            onChange={(zoneOutage) => update({ zoneOutage })}
          />
          <SeedControl value={settings.seed} onCommit={(seed) => update({ seed })} />
        </>
      }
    >
      <Route
        label="Recovery steps"
        items={[
          {
            title: "Failure",
            value: ms(failure.startMs, 0),
            detail: settings.zoneOutage ? "server-1 and server-2" : "server-1",
          },
          {
            title: "Noticed",
            value: ms(result.firstFailureDetectionMs, 0),
            detail: healthModes[settings.healthCheckMode].toLowerCase(),
          },
          { title: "New server active", value: ms(result.firstFailoverCompleteMs, 0) },
        ]}
      />
      <EventStrip
        label={`${requestCount} requests in order of arrival`}
        items={result.requests.map((request) => ({
          tone: !request.success
            ? "destructive"
            : request.attempts.length > 1
              ? "warning"
              : "primary",
          title: `Request ${request.requestId + 1}: ${request.success ? "completed" : "failed"} after ${request.attempts.length} ${request.attempts.length === 1 ? "attempt" : "attempts"}`,
        }))}
        legend={[
          ["primary", "completed at once"],
          ["warning", "completed after a retry"],
          ["destructive", "failed"],
        ]}
      />
      <Readings
        items={[
          ["Availability", percent(result.availability)],
          ["Recovery took", ms(result.recoveryWindowMs)],
          ["Attempts sent to servers", result.backendAttempts],
          ["Attempts per request", result.retryAmplification.toFixed(2)],
          ["Requests retried", result.retriedRequests],
          ["95th percentile latency", ms(result.p95LogicalLatencyMs)],
          ["Stopped by the breaker", result.shortCircuitedAttempts],
          ["Breaker opened", result.circuitTrips],
        ]}
      />
      <Findings
        items={[
          [
            "Failover takes time",
            `After the failure is noticed, the next server needs another ${settings.failoverDelayMs} ms. Retries cannot help before that.`,
          ],
          [
            "Retries add load",
            `${requestCount} requests caused ${result.backendAttempts} attempts on servers.`,
          ],
          [
            "Circuit breaker",
            settings.breaker
              ? `${result.shortCircuitedAttempts} attempts were stopped at the client, so they did not reach a failing server.`
              : "Without a breaker, every retry with an active server reaches it.",
          ],
        ]}
      />
      <DataTable
        title={`First ${attempts.length} attempts`}
        columns={[
          "Request",
          "Attempt",
          "Start",
          "Server",
          "Sent",
          "Result",
          "Breaker",
          "Next retry",
        ]}
        rows={attempts.map((attempt) => [
          attempt.requestId + 1,
          attempt.attemptIndex + 1,
          ms(attempt.startMs, 0),
          attempt.nodeId ?? "none",
          attempt.backendAttempt ? "yes" : "no",
          <Outcome key="result" good={attempt.success}>
            {attempt.success ? "completed" : words(attempt.failureReason ?? "failed")}
          </Outcome>,
          attempt.circuitStateBefore === attempt.circuitStateAfter
            ? words(attempt.circuitStateAfter ?? "none")
            : `${words(attempt.circuitStateBefore ?? "none")} → ${words(attempt.circuitStateAfter ?? "none")}`,
          ms(attempt.retryDelayMs),
        ])}
      />
    </Experiment>
  );
}

const minutesPerYear = 365.25 * 24 * 60;
const downtime = (availability: number) => {
  const minutes = (1 - availability) * minutesPerYear;
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)} hours` : `${minutes.toFixed(1)} minutes`;
};

export function FailureDomainExperiment() {
  const [settings, update] = useSettings({ node: 99.9, zone: 99 });
  const domain = (replicas: number) => ({
    domainAvailability: settings.zone / 100,
    nodeAvailability: settings.node / 100,
    replicas,
  });
  const shared = failureDomainAvailability([domain(3)]);
  const separate = failureDomainAvailability([domain(1), domain(1), domain(1)]);
  const item = (name: string, availability: number) => ({
    name,
    value: 1 - availability,
    text: `${percent(availability, 5)} available, down ${downtime(availability)} per year`,
    tone: "destructive" as const,
  });

  return (
    <Experiment
      path="/recovery/zones/"
      note="Servers and zones fail independently of each other here. The service counts as available while at least one replica runs in a working zone. A zone can stand for a rack, a power supply or a data center."
      controls={
        <>
          <NumericControl
            label="One server"
            value={settings.node}
            min={95}
            max={99.99}
            step={0.01}
            unit="%"
            slider
            onCommit={(node) => update({ node })}
          />
          <NumericControl
            label="One zone"
            value={settings.zone}
            min={90}
            max={99.99}
            step={0.01}
            unit="%"
            slider
            onCommit={(zone) => update({ zone })}
          />
        </>
      }
    >
      <BarList
        label="Downtime"
        max={1 - shared}
        items={[
          item("All three in one zone", shared),
          item("One in each of three zones", separate),
        ]}
      />
      <Readings
        items={[
          [
            "Gain from separate zones",
            `${((separate - shared) * 100).toFixed(5)} percentage points`,
          ],
        ]}
      />
    </Experiment>
  );
}

export function ElectionExperiment() {
  const [settings, update] = useSettings({
    electionTimeoutMs: 400,
    electionDurationMs: 250,
    majorityLost: false,
  });
  const election = useMemo(() => {
    const down = settings.majorityLost ? [{ startMs: 0, endMs: 4000 }] : undefined;
    return simulateElection({
      initialLeaderId: "node-1",
      initialTerm: 7,
      heartbeatIntervalMs: 100,
      electionTimeoutMs: settings.electionTimeoutMs,
      electionDurationMs: settings.electionDurationMs,
      nodes: [
        { id: "node-1", failures: [{ startMs: 1000, endMs: 3200 }] },
        { id: "node-2", failures: down },
        { id: "node-3", failures: down },
        { id: "node-4" },
        { id: "node-5" },
      ],
    });
  }, [settings]);

  return (
    <Experiment
      path="/recovery/election/"
      note="node-1 leads term 7, fails at 1000 ms and returns at 3200 ms. The model covers terms, majorities and fencing. It is not Raft or Paxos and has no replicated log."
      controls={
        <>
          <Numbers
            settings={settings}
            update={update}
            fields={[
              {
                key: "electionTimeoutMs",
                label: "Silence before an election",
                min: 200,
                max: 1200,
                step: 50,
                unit: "ms",
              },
              {
                key: "electionDurationMs",
                label: "Election takes",
                min: 50,
                max: 800,
                step: 50,
                unit: "ms",
              },
            ]}
          />
          <SwitchControl
            label="node-2 and node-3 are down too"
            checked={settings.majorityLost}
            onChange={(majorityLost) => update({ majorityLost })}
          />
        </>
      }
    >
      <p role="status" className="text-sm">
        <strong className="font-medium">
          {election.electionSucceeded
            ? `${election.finalLeaderId} wins term ${election.finalTerm}.`
            : "No majority, so no new leader."}
        </strong>{" "}
        {election.electionSucceeded
          ? "When node-1 returns with term 7, its write is rejected. Two leaders at once would corrupt the data."
          : "Two of five nodes cannot know whether the other three elected someone else."}
      </p>
      <DataTable
        title="What happened"
        columns={["Time", "Event", "Node", "Term", "Detail"]}
        rows={election.events.map((event) => [
          ms(event.atMs, 0),
          words(event.type),
          event.nodeId ?? "all",
          event.term,
          <span key="detail" className="whitespace-normal">
            {event.detail}
          </span>,
        ])}
      />
      <Readings
        items={[
          ["Majority", `${election.quorumSize} of 5`],
          ["Failure noticed", ms(election.detectionAtMs, 0)],
          ["Leader", election.finalLeaderId ?? "none"],
          ["Term", election.finalTerm],
          ["Without a leader", ms(election.leaderUnavailableMs, 0)],
          ["Old writes rejected", election.fencedStaleWrites],
        ]}
      />
    </Experiment>
  );
}
