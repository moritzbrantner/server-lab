"use client";

import { useMemo } from "react";

import {
  type FleetPlacementPolicy,
  compareRegionFailure,
  generateRoomWorkload,
  placeFleet,
} from "@/lib/fleet-placement";
import { ms, percent } from "@/lib/format";
import {
  type ConnectivityMode,
  type GameplayTopology,
  compareSignalingRegions,
  simulateGameplayLatency,
} from "@/lib/gameplay-latency";
import {
  CLIENT_SITES,
  type ClientSiteId,
  GLOBAL_REGIONS,
  type GlobalRegionId,
  type IngressRoutingPolicy,
  type TrafficProfile,
  simulateGlobalIngress,
} from "@/lib/global-ingress";
import { regionName, regionNames, siteNames, trafficNames } from "@/lib/regions";
import {
  type DirectoryState,
  type JoinPath,
  type RoomPlacementPolicy,
  simulateRoomAuthority,
} from "@/lib/room-authority";
import {
  type ServerDistributionPolicy,
  buildServerTopology,
  compareHostFailure,
} from "@/lib/server-distribution";

import {
  BarList,
  DataTable,
  Experiment,
  Numbers,
  Outcome,
  Readings,
  Route,
  SelectControl,
  SwitchControl,
  useSettings,
} from "./experiment";
import { NumericControl } from "./numeric-control";

const routingPolicies: Record<IngressRoutingPolicy, string> = {
  latency: "Lowest latency",
  geography: "Home region",
  "round-robin": "Round robin",
};
const routingFindings: Record<IngressRoutingPolicy, string> = {
  latency:
    "Each player goes to the working region with the lowest round trip. A slow region loses players.",
  geography: "Players stay in their home region, even when it is slow. Only a failure moves them.",
  "round-robin": "Every region gets the same number of players, however far away they are.",
};

export function IngressExperiment() {
  const [settings, update] = useSettings({
    routingPolicy: "latency" as IngressRoutingPolicy,
    trafficProfile: "balanced" as TrafficProfile,
    requestCount: 60,
    healthyRegions: { "eu-central": true, "us-east": true, "ap-southeast": true },
    addedLatencyMs: { "eu-central": 0, "us-east": 0, "ap-southeast": 0 },
  });
  const result = useMemo(() => simulateGlobalIngress(settings), [settings]);

  return (
    <Experiment
      path="/global/"
      note="The round trips are fixed example values, not measurements."
      controls={
        <>
          <SelectControl
            label="Send players to"
            value={settings.routingPolicy}
            options={routingPolicies}
            onChange={(routingPolicy) => update({ routingPolicy })}
          />
          <SelectControl
            label="Players"
            value={settings.trafficProfile}
            options={trafficNames}
            onChange={(trafficProfile) => update({ trafficProfile })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[{ key: "requestCount", label: "Arrivals", min: 12, max: 120, step: 6 }]}
          />
          {GLOBAL_REGIONS.map((region) => (
            <fieldset key={region.id} className="grid gap-2 border-t pt-3">
              <SwitchControl
                label={region.location}
                checked={settings.healthyRegions[region.id]}
                onChange={(healthy) =>
                  update({ healthyRegions: { ...settings.healthyRegions, [region.id]: healthy } })
                }
              />
              <NumericControl
                label="Extra delay"
                value={settings.addedLatencyMs[region.id]}
                min={0}
                max={220}
                step={10}
                unit="ms"
                integer
                slider
                onCommit={(delay) =>
                  update({ addedLatencyMs: { ...settings.addedLatencyMs, [region.id]: delay } })
                }
              />
            </fieldset>
          ))}
        </>
      }
    >
      <Route
        label="Entry path"
        items={[
          { title: "Players", value: `${settings.requestCount} arrivals` },
          { title: "Hostname", value: result.hostname },
          { title: "Send to", value: routingPolicies[settings.routingPolicy] },
        ]}
      />
      <BarList
        label="Arrivals per region"
        max={settings.requestCount}
        items={result.regions.map((region) => ({
          name: regionName(region.regionId),
          value: region.routedRequests,
          note: region.healthy ? undefined : "down",
          text: `${region.routedRequests} arrivals, mean round trip ${ms(region.meanRttMs)}`,
        }))}
      />
      <p className="text-sm text-muted-foreground">{routingFindings[settings.routingPolicy]}</p>
      <Readings
        items={[
          ["Reached a region", `${result.successfulRequests} of ${result.requests.length}`],
          ["Mean round trip", ms(result.meanRttMs)],
          ["95th percentile round trip", ms(result.p95RttMs)],
          ["Sent to another region", result.crossRegionRequests],
          ["Moved by a failure", result.healthFailovers],
        ]}
      />
      <DataTable
        title="Round trip from each place"
        columns={["Player in", ...GLOBAL_REGIONS.map((region) => region.location)]}
        rows={CLIENT_SITES.map((site) => [
          siteNames[site.id],
          ...GLOBAL_REGIONS.map((region) => ms(site.baseRttMs[region.id], 0)),
        ])}
      />
      <DataTable
        title="First 18 arrivals"
        columns={["Arrival", "Player in", "Home region", "Sent to", "Round trip", "Reason"]}
        rows={result.requests.slice(0, 18).map((request) => [
          request.index + 1,
          siteNames[request.clientSite],
          regionName(request.homeRegion),
          request.selectedRegion ? regionName(request.selectedRegion) : "none",
          ms(request.totalRttMs, 0),
          <Outcome key="reason" good={request.selectedRegion !== null}>
            {request.selectedRegion === null
              ? "no region works"
              : request.healthFailover
                ? "home region is down"
                : request.crossRegion
                  ? "chosen by the policy"
                  : "home region"}
          </Outcome>,
        ])}
      />
    </Experiment>
  );
}

