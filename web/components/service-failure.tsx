"use client";

import { CheckIcon, XIcon } from "lucide-react";
import { useMemo } from "react";

import { ms, words } from "@/lib/format";
import type { GlobalRegionId } from "@/lib/global-ingress";
import { simulateDirectoryAuthorityRecovery } from "@/lib/multiplayer-directory-recovery";
import {
  type MultiplayerFailureInput,
  type MultiplayerGameplayPath,
  type MultiplayerRecoveryKind,
  type MultiplayerSessionLifecycle,
  type RegionalServiceState,
  simulateMultiplayerFailure,
} from "@/lib/multiplayer-recovery";
import { regionName, regionNames } from "@/lib/regions";

import {
  DataTable,
  Experiment,
  More,
  Outcome,
  Presets,
  Readings,
  SelectControl,
  SettingGroup,
  useSettings,
} from "./experiment";

const lifecycles: Record<MultiplayerSessionLifecycle, string> = {
  establishing: "Connecting",
  established: "Playing",
  recovering: "Reconnecting",
};
const serviceStates: Record<RegionalServiceState, string> = {
  available: "Works",
  failed: "Failed",
  partitioned: "Cut off",
};
const gamePaths: Record<MultiplayerGameplayPath, string> = {
  direct: "Direct between players",
  turn: "Through a TURN relay",
};
const recoveryKinds: Record<MultiplayerRecoveryKind, string> = {
  "ice-restart": "Restart ICE",
  rejoin: "Join the room again",
  "turn-reallocate": "Move to another relay",
};

const directoryRecovery = simulateDirectoryAuthorityRecovery({
  initialLeaderRegionId: "eu-central",
  failure: { startMs: 100, endMs: 900 },
  initialTerm: 7,
  heartbeatIntervalMs: 50,
  electionTimeoutMs: 150,
  electionDurationMs: 40,
});

const gamePathHints: Record<MultiplayerGameplayPath, string> = {
  direct: "No server is involved.",
  turn: "A TURN relay is a server that passes the game data on.",
};
const recoveryHints: Record<MultiplayerRecoveryKind, string> = {
  "ice-restart": "ICE finds a network path between two players. A restart needs signaling.",
  rejoin: "Starts over, so it needs the directory and signaling.",
  "turn-reallocate": "Needs signaling and a relay that works.",
};
const phaseTexts: Record<MultiplayerSessionLifecycle, string> = {
  establishing: "to connect",
  established: "to keep playing",
  recovering: "to reconnect",
};
const initial = {
  lifecycle: "established" as MultiplayerSessionLifecycle,
  signalingRegionId: "eu-central" as GlobalRegionId,
  signalingState: "failed" as RegionalServiceState,
  directoryState: "available" as RegionalServiceState,
  gameplayPath: "direct" as MultiplayerGameplayPath,
  turnRegionId: "eu-central" as GlobalRegionId,
  turnState: "available" as RegionalServiceState,
  recoveryKind: "ice-restart" as MultiplayerRecoveryKind,
  newTurnRegionId: "us-east" as GlobalRegionId,
  newTurnState: "available" as RegionalServiceState,
};

type Service = { name: string; state: RegionalServiceState; needed: boolean; purpose: string };

/** "the room directory and the signaling in Frankfurt" */
const nameAll = (services: readonly Service[]) =>
  services.map(({ name }) => `the ${name[0].toLowerCase()}${name.slice(1)}`).join(" and ");

