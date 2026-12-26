"use client";

import { useMemo } from "react";

import { ms, percent, plural, words } from "@/lib/format";
import {
  type HealthCheckMode,
  type RecoveryFailureReason,
  type RecoveryNodeConfig,
  type RecoveryRequestResult,
  failureDomainAvailability,
  simulateElection,
  simulateRecovery,
} from "@/lib/recovery";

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
import { NumericControl } from "./numeric-control";
import { BarList, EventStrip, Phases, Route } from "./pictures";

const failureTexts: Record<RecoveryFailureReason, string> = {
  "backend-failed": "the failed server",
  "circuit-open": "the open circuit breaker",
  "failover-in-progress": "the unfinished failover",
  "no-active-node": "no active server",
};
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

const { seed: _seed, ...base } = initial;
const examples: readonly (readonly [string, Partial<typeof initial>])[] = [
  ["One server fails", base],
  [
    "Fast failover",
    {
      ...base,
      healthCheckIntervalMs: 100,
      healthFailureThreshold: 1,
      failoverDelayMs: 100,
      maxRetries: 1,
    },
  ],
  [
    "Retry storm",
    {
      ...base,
      healthCheckMode: "passive",
      healthFailureThreshold: 8,
      maxRetries: 5,
      baseBackoffMs: 20,
      retryJitterMs: 0,
      breaker: false,
      requestsPerSecond: 28,
    },
  ],
  [
    "Circuit breaker",
    {
      ...base,
      healthCheckMode: "passive",
      healthFailureThreshold: 12,
      maxRetries: 3,
      breakerThreshold: 2,
      breakerOpenMs: 700,
      requestsPerSecond: 28,
    },
  ],
  [
    "Zone outage",
    {
      ...base,
      zoneOutage: true,
      healthCheckIntervalMs: 100,
      healthFailureThreshold: 1,
      failoverDelayMs: 150,
    },
  ],
];

const healthHints: Record<HealthCheckMode, string> = {
  active: "A monitor asks every server at a fixed interval.",
  passive: "Nobody asks. Only requests that fail count.",
};