const roomPolicies: Record<RoomPlacementPolicy, string> = {
  "creator-nearest": "Nearest to the creator",
  "fixed-region": "Always the same region",
  "min-average-rtt": "Lowest average round trip",
  "min-worst-rtt": "Lowest worst round trip",
};
const directoryStates: Record<DirectoryState, string> = {
  fresh: "Up to date",
  stale: "Out of date",
  unavailable: "Unreachable",
};
const joinPaths: Record<JoinPath, string> = {
  redirect: "Redirect the player",
  proxy: "Forward between regions",
  directory: "Ask the directory first",
};
const homeRegions = Object.fromEntries(
  CLIENT_SITES.map((site) => [site.id, site.homeRegion]),
) as Record<ClientSiteId, GlobalRegionId>;

export function RoomOwnerExperiment() {
  const [settings, update] = useSettings({
    creator: "frankfurt" as ClientSiteId,
    joiner: "singapore" as ClientSiteId,
    placementPolicy: "creator-nearest" as RoomPlacementPolicy,
    fixedRegionId: "us-east" as GlobalRegionId,
    directoryState: "fresh" as DirectoryState,
  });
  const result = useMemo(
    () =>
      simulateRoomAuthority({
        roomId: "demo-room",
        creatorSiteId: settings.creator,
        playerSiteIds: [settings.joiner],
        clientIngresses: [settings.creator, settings.joiner].map((siteId) => ({
          siteId,
          ingressRegionId: homeRegions[siteId],
        })),
        placementPolicy: settings.placementPolicy,
        fixedRegionId: settings.fixedRegionId,
        directoryState: settings.directoryState,
      }),
    [settings],
  );
  const owner = result.placement.regionId;

  return (
    <Experiment
      path="/global/rooms/"
      note="A room lives in exactly one region and its state is not copied to others. If the directory is out of date or unreachable, joining stops, because a guess could create a second owner. All times are example values."
      controls={
        <>
          <SelectControl
            label="Room creator in"
            value={settings.creator}
            options={siteNames}
            onChange={(creator) => update({ creator })}
          />
          <SelectControl
            label="Second player in"
            value={settings.joiner}
            options={siteNames}
            onChange={(joiner) => update({ joiner })}
          />
          <SelectControl
            label="Place the room"
            value={settings.placementPolicy}
            options={roomPolicies}
            onChange={(placementPolicy) => update({ placementPolicy })}
          />
          <SelectControl
            label="Fixed region"
            value={settings.fixedRegionId}
            options={regionNames}
            disabled={settings.placementPolicy !== "fixed-region"}
            onChange={(fixedRegionId) => update({ fixedRegionId })}
          />
          <SelectControl
            label="Room directory"
            value={settings.directoryState}
            options={directoryStates}
            onChange={(directoryState) => update({ directoryState })}
          />
        </>
      }
    >
      <Route
        label="Join path"
        items={[
          {
            title: "Second player",
            value: siteNames[settings.joiner],
            detail: `enters in ${regionName(homeRegions[settings.joiner])}`,
          },
          {
            title: "Directory",
            value: directoryStates[settings.directoryState],
            detail: `entry version ${result.directoryEntry.generation}`,
          },
          {
            title: "Room owner",
            value: result.converged ? regionName(owner) : "not reached",
            detail: `room placed in ${regionName(owner)}`,
          },
        ]}
      />
      <p role="status" className="text-sm">
        {result.converged
          ? "Both players find the same room."
          : "Joining stops before anyone guesses the owner."}{" "}
        <span className="text-muted-foreground">{result.clients[0]?.directory.reason}</span>
      </p>
      <DataTable
        title="Ways for the second player to join"
        columns={["Way", "Time", "Round trips to the player", "Region hops", "Steps"]}
        rows={(result.clients[1]?.pathCosts ?? []).map((path) => [
          joinPaths[path.path],
          ms(path.totalLatencyMs, 0),
          path.clientFacingRoundTrips,
          path.interRegionHops,
          <span key="steps" className="whitespace-normal">
            {path.steps.map((step) => `${step.label} ${ms(step.latencyMs, 0)}`).join(", ")}
          </span>,
        ])}
      />
      <DataTable
        title="Score of each region"
        columns={["Region", "Score", "Owner"]}
        rows={result.placement.scores.map((score) => [
          regionName(score.regionId),
          Number.isFinite(score.scoreMs) ? ms(score.scoreMs) : "not allowed",
          score.regionId === owner ? "yes" : "no",
        ])}
      />
      <DataTable
        title="What each player finds"
        columns={["Player in", "Enters in", "Directory", "Room owner"]}
        rows={result.clients.map((client) => [
          siteNames[client.siteId],
          regionName(client.ingressRegionId),
          client.directory.state,
          <Outcome key="owner" good={client.resolvedOwnerRegionId !== null}>
            {client.resolvedOwnerRegionId ? regionName(client.resolvedOwnerRegionId) : "blocked"}
          </Outcome>,
        ])}
      />
    </Experiment>
  );
}

