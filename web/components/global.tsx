"use client";

import { useMemo } from "react";

import {
  type FleetPlacementPolicy,
  compareRegionFailure,
  generateRoomWorkload,
  placeFleet,
} from "@/lib/fleet-placement";
import { ms, percent, plural } from "@/lib/format";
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
  DataTable,
  Experiment,
  More,
  Numbers,
  Outcome,
  Presets,
  Readings,
  SelectControl,
  SettingGroup,
  SwitchControl,
  useSettings,
} from "./experiment";
import { NumericControl } from "./numeric-control";
import { BarList, Route } from "./pictures";
import { RegionFlow } from "./region-flow";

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

const allWork = { "eu-central": true, "us-east": true, "ap-southeast": true };
const noDelay = { "eu-central": 0, "us-east": 0, "ap-southeast": 0 };
const ingressInitial = {
  routingPolicy: "latency" as IngressRoutingPolicy,
  trafficProfile: "balanced" as TrafficProfile,
  requestCount: 60,
  healthyRegions: allWork,
  addedLatencyMs: noDelay,
};

export function IngressExperiment() {
  const [settings, update] = useSettings(ingressInitial);
  const result = useMemo(() => simulateGlobalIngress(settings), [settings]);

  return (
    <Experiment
      path="/global/"
      note="The round trips are fixed example values, not measurements."
      presets={
        <Presets
          initial={ingressInitial}
          settings={settings}
          update={update}
          items={[
            ["All regions work", { healthyRegions: allWork, addedLatencyMs: noDelay }],
            [
              "Frankfurt is slow",
              { healthyRegions: allWork, addedLatencyMs: { ...noDelay, "eu-central": 200 } },
            ],
            [
              "Frankfurt is off",
              { healthyRegions: { ...allWork, "eu-central": false }, addedLatencyMs: noDelay },
            ],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.successfulRequests === 0
              ? "No region works, so nobody can play."
              : result.crossRegionRequests === 0
                ? "Every player is answered in the home region."
                : `${result.crossRegionRequests} of ${result.requests.length} players are sent to another region.`}
          </strong>{" "}
          {result.successfulRequests > 0
            ? `An answer takes ${ms(result.meanRttMs, 0)} on average.${
                result.healthFailovers > 0
                  ? ` ${result.healthFailovers} of them were sent away because their region is off.`
                  : ""
              }`
            : null}
        </>
      }
      controls={
        <>
          <SettingGroup title="Routing">
            <SelectControl
              label="Send players to"
              value={settings.routingPolicy}
              options={routingPolicies}
              hints={routingFindings}
              onChange={(routingPolicy) => update({ routingPolicy })}
            />
          </SettingGroup>
          <SettingGroup title="Regions">
            {GLOBAL_REGIONS.map((region) => (
              <div key={region.id} className="grid gap-1">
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
                  disabled={!settings.healthyRegions[region.id]}
                  onCommit={(delay) =>
                    update({ addedLatencyMs: { ...settings.addedLatencyMs, [region.id]: delay } })
                  }
                />
              </div>
            ))}
          </SettingGroup>
          <More title="Players">
            <SelectControl
              label="Where they are"
              value={settings.trafficProfile}
              options={trafficNames}
              onChange={(trafficProfile) => update({ trafficProfile })}
            />
            <Numbers
              settings={settings}
              update={update}
              fields={[{ key: "requestCount", label: "How many", min: 12, max: 120, step: 6 }]}
            />
          </More>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Reached a region", `${result.successfulRequests} of ${result.requests.length}`],
              ["Mean round trip", ms(result.meanRttMs)],
              ["95 of 100 are faster than", ms(result.p95RttMs)],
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
        </>
      }
    >
      <RegionFlow result={result} />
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

const directoryHints: Record<DirectoryState, string> = {
  fresh: "It names the right region.",
  stale: "It may name a region that no longer owns the room.",
  unavailable: "Nobody can ask it.",
};
const roomInitial = {
  creator: "frankfurt" as ClientSiteId,
  joiner: "singapore" as ClientSiteId,
  placementPolicy: "creator-nearest" as RoomPlacementPolicy,
  fixedRegionId: "us-east" as GlobalRegionId,
  directoryState: "fresh" as DirectoryState,
};

export function RoomOwnerExperiment() {
  const [settings, update] = useSettings(roomInitial);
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
  const ways = result.converged ? (result.clients[1]?.pathCosts ?? []) : [];
  const slowestWay = Math.max(1, ...ways.map((way) => way.totalLatencyMs));
  const fastest = ways.toSorted((one, other) => one.totalLatencyMs - other.totalLatencyMs)[0];

  return (
    <Experiment
      path="/global/rooms/"
      note="A room lives in exactly one region and its state is not copied to others. If the directory is out of date or unreachable, joining stops, because a guess could create a second owner. All times are example values."
      presets={
        <Presets
          initial={roomInitial}
          settings={settings}
          update={update}
          items={[
            ["Directory works", { directoryState: "fresh" }],
            ["Directory unreachable", { directoryState: "unavailable" }],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">
            {result.converged
              ? "Both players find the same room."
              : "Joining stops before anyone guesses the owner."}
          </strong>{" "}
          {result.converged
            ? `It lives in ${regionName(owner)}.${
                fastest
                  ? ` The second player joins fastest this way: ${joinPaths[fastest.path].toLowerCase()}, ${ms(fastest.totalLatencyMs, 0)}.`
                  : ""
              }`
            : settings.directoryState === "stale"
              ? "The directory may name the wrong region. Two owners would be two different games."
              : "The room exists, but nobody can tell the second player where."}
        </>
      }
      controls={
        <>
          <SettingGroup title="Players">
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
          </SettingGroup>
          <SettingGroup title="Room">
            <SelectControl
              label="Place the room"
              value={settings.placementPolicy}
              options={roomPolicies}
              onChange={(placementPolicy) => update({ placementPolicy })}
            />
            {settings.placementPolicy === "fixed-region" ? (
              <SelectControl
                label="Fixed region"
                value={settings.fixedRegionId}
                options={regionNames}
                onChange={(fixedRegionId) => update({ fixedRegionId })}
              />
            ) : null}
            <SelectControl
              label="Room directory"
              value={settings.directoryState}
              options={directoryStates}
              hints={directoryHints}
              onChange={(directoryState) => update({ directoryState })}
            />
          </SettingGroup>
        </>
      }
      details={
        <>
          <DataTable
            title="Steps of each way to join"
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
            title="Score of each region, the lowest wins"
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
                {client.resolvedOwnerRegionId
                  ? regionName(client.resolvedOwnerRegionId)
                  : "blocked"}
              </Outcome>,
            ])}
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
      {ways.length > 0 ? (
        <section className="grid gap-3">
          <h2 className="text-sm font-medium">Three ways for the second player to join</h2>
          <BarList
            label="Three ways for the second player to join"
            max={slowestWay}
            items={ways.map((way) => ({
              name: joinPaths[way.path],
              value: way.totalLatencyMs,
              text: ms(way.totalLatencyMs, 0),
            }))}
          />
        </section>
      ) : null}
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

const connectivityHints: Record<ConnectivityMode, string> = {
  direct: "Players send game data straight to each other.",
  "turn-fallback":
    "A TURN relay is a server that passes the game data on when players cannot reach each other.",
};
const latencyInitial = {
  signalingRegionId: "eu-central" as GlobalRegionId,
  topology: "full-mesh" as GameplayTopology,
  hostSiteId: "frankfurt" as ClientSiteId,
  connectivityMode: "direct" as ConnectivityMode,
  turnRegionId: "eu-central" as GlobalRegionId,
};

export function GameLatencyExperiment() {
  const [settings, update] = useSettings(latencyInitial);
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
      presets={<Presets initial={latencyInitial} settings={settings} update={update} />}
      result={
        <>
          <strong className="font-medium">
            With signaling in {regionName(settings.signalingRegionId)}, connecting takes{" "}
            {ms(result.totalSetupLatencyMs, 0)}.
          </strong>{" "}
          In the game, a message and its answer then take {ms(result.meanGameplayRttMs, 0)} on
          average, wherever the signaling server is.
        </>
      }
      controls={
        <>
          <SettingGroup title="Connecting">
            <SelectControl
              label="Signaling region"
              value={settings.signalingRegionId}
              options={regionNames}
              onChange={(signalingRegionId) => update({ signalingRegionId })}
            />
          </SettingGroup>
          <SettingGroup title="Playing">
            <SelectControl
              label="Connection"
              value={settings.connectivityMode}
              options={connectivityModes}
              hints={connectivityHints}
              onChange={(connectivityMode) => update({ connectivityMode })}
            />
            {settings.connectivityMode === "turn-fallback" ? (
              <SelectControl
                label="Relay region"
                value={settings.turnRegionId}
                options={regionNames}
                onChange={(turnRegionId) => update({ turnRegionId })}
              />
            ) : null}
            <SelectControl
              label="Game connections"
              value={settings.topology}
              options={topologies}
              onChange={(topology) => update({ topology })}
            />
            {settings.topology === "host-spoke" ? (
              <SelectControl
                label="Host"
                value={settings.hostSiteId}
                options={siteNames}
                onChange={(hostSiteId) => update({ hostSiteId })}
              />
            ) : null}
          </SettingGroup>
        </>
      }
      details={
        <>
          <DataTable
            title="Move only the signaling region"
            columns={[
              "Signaling in",
              "Time to connect",
              "Mean game round trip",
              "Worst game round trip",
            ]}
            rows={comparison.map((entry) => [
              regionName(entry.signalingRegionId),
              ms(entry.setupLatencyMs, 0),
              ms(entry.meanGameplayRttMs),
              ms(entry.worstGameplayRttMs, 0),
            ])}
          />
          <DataTable
            title={`Phases of connecting, ${ms(result.totalSetupLatencyMs, 0)} together`}
            columns={["Phase", "Time", "What happens"]}
            rows={result.phases.map((phase) => [
              phase.label,
              ms(phase.latencyMs, 0),
              <span key="explanation" className="block min-w-64 whitespace-normal">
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
        </>
      }
    >
      {(
        [
          ["Time to connect", "setupLatencyMs"],
          ["Mean round trip in the game", "meanGameplayRttMs"],
        ] as const
      ).map(([title, key]) => (
        <section key={key} className="grid gap-3">
          <h2 className="text-sm font-medium">{title}, by signaling region</h2>
          <BarList
            label={title}
            max={Math.max(...comparison.map((entry) => entry.setupLatencyMs))}
            items={comparison.map((entry) => {
              const selected = entry.signalingRegionId === settings.signalingRegionId;
              return {
                name: `${regionName(entry.signalingRegionId)}${selected ? ", selected" : ""}`,
                value: entry[key],
                text: ms(entry[key], 0),
                tone: selected ? "primary" : "muted",
              };
            })}
          />
        </section>
      ))}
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

const rendezvousHint =
  "Every room scores every place by a hash and takes the best one. A lost place hardly touches the others.";
const twoPicksHint = "Draws two places at random and takes the emptier one.";
const fleetHints: Record<FleetPlacementPolicy, string> = {
  "min-average-rtt": "Fast for the players of a room on average.",
  "min-worst-rtt": "Fast for the player who is farthest away.",
  "load-aware": "Prefers near regions, but avoids full ones.",
  rendezvous: rendezvousHint,
  "power-of-two": twoPicksHint,
};

/** The cost of a failure in words. */
function moves(comparison: {
  forcedMoves: number;
  extraMoves: number;
  rejectedAfterFailure: number;
}) {
  const { forcedMoves, extraMoves, rejectedAfterFailure } = comparison;
  return `${
    extraMoves > 0
      ? `Another ${plural(extraMoves, "room")} moved without need, because the policy placed them anew.`
      : "No other room moved."
  } ${
    rejectedAfterFailure > 0
      ? `${plural(rejectedAfterFailure, "room")} ${rejectedAfterFailure === 1 ? "has" : "have"} no place after the failure.`
      : forcedMoves > 0
        ? "All of them found a place."
        : ""
  }`;
}
const fleetInitial = {
  policy: "load-aware" as FleetPlacementPolicy,
  trafficProfile: "balanced" as TrafficProfile,
  roomCount: 60,
  capacityUnits: 100,
  failedRegionId: "us-east" as GlobalRegionId,
};

export function FleetPlacementExperiment() {
  const [settings, update] = useSettings(fleetInitial);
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
      presets={<Presets initial={fleetInitial} settings={settings} update={update} />}
      result={
        <>
          <strong className="font-medium">
            {regionName(settings.failedRegionId)} fails, and its{" "}
            {plural(comparison.forcedMoves, "room")} had to move.
          </strong>{" "}
          {moves(comparison)}
        </>
      }
      controls={
        <>
          <SettingGroup title="Placement">
            <SelectControl
              label="Place rooms by"
              value={settings.policy}
              options={fleetPolicies}
              hints={fleetHints}
              onChange={(policy) => update({ policy })}
            />
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "capacityUnits",
                  label: "Capacity per region",
                  hint: "A room needs one to five units.",
                  min: 40,
                  max: 180,
                  step: 10,
                  unit: "units",
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Failure">
            <SelectControl
              label="Region that fails"
              value={settings.failedRegionId}
              options={regionNames}
              onChange={(failedRegionId) => update({ failedRegionId })}
            />
          </SettingGroup>
          <SettingGroup title="Traffic">
            <Numbers
              settings={settings}
              update={update}
              fields={[{ key: "roomCount", label: "Rooms", min: 12, max: 120, step: 12 }]}
            />
            <SelectControl
              label="Players"
              value={settings.trafficProfile}
              options={trafficNames}
              onChange={(trafficProfile) => update({ trafficProfile })}
            />
          </SettingGroup>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Had to move", comparison.forcedMoves],
              ["Moved without need", comparison.extraMoves],
              ["Without a place after the failure", comparison.rejectedAfterFailure],
            ]}
          />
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
        </>
      }
    >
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

const serverHints: Record<ServerDistributionPolicy, string> = {
  "round-robin": "Takes the processes in turn.",
  "least-loaded": "Takes the emptiest process, so one failure changes most later choices.",
  rendezvous: rendezvousHint,
  "power-of-two": twoPicksHint,
};
const serverInitial = {
  policy: "rendezvous" as ServerDistributionPolicy,
  capacityUnits: 60,
  failedHostId: "eu-central-host-a",
};

export function ServerDistributionExperiment() {
  const [settings, update] = useSettings(serverInitial);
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
      presets={<Presets initial={serverInitial} settings={settings} update={update} />}
      result={
        <>
          <strong className="font-medium">
            One host in {hosts[settings.failedHostId].split(",")[0]} fails, and its{" "}
            {plural(comparison.forcedMoves, "room")} had to move.
          </strong>{" "}
          {moves(comparison)}
        </>
      }
      controls={
        <>
          <SettingGroup title="Placement">
            <SelectControl
              label="Place rooms by"
              value={settings.policy}
              options={serverPolicies}
              hints={serverHints}
              onChange={(policy) => update({ policy })}
            />
            <Numbers
              settings={settings}
              update={update}
              fields={[
                {
                  key: "capacityUnits",
                  label: "Capacity per process",
                  hint: "A room needs one to five units.",
                  min: 20,
                  max: 100,
                  step: 10,
                  unit: "units",
                },
              ]}
            />
          </SettingGroup>
          <SettingGroup title="Failure">
            <SelectControl
              label="Host that fails"
              value={settings.failedHostId}
              options={hosts}
              onChange={(failedHostId) => update({ failedHostId })}
            />
          </SettingGroup>
        </>
      }
      details={
        <>
          <Readings
            items={[
              ["Had to move", comparison.forcedMoves],
              ["Moved without need", comparison.extraMoves],
              ["Without a place after the failure", comparison.rejectedAfterFailure],
              ["Stayed", comparison.unchangedRooms],
            ]}
          />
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
        </>
      }
    >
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
    </Experiment>
  );
}