function describe(request: RecoveryRequestResult) {
  const tries = plural(request.attempts.length, "attempt");
  const last = request.attempts.at(-1);
  return `Request ${request.requestId + 1}, sent at ${ms(request.scheduledArrivalMs, 0)}: ${
    request.success
      ? `answered by ${last?.nodeId} after ${tries} and ${ms(request.latencyMs, 0)}`
      : `failed after ${tries}, the last because of ${failureTexts[last?.failureReason ?? "backend-failed"]}`
  }.`;
}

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
  const attempts = result.requests.flatMap((request) => request.attempts).slice(0, 16);
  const failed = result.requests.length - result.successfulRequests;
  const during = result.requests.filter(
    ({ scheduledArrivalMs }) =>
      scheduledArrivalMs >= failure.startMs && scheduledArrivalMs < failure.endMs,
  );
  const downName = settings.zoneOutage ? "server-1 and server-2" : "server-1";

  return (
    <Experiment
      path="/recovery/"
      note="server-1 and server-2 are in zone A, server-3 is in zone B. One server is active at a time. The model replays the same run for the same settings and seed."
      presets={<Presets initial={initial} settings={settings} update={update} items={examples} />}
      result={
        <>
          <strong className="font-medium">
            {failed === 0
              ? `All ${requestCount} requests were answered in the end.`
              : `${failed} of ${requestCount} requests failed.`}
          </strong>{" "}
          {result.recoveryWindowMs === null
            ? "No other server took over in this run."
            : `Another server took over ${ms(result.recoveryWindowMs, 0)} after the failure.`}{" "}
          With retries, the servers received {result.backendAttempts} attempts.
        </>
      }
      controls={
        <>
          <SettingGroup title="Failure and failover">
            <SwitchControl
              label="All of zone A fails"
              hint="server-1 and server-2 are both in zone A."
              checked={settings.zoneOutage}
              onChange={(zoneOutage) => update({ zoneOutage })}
            />
            <SelectControl
              label="A failure is noticed by"
              value={settings.healthCheckMode}
              options={healthModes}
              hints={healthHints}
              onChange={(healthCheckMode) => update({ healthCheckMode })}
            />
            {settings.healthCheckMode === "active" ? (
              <Numbers
                settings={settings}
                update={update}
                fields={[
                  {
                    key: "healthCheckIntervalMs",
                    label: "Check interval",
                    min: 50,
                    max: 600,
                    step: 50,
                    unit: "ms",
                  },
                ]}
              />
            ) : null}
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "healthFailureThreshold",
                  label: "Failures until unhealthy",
                  hint: "This many start the failover.",
                  min: 1,
                  max: 12,
                },
                {
                  key: "failoverDelayMs",
                  label: "Failover delay",
                  hint: "Until the next server is active. Retries cannot help before that.",
                  min: 0,
                  max: 1200,
                  step: 50,
                  unit: "ms",
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Retries">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "maxRetries",
                  label: "Retries",
                  hint: "New attempts of one request.",
                  min: 0,
                  max: 6,
                },
                {
                  key: "baseBackoffMs",
                  label: "First retry delay",
                  hint: "Doubles with every retry.",
                  min: 0,
                  max: 400,
                  step: 20,
                  unit: "ms",
                },
              ]}
            />
            <SwitchControl
              label="Circuit breaker"
              hint="After several failures the client stops sending for a while."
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
          </SettingGroup>
          <More title="Traffic, timeout and seed">
            <Numbers
              settings={settings}
              update={update}
              fields={[
                { key: "requestsPerSecond", label: "Requests", min: 4, max: 40, unit: "per s" },
                {
                  key: "attemptTimeoutMs",
                  label: "Attempt timeout",
                  hint: "Then the client gives up on this attempt.",
                  min: 20,
                  max: 500,
                  step: 20,
                  unit: "ms",
                },
                {
                  key: "retryJitterMs",
                  label: "Retry jitter",
                  hint: "Random part of the retry delay, so clients do not all return at once.",
                  min: 0,
                  max: 150,
                  step: 10,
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
              ["Availability", percent(result.availability)],
              ["Recovery took", ms(result.recoveryWindowMs)],
              ["Attempts sent to servers", result.backendAttempts],
              ["Attempts per request", result.retryAmplification.toFixed(2)],
              ["Requests retried", result.retriedRequests],
              ["95 of 100 are faster than", ms(result.p95LogicalLatencyMs)],
              ["Stopped by the breaker", result.shortCircuitedAttempts],
              ["Breaker opened", result.circuitTrips],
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
        </>
      }
    >
      <Route
        label="Recovery steps"
        items={[
          {
            title: "Failure",
            value: ms(failure.startMs, 0),
            detail: downName,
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
        noun="Request"
        startAt="warning"
        spans={
          during.length > 0
            ? [
                {
                  from: during[0].requestId,
                  to: during.at(-1)!.requestId,
                  label: `${downName} down`,
                },
              ]
            : []
        }
        tick={(index) => `${(result.requests[index].scheduledArrivalMs / 1000).toFixed(1)} s`}
        items={result.requests.map((request) => ({
          tone: !request.success
            ? "destructive"
            : request.attempts.length > 1
              ? "warning"
              : "primary",
          title: describe(request),
        }))}
        legend={[
          ["primary", "answered at once"],
          ["warning", "answered after a retry"],
          ["destructive", "failed"],
        ]}
      />
    </Experiment>
  );
}

const minutesPerYear = 365.25 * 24 * 60;
const downtime = (availability: number) => {
  const minutes = (1 - availability) * minutesPerYear;
  return minutes >= 60 ? `${(minutes / 60).toFixed(1)} hours` : `${minutes.toFixed(1)} minutes`;
};

const domainInitial = { node: 99.9, zone: 99 };

export function FailureDomainExperiment() {
  const [settings, update] = useSettings(domainInitial);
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
    text: `${downtime(availability)}, works ${percent(availability, 5)} of the time`,
    tone: "destructive" as const,
  });

  return (
    <Experiment
      path="/recovery/zones/"
      note="Servers and zones fail independently of each other here. The service counts as available while at least one replica runs in a working zone. A zone can stand for a rack, a power supply or a data center."
      presets={<Presets initial={domainInitial} settings={settings} update={update} />}
      result={
        <>
          <strong className="font-medium">
            Three replicas in one zone are down for {downtime(shared)} per year.
          </strong>{" "}
          In three separate zones it is {downtime(separate)}, with the same three servers.
        </>
      }
      controls={
        <>
          <p className="text-sm text-muted-foreground">
            The share of time in which it works. A year has 8,766 hours, so 99% means about 88 hours
            of downtime.
          </p>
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
      <ZonePicture />
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">Downtime per year</h2>
        <BarList
          label="Downtime per year"
          max={1 - shared}
          items={[
            item("All three in one zone", shared),
            item("One in each of three zones", separate),
          ]}
        />
      </section>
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

/** The same outage of zone A in both layouts. */
function ZonePicture() {
  const layouts = [
    { name: "All three in one zone", zones: [3, 0, 0], left: 0 },
    { name: "One in each of three zones", zones: [1, 1, 1], left: 2 },
  ];
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {layouts.map(({ name, zones, left }) => (
        <figure key={name} className="grid content-start gap-2 text-sm">
          <figcaption className="font-medium">{name}</figcaption>
          <div aria-hidden="true" className="grid grid-cols-3 gap-2">
            {zones.map((replicas, zone) => (
              <div
                key={zone}
                className={`grid min-h-28 content-start gap-1 rounded-md border bg-background p-2 text-xs ${zone === 0 ? "border-dashed border-destructive" : ""}`}
              >
                <span className={zone === 0 ? "text-destructive" : "text-muted-foreground"}>
                  Zone {"ABC"[zone]}
                  {zone === 0 ? " fails" : ""}
                </span>
                {Array.from({ length: replicas }, (_, index) => (
                  <span
                    key={index}
                    className={`rounded-sm px-1.5 py-0.5 ${zone === 0 ? "bg-muted text-muted-foreground line-through" : "bg-primary text-primary-foreground"}`}
                  >
                    replica
                  </span>
                ))}
              </div>
            ))}
          </div>
          <p className="text-muted-foreground">
            {left === 0
              ? "If zone A fails, no replica is left."
              : `If zone A fails, ${left} replicas still answer.`}
          </p>
        </figure>
      ))}
    </div>
  );
}

const electionInitial = { electionTimeoutMs: 400, electionDurationMs: 250, majorityLost: false };
const electionEndMs = 4000;
const nodeIds = ["node-1", "node-2", "node-3", "node-4", "node-5"];

export function ElectionExperiment() {
  const [settings, update] = useSettings(electionInitial);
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
  const failedAtMs = 1000;
  const detectedAtMs = election.detectionAtMs ?? failedAtMs;
  const electedAtMs = detectedAtMs + settings.electionDurationMs;

  return (
    <Experiment
      path="/recovery/election/"
      note="node-1 leads term 7, fails at 1000 ms and returns at 3200 ms. The model covers terms, majorities and fencing. It is not Raft or Paxos and has no replicated log."
      presets={
        <Presets
          initial={electionInitial}
          settings={settings}
          update={update}
          items={[
            ["Leader fails", { majorityLost: false }],
            ["Majority fails", { majorityLost: true }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {election.electionSucceeded
              ? `${election.finalLeaderId} wins term ${election.finalTerm} after ${ms(election.leaderUnavailableMs, 0)} without a leader.`
              : "No majority, so no new leader."}
          </strong>{" "}
          {election.electionSucceeded
            ? "When node-1 returns with term 7, its write is rejected. Two leaders at once would corrupt the data."
            : "Two of five nodes cannot know whether the other three elected someone else."}
        </>
      }
      controls={
        <>
          <Numbers
            settings={settings}
            update={update}
            fields={[
              {
                key: "electionTimeoutMs",
                label: "Silence before an election",
                hint: "The leader normally sends a sign of life every 100 ms.",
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
      details={
        <>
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
          <DataTable
            title="Every event"
            columns={["Time", "Event", "Node", "Term", "Detail"]}
            rows={election.events.map((event) => [
              ms(event.atMs, 0),
              words(event.type),
              event.nodeId ?? "all",
              event.term,
              <span key="detail" className="block min-w-48 whitespace-normal">
                {event.detail}
              </span>,
            ])}
          />
        </>
      }
    >
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">
          Who leads, from 0 to {electionEndMs} ms. A term is the number of a leader&apos;s turn.
        </h2>
        <Phases
          label="Who leads"
          items={[
            { label: "node-1 leads term 7", ms: failedAtMs, tone: "primary" },
            { label: "Nobody noticed yet", ms: detectedAtMs - failedAtMs, tone: "destructive" },
            {
              label: election.electionSucceeded ? "Election" : "Election without a majority",
              ms: electedAtMs - detectedAtMs,
              tone: "warning",
            },
            {
              label: election.electionSucceeded
                ? `${election.finalLeaderId} leads term ${election.finalTerm}`
                : "No leader",
              ms: electionEndMs - electedAtMs,
              tone: election.electionSucceeded ? "primary" : "destructive",
            },
          ]}
        />
      </section>
      <section className="grid gap-3">
        <h2 className="text-sm font-medium">
          The five nodes during the election. {election.quorumSize} must work to elect a leader.
        </h2>
        <ul aria-label="Nodes during the election" className="flex flex-wrap gap-2 text-sm">
          {nodeIds.map((id, index) => {
            const down = index === 0 || (settings.majorityLost && index < 3);
            return (
              <li
                key={id}
                className={`rounded-md border bg-background px-3 py-2 ${down ? "border-dashed border-destructive text-muted-foreground" : ""}`}
              >
                <span className="block font-medium">{id}</span>
                <span className={`text-xs ${down ? "text-destructive" : "text-muted-foreground"}`}>
                  {down ? "down" : id === election.finalLeaderId ? "new leader" : "votes"}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </Experiment>
  );
}