const players = ["frankfurt", "virginia", "singapore"] as const;
const topologies: Record<GameplayTopology, string> = {
  "full-mesh": "Every player to every player",
  "host-spoke": "One player is the host",
};
const connectivityModes: Record<ConnectivityMode, string> = {
  direct: "Direct",
  "turn-fallback": "Direct fails, use a TURN relay",
};

export function GameLatencyExperiment() {
  const [settings, update] = useSettings({
    signalingRegionId: "eu-central" as GlobalRegionId,
    topology: "full-mesh" as GameplayTopology,
    hostSiteId: "frankfurt" as ClientSiteId,
    connectivityMode: "direct" as ConnectivityMode,
    turnRegionId: "eu-central" as GlobalRegionId,
  });
  const { result, comparison } = useMemo(() => {
    const { signalingRegionId, ...paths } = settings;
    return {
      result: simulateGameplayLatency({ ...paths, signalingRegionId, playerSiteIds: players }),
      comparison: compareSignalingRegions({ ...paths, playerSiteIds: players }),
    };
  }, [settings]);

  return (
    <Experiment
      path="/global/latency/"
      note="Signaling only helps the players find each other. The game data then flows between them, unless a relay is needed. All times are example values, without packet loss, congestion or the time to get relay credentials."
      controls={
        <>
          <SelectControl
            label="Signaling region"
            value={settings.signalingRegionId}
            options={regionNames}
            onChange={(signalingRegionId) => update({ signalingRegionId })}
          />
          <SelectControl
            label="Game connections"
            value={settings.topology}
            options={topologies}
            onChange={(topology) => update({ topology })}
          />
          <SelectControl
            label="Host"
            value={settings.hostSiteId}
            options={siteNames}
            disabled={settings.topology !== "host-spoke"}
            onChange={(hostSiteId) => update({ hostSiteId })}
          />
          <SelectControl
            label="Connection"
            value={settings.connectivityMode}
            options={connectivityModes}
            onChange={(connectivityMode) => update({ connectivityMode })}
          />
          <SelectControl
            label="Relay region"
            value={settings.turnRegionId}
            options={regionNames}
            disabled={settings.connectivityMode !== "turn-fallback"}
            onChange={(turnRegionId) => update({ turnRegionId })}
          />
        </>
      }
    >
      <DataTable
        title="Move only the signaling region"
        columns={[
          "Signaling in",
          "Time to connect",
          "Mean game round trip",
          "Worst game round trip",
        ]}
        rows={comparison.map((entry) => [
          entry.signalingRegionId === settings.signalingRegionId ? (
            <strong key="region" className="font-medium">
              {regionName(entry.signalingRegionId)}, selected
            </strong>
          ) : (
            regionName(entry.signalingRegionId)
          ),
          ms(entry.setupLatencyMs, 0),
          ms(entry.meanGameplayRttMs),
          ms(entry.worstGameplayRttMs, 0),
        ])}
      />
      <DataTable
        title={`Connecting takes ${ms(result.totalSetupLatencyMs, 0)}`}
        columns={["Phase", "Time", "What happens"]}
        rows={result.phases.map((phase) => [
          phase.label,
          ms(phase.latencyMs, 0),
          <span key="explanation" className="whitespace-normal">
            {phase.explanation}
          </span>,
        ])}
      />
      <DataTable
        title="Game connections"
        columns={["Player in", "Player in ", "Path", "Round trip"]}
        rows={result.gameplayEdges.map((edge) => [
          siteNames[edge.leftSiteId],
          siteNames[edge.rightSiteId],
          edge.viaRegionId ? `relay in ${regionName(edge.viaRegionId)}` : "direct",
          ms(edge.rttMs, 0),
        ])}
      />
    </Experiment>
  );
}

