"use client";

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

import { DataTable, Experiment, Outcome, Readings, SelectControl, useSettings } from "./experiment";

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

export function ServiceFailureExperiment() {
  const [settings, update] = useSettings({
    lifecycle: "established" as MultiplayerSessionLifecycle,
    signalingRegionId: "eu-central" as GlobalRegionId,
    signalingState: "available" as RegionalServiceState,
    directoryState: "available" as RegionalServiceState,
    gameplayPath: "direct" as MultiplayerGameplayPath,
    turnRegionId: "eu-central" as GlobalRegionId,
    turnState: "available" as RegionalServiceState,
    recoveryKind: "ice-restart" as MultiplayerRecoveryKind,
    newTurnRegionId: "us-east" as GlobalRegionId,
    newTurnState: "available" as RegionalServiceState,
  });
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

  const service = (name: string, state: RegionalServiceState, needed: string, purpose: string) => [
    name,
    <Outcome key="state" good={state === "available"}>
      {serviceStates[state].toLowerCase()}
    </Outcome>,
    needed,
    <span key="purpose" className="whitespace-normal">
      {purpose}
    </span>,
  ];
  const needed = (dependency: "directory" | "signaling") =>
    result.requiredControlPlane.includes(dependency) ? "yes" : "no";

  return (
    <Experiment
      path="/global/failure/"
      note="The model shows which service each phase depends on. It says nothing about how often real services fail or how long a real reconnect takes."
      controls={
        <>
          <SelectControl
            label="Players are"
            value={settings.lifecycle}
            options={lifecycles}
            onChange={(lifecycle) => update({ lifecycle })}
          />
          <SelectControl
            label="Signaling region"
            value={settings.signalingRegionId}
            options={regionNames}
            onChange={(signalingRegionId) => update({ signalingRegionId })}
          />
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
          <SelectControl
            label="Game data goes"
            value={settings.gameplayPath}
            options={gamePaths}
            onChange={(gameplayPath) => update({ gameplayPath })}
          />
          <SelectControl
            label="Relay region"
            value={settings.turnRegionId}
            options={regionNames}
            disabled={!usesRelay}
            onChange={(turnRegionId) => update({ turnRegionId })}
          />
          <SelectControl
            label="Relay"
            value={settings.turnState}
            options={serviceStates}
            disabled={!usesRelay}
            onChange={(turnState) => update({ turnState })}
          />
          <SelectControl
            label="Reconnect by"
            value={recoveryKind}
            options={recoveryKinds}
            disabled={!recovering}
            disabledOptions={usesRelay ? [] : ["turn-reallocate"]}
            onChange={(kind) => update({ recoveryKind: kind })}
          />
          <SelectControl
            label="New relay region"
            value={settings.newTurnRegionId}
            options={regionNames}
            disabled={!movesRelay}
            onChange={(newTurnRegionId) => update({ newTurnRegionId })}
          />
          <SelectControl
            label="New relay"
            value={newTurnState}
            options={serviceStates}
            disabled={!movesRelay || sameRelay}
            onChange={(state) => update({ newTurnState: state })}
          />
        </>
      }
    >
      <p role="status" className="text-sm">
        <strong className="font-medium">
          {result.gameplayAvailable ? "The game runs." : "The game does not run."}
        </strong>{" "}
        <span className="text-muted-foreground">{result.explanation}</span>
      </p>
      <Readings
        items={[
          [`${lifecycles[settings.lifecycle]} works`, result.operationAvailable ? "yes" : "no"],
          ["Game data flows", result.gameplayAvailable ? "yes" : "no"],
          ["Needs signaling or directory", result.requiresControlPlane ? "yes" : "no"],
          ["Has to reconnect", result.recoveryRequired ? "yes" : "no"],
        ]}
      />
      <DataTable
        title="Services"
        columns={["Service", "State", "Needed now", "Purpose"]}
        rows={[
          service(
            "Room directory",
            settings.directoryState,
            needed("directory"),
            "Knows which region owns a room.",
          ),
          service(
            `Signaling in ${regionName(settings.signalingRegionId)}`,
            settings.signalingState,
            needed("signaling"),
            "Exchanges the messages that set up a connection.",
          ),
          ...(usesRelay
            ? [
                service(
                  `Relay in ${regionName(settings.turnRegionId)}`,
                  settings.turnState,
                  "yes",
                  "Carries the game data when players cannot reach each other.",
                ),
              ]
            : []),
          ...(movesRelay
            ? [
                service(
                  `New relay in ${regionName(settings.newTurnRegionId)}`,
                  newTurnState,
                  "yes",
                  "Takes over the game data.",
                ),
              ]
            : []),
        ]}
      />
      <DataTable
        title={`The directory elects a new leader: Frankfurt fails at 100 ms, the next leader starts at ${ms(directoryRecovery.failoverCompleteMs, 0)}`}
        columns={["Time", "Event", "Region", "Term", "Detail"]}
        rows={directoryRecovery.events.map((event) => [
          ms(event.atMs, 0),
          words(event.type),
          event.nodeId ? regionName(event.nodeId) : "all",
          event.term,
          <span key="detail" className="whitespace-normal">
            {event.detail}
          </span>,
        ])}
      />
    </Experiment>
  );
}