export function ServiceFailureExperiment() {
  const [settings, update] = useSettings(initial);
  const usesRelay = settings.gameplayPath === "turn";
  const recoveryKind =
    !usesRelay && settings.recoveryKind === "turn-reallocate"
      ? "ice-restart"
      : settings.recoveryKind;
  const recovering = settings.lifecycle === "recovering";
  const movesRelay = recovering && recoveryKind === "turn-reallocate";
  const sameRelay = settings.newTurnRegionId === settings.turnRegionId;
  const newTurnState = sameRelay ? settings.turnState : settings.newTurnState;

  const result = useMemo(() => {
    const input: MultiplayerFailureInput = {
      lifecycle: settings.lifecycle,
      signalingRegionId: settings.signalingRegionId,
      signalingStateByRegion: { [settings.signalingRegionId]: settings.signalingState },
      directoryState: settings.directoryState,
      gameplayPath: settings.gameplayPath,
    };
    if (recovering) input.recoveryKind = recoveryKind;
    if (usesRelay) {
      input.turnRegionId = settings.turnRegionId;
      input.turnStateByRegion = { [settings.turnRegionId]: settings.turnState };
      if (movesRelay) {
        input.replacementTurnRegionId = settings.newTurnRegionId;
        input.turnStateByRegion[settings.newTurnRegionId] = newTurnState;
      }
    }
    return simulateMultiplayerFailure(input);
  }, [settings, recovering, recoveryKind, usesRelay, movesRelay, newTurnState]);

  const services: Service[] = [
    {
      name: "Room directory",
      state: settings.directoryState,
      needed: result.requiredControlPlane.includes("directory"),
      purpose: "Knows which region owns a room.",
    },
    {
      name: `Signaling in ${regionName(settings.signalingRegionId)}`,
      state: settings.signalingState,
      needed: result.requiredControlPlane.includes("signaling"),
      purpose: "Exchanges the messages that set up a connection.",
    },
  ];
  if (usesRelay)
    services.push({
      name: `Relay in ${regionName(settings.turnRegionId)}`,
      state: settings.turnState,
      needed: !recovering,
      purpose: "Carries the game data when players cannot reach each other.",
    });
  if (movesRelay)
    services.push({
      name: `New relay in ${regionName(settings.newTurnRegionId)}`,
      state: newTurnState,
      needed: true,
      purpose: "Takes over the game data.",
    });
  const broken = services.filter(({ state }) => state !== "available");
  const missing = broken.filter(({ needed }) => needed);
  const reason =
    missing.length > 0
      ? `Players need ${nameAll(missing)} ${phaseTexts[settings.lifecycle]}.`
      : broken.length > 0
        ? `Players do not need ${nameAll(broken)} ${phaseTexts[settings.lifecycle]}.`
        : "Every service works.";
  const headline = result.gameplayAvailable
    ? "The game runs."
    : result.operationAvailable
      ? `The game does not run yet, but ${lifecycles[settings.lifecycle].toLowerCase()} works.`
      : "The game does not run.";

  return (
    <Experiment
      path="/global/failure/"
      note="The model shows which service each phase depends on. It says nothing about how often real services fail or how long a real reconnect takes."
      presets={
        <Presets
          initial={initial}
          settings={settings}
          update={update}
          items={[
            ["Outage while playing", { ...initial, lifecycle: "established" }],
            ["Outage while connecting", { ...initial, lifecycle: "establishing" }],
            [
              "Relay fails",
              {
                ...initial,
                signalingState: "available",
                gameplayPath: "turn",
                turnState: "failed",
              },
            ],
          ]}
        />
      }
      result={
        <>
          <strong className="font-medium">{headline}</strong> {reason}
        </>
      }
      controls={
        <>
          <SettingGroup title="Game">
            <SelectControl
              label="Players are"
              value={settings.lifecycle}
              options={lifecycles}
              onChange={(lifecycle) => update({ lifecycle })}
            />
            <SelectControl
              label="Game data goes"
              value={settings.gameplayPath}
              options={gamePaths}
              hints={gamePathHints}
              onChange={(gameplayPath) => update({ gameplayPath })}
            />
            {recovering ? (
              <SelectControl
                label="Reconnect by"
                value={recoveryKind}
                options={recoveryKinds}
                hints={recoveryHints}
                disabledOptions={usesRelay ? [] : ["turn-reallocate"]}
                onChange={(kind) => update({ recoveryKind: kind })}
              />
            ) : null}
          </SettingGroup>
          <SettingGroup title="Services">
            <SelectControl
              label="Signaling"
              value={settings.signalingState}
              options={serviceStates}
              onChange={(signalingState) => update({ signalingState })}
            />
            <SelectControl
              label="Room directory"
              value={settings.directoryState}
              options={serviceStates}
              onChange={(directoryState) => update({ directoryState })}
            />
            {usesRelay ? (
              <SelectControl
                label="Relay"
                value={settings.turnState}
                options={serviceStates}
                onChange={(turnState) => update({ turnState })}
              />
            ) : null}
            {movesRelay ? (
              <SelectControl
                label="New relay"
                value={newTurnState}
                options={serviceStates}
                disabled={sameRelay}
                onChange={(state) => update({ newTurnState: state })}
              />
            ) : null}
          </SettingGroup>
          <More title="Regions">
            <SelectControl
              label="Signaling region"
              value={settings.signalingRegionId}
              options={regionNames}
              onChange={(signalingRegionId) => update({ signalingRegionId })}
            />
            {usesRelay ? (
              <SelectControl
                label="Relay region"
                value={settings.turnRegionId}
                options={regionNames}
                onChange={(turnRegionId) => update({ turnRegionId })}
              />
            ) : null}
            {movesRelay ? (
              <SelectControl
                label="New relay region"
                value={settings.newTurnRegionId}
                options={regionNames}
                onChange={(newTurnRegionId) => update({ newTurnRegionId })}
              />
            ) : null}
          </More>
        </>
      }
      details={
        <>
          <Readings
            items={[
              [`${lifecycles[settings.lifecycle]} works`, result.operationAvailable ? "yes" : "no"],
              ["Game data flows", result.gameplayAvailable ? "yes" : "no"],
              ["Needs signaling or directory", result.requiresControlPlane ? "yes" : "no"],
              ["Has to reconnect", result.recoveryRequired ? "yes" : "no"],
            ]}
          />
          <DataTable
            title={`How the room directory itself recovers: its leader in Frankfurt fails at 100 ms, the next one starts at ${ms(directoryRecovery.failoverCompleteMs, 0)}`}
            columns={["Time", "Event", "Region", "Term", "Detail"]}
            rows={directoryRecovery.events.map((event) => [
              ms(event.atMs, 0),
              words(event.type),
              event.nodeId ? regionName(event.nodeId) : "all",
              event.term,
              <span key="detail" className="block min-w-64 whitespace-normal">
                {event.detail}
              </span>,
            ])}
          />
        </>
      }
    >
      <ul aria-label="Services" className="grid gap-3">
        {services.map((service) => {
          const works = service.state === "available";
          return (
            <li
              key={service.name}
              className={`grid gap-1 rounded-md border bg-background px-3 py-2 text-sm ${
                service.needed && !works ? "border-destructive" : ""
              } ${service.needed ? "" : "border-dashed"}`}
            >
              <span className="flex flex-wrap items-center justify-between gap-x-3">
                <span className="font-medium">{service.name}</span>
                <span className="flex items-center gap-1.5">
                  {works ? (
                    <CheckIcon aria-hidden="true" className="size-4" />
                  ) : (
                    <XIcon aria-hidden="true" className="size-4 text-destructive" />
                  )}
                  <Outcome good={works}>{serviceStates[service.state]}</Outcome>
                </span>
              </span>
              <span className="text-muted-foreground">
                {service.purpose}{" "}
                {service.needed ? (
                  <span className="text-foreground">Needed now.</span>
                ) : (
                  "Not needed now."
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </Experiment>
  );
}