const fleetPolicies: Record<FleetPlacementPolicy, string> = {
  "min-average-rtt": "Lowest average round trip",
  "min-worst-rtt": "Lowest worst round trip",
  "load-aware": "Round trip and current load",
  rendezvous: "Rendezvous hashing",
  "power-of-two": "Better of two random picks",
};

function moveKind(before: string | null, after: string | null, forced: boolean) {
  if (before === after) return "stays";
  return forced ? "has to move" : "moves although its place still works";
}

export function FleetPlacementExperiment() {
  const [settings, update] = useSettings({
    policy: "load-aware" as FleetPlacementPolicy,
    trafficProfile: "balanced" as TrafficProfile,
    roomCount: 60,
    capacityUnits: 100,
    failedRegionId: "us-east" as GlobalRegionId,
  });
  const comparison = useMemo(
    () =>
      compareRegionFailure(
        settings.policy,
        generateRoomWorkload(settings.roomCount, settings.trafficProfile),
        GLOBAL_REGIONS.map((region) => ({
          regionId: region.id,
          capacityUnits: settings.capacityUnits,
          healthy: true,
        })),
        settings.failedRegionId,
      ),
    [settings],
  );
  const { baseline, failure } = comparison;
  const after = new Map(failure.rooms.map((room) => [room.roomId, room]));

  return (
    <Experiment
      path="/global/placement/"
      note="A region never takes more than its capacity. A room without a place is rejected. The comparison places all rooms again without the failed region, so some policies also move rooms that could have stayed. Round trips are example values."
      controls={
        <>
          <SelectControl
            label="Place rooms by"
            value={settings.policy}
            options={fleetPolicies}
            onChange={(policy) => update({ policy })}
          />
          <SelectControl
            label="Players"
            value={settings.trafficProfile}
            options={trafficNames}
            onChange={(trafficProfile) => update({ trafficProfile })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              { key: "roomCount", label: "Rooms", min: 12, max: 120, step: 12 },
              {
                key: "capacityUnits",
                label: "Capacity per region",
                min: 40,
                max: 180,
                step: 10,
                unit: "units",
              },
            ]}
          />
          <SelectControl
            label="Region that fails"
            value={settings.failedRegionId}
            options={regionNames}
            onChange={(failedRegionId) => update({ failedRegionId })}
          />
        </>
      }
    >
      <Readings
        items={[
          ["Had to move", comparison.forcedMoves],
          ["Moved without need", comparison.extraMoves],
          ["Without a place after the failure", comparison.rejectedAfterFailure],
        ]}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        {[baseline, failure].map((placement, index) => (
          <section key={index} className="grid content-start gap-3">
            <h2 className="text-sm font-medium">
              {index === 0 ? "All regions work" : `${regionName(settings.failedRegionId)} is down`}
            </h2>
            <BarList
              label={index === 0 ? "Load before" : "Load after"}
              max={settings.capacityUnits}
              items={placement.regions.map((region) => ({
                name: regionName(region.regionId),
                value: region.usedUnits,
                note: region.healthy ? undefined : "down",
                text: `${region.roomCount} rooms, ${percent(region.utilization, 0)} full`,
              }))}
            />
          </section>
        ))}
      </div>
      <DataTable
        title="Before and after"
        columns={["Regions", "Rooms placed", "Rejected", "Mean round trip", "Worst round trip"]}
        rows={[baseline, failure].map((placement, index) => [
          index === 0 ? "All work" : `Without ${regionName(settings.failedRegionId)}`,
          placement.assignedRooms,
          placement.rejectedRooms,
          ms(placement.meanPlayerRttMs),
          ms(placement.worstPlayerRttMs),
        ])}
      />
      <DataTable
        title="First 18 rooms"
        columns={["Room", "Units", "Before", "After", "Change"]}
        rows={baseline.rooms.slice(0, 18).map((room) => {
          const next = after.get(room.roomId)?.regionId ?? null;
          return [
            room.roomId,
            room.demandUnits,
            room.regionId ? regionName(room.regionId) : "rejected",
            next ? regionName(next) : "rejected",
            moveKind(room.regionId, next, room.regionId === settings.failedRegionId),
          ];
        })}
      />
    </Experiment>
  );
}

const serverPolicies: Record<ServerDistributionPolicy, string> = {
  "round-robin": "Round robin",
  "least-loaded": "Least load",
  rendezvous: "Rendezvous hashing",
  "power-of-two": "Better of two random picks",
};
const hosts = Object.fromEntries(
  buildServerTopology().map(({ hostId, regionId }) => [
    hostId,
    `${regionName(regionId)}, host ${hostId.slice(-1)}`,
  ]),
);
const regionalRooms = placeFleet(
  "load-aware",
  generateRoomWorkload(72, "balanced"),
  GLOBAL_REGIONS.map((region) => ({ regionId: region.id, capacityUnits: 200, healthy: true })),
).rooms.flatMap(({ roomId, regionId, demandUnits }) =>
  regionId ? [{ roomId, regionId, demandUnits }] : [],
);
const processName = (processId: string) =>
  `host ${processId.slice(-4, -3)}, process ${processId.slice(-1)}`;

export function ServerDistributionExperiment() {
  const [settings, update] = useSettings({
    policy: "rendezvous" as ServerDistributionPolicy,
    capacityUnits: 60,
    failedHostId: "eu-central-host-a",
  });
  const comparison = useMemo(
    () =>
      compareHostFailure(
        settings.policy,
        regionalRooms,
        buildServerTopology(settings.capacityUnits),
        settings.failedHostId,
      ),
    [settings],
  );
  const { baseline, failure } = comparison;
  const after = new Map(failure.assignments.map((assignment) => [assignment.roomId, assignment]));

  return (
    <Experiment
      path="/global/servers/"
      note={`${regionalRooms.length} rooms already have a region and stay in it, even when its servers are full. A host fails as a whole, with both of its processes.`}
      controls={
        <>
          <SelectControl
            label="Place rooms by"
            value={settings.policy}
            options={serverPolicies}
            onChange={(policy) => update({ policy })}
          />
          <Numbers
            settings={settings}
            update={update}
            fields={[
              {
                key: "capacityUnits",
                label: "Capacity per process",
                min: 20,
                max: 100,
                step: 10,
                unit: "units",
              },
            ]}
          />
          <SelectControl
            label="Host that fails"
            value={settings.failedHostId}
            options={hosts}
            onChange={(failedHostId) => update({ failedHostId })}
          />
        </>
      }
    >
      <Readings
        items={[
          ["Had to move", comparison.forcedMoves],
          ["Moved without need", comparison.extraMoves],
          ["Without a place after the failure", comparison.rejectedAfterFailure],
          ["Stayed", comparison.unchangedRooms],
        ]}
      />
      <div className="grid gap-6 sm:grid-cols-2">
        {[baseline, failure].map((distribution, index) => (
          <section key={index} className="grid content-start gap-4">
            <h2 className="text-sm font-medium">
              {index === 0 ? "All hosts work" : `Without ${hosts[settings.failedHostId]}`}
            </h2>
            {GLOBAL_REGIONS.map((region) => (
              <div key={region.id} className="grid gap-2">
                <h3 className="text-sm text-muted-foreground">{region.location}</h3>
                <BarList
                  label={`${region.location} ${index === 0 ? "before" : "after"}`}
                  max={settings.capacityUnits}
                  items={distribution.processes
                    .filter((process) => process.regionId === region.id)
                    .map((process) => ({
                      name: processName(process.processId),
                      value: process.usedUnits,
                      note: process.healthy ? undefined : "down",
                      text: `${process.usedUnits} of ${process.capacityUnits} units`,
                    }))}
                />
              </div>
            ))}
          </section>
        ))}
      </div>
      <DataTable
        title="First 20 rooms"
        columns={["Room", "Region", "Before", "After", "Change"]}
        rows={baseline.assignments.slice(0, 20).map((assignment) => {
          const next = after.get(assignment.roomId)?.processId ?? null;
          return [
            assignment.roomId,
            regionName(assignment.regionId),
            assignment.processId ? processName(assignment.processId) : "rejected",
            next ? processName(next) : "rejected",
            moveKind(assignment.processId, next, assignment.hostId === settings.failedHostId),
          ];
        })}
      />
    </Experiment>
  );
}
