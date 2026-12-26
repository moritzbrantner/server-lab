"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { ArrowDownIcon, ArrowUpIcon, RotateCcwIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  type RegionView,
  TwoRegionList,
  type TwoRegionView,
  loadTwoRegionList,
  readTwoRegionView,
} from "@/lib/two-region-list";

import { Experiment, Readings, SelectControl, SwitchControl } from "./experiment";

type Rule = "leader" | "every-region";
const rules: Record<Rule, string> = {
  leader: "Only Frankfurt",
  "every-region": "Both regions",
};
const ruleHints: Record<Rule, string> = {
  leader:
    "There is one order of edits, so nothing has to be merged. While the link is cut, Virginia can read its old list but not change it.",
  "every-region":
    "Each region confirms edits at once, also while the link is cut. The lists differ until it returns, and one of two conflicting edits loses.",
};
const regionNames = ["Frankfurt", "Virginia"] as const;

export function TwoWritersExperiment() {
  const list = useRef<TwoRegionList>(null);
  const [rule, setRule] = useState<Rule>("every-region");
  const [view, setView] = useState<TwoRegionView>();
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const start = (nextRule: Rule) => {
    list.current?.free();
    list.current = new TwoRegionList(nextRule === "every-region");
    setRule(nextRule);
    setMessage("");
    setView(readTwoRegionView(list.current));
  };
  const change = (action: (current: TwoRegionList) => void) => {
    if (!list.current) return;
    action(list.current);
    setView(readTwoRegionView(list.current));
  };
  const write = (region: number, action: (current: TwoRegionList) => boolean) =>
    change((current) =>
      setMessage(
        action(current)
          ? ""
          : `${regionNames[region]} cannot reach the leader. The edit was rejected.`,
      ),
    );

  useEffect(() => {
    let live = true;
    loadTwoRegionList().then(
      () => live && start("every-region"),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
      list.current?.free();
      list.current = null;
    };
  }, [attempt]);

  const unsent = view?.regions.reduce((sum, region) => sum + region.unsent, 0) ?? 0;
  const state = !view
    ? failed
      ? "The list could not be loaded. Check the connection and try again."
      : "Loading the list"
    : view.sameState
      ? "Both regions show the same list."
      : `The lists differ. ${unsent} ${unsent === 1 ? "edit is" : "edits are"} waiting for the link.`;

  const examples: readonly (readonly [string, () => void])[] = [
    [
      "Same item moved",
      () => {
        start(rule);
        change((current) => current.set_connected(false));
        write(0, (current) => current.move_item(0, "Forest", 0));
        write(1, (current) => current.move_item(1, "Forest", 3));
      },
    ],
    [
      "Moved and removed",
      () => {
        start(rule);
        change((current) => current.set_connected(false));
        write(0, (current) => current.move_item(0, "Castle", 0));
        write(1, (current) => current.remove_item(1, "Castle"));
      },
    ],
  ];

  return (
    <Experiment
      path="/replication/two-writers/"
      note="The list and its merge rules are the movable list from CRDT Lab, running here as WebAssembly. When both regions move the same item, both agree on one of the two positions. The other move is lost, although it was confirmed."
      presets={
        <div role="group" aria-label="Examples" className="flex flex-wrap gap-2">
          {examples.map(([label, apply]) => (
            <Button key={label} size="sm" variant="outline" disabled={!view} onClick={apply}>
              {label}
            </Button>
          ))}
          <Button size="sm" variant="ghost" disabled={!view} onClick={() => start(rule)}>
            <RotateCcwIcon />
            Start again
          </Button>
        </div>
      }
      result={
        <span data-same-state={view?.sameState}>
          {state} {message}
        </span>
      }
      controls={
        <>
          <SwitchControl
            label="Link between the regions"
            hint="Without it, each region keeps its edits until the link returns."
            checked={view?.connected ?? true}
            disabled={!view}
            onChange={(connected) => {
              setMessage("");
              change((current) => current.set_connected(connected));
            }}
          />
          <SelectControl
            label="Who accepts edits"
            value={rule}
            options={rules}
            hints={ruleHints}
            disabled={!view}
            onChange={start}
          />
        </>
      }
    >
      {failed ? (
        <Button
          variant="outline"
          className="justify-self-start"
          onClick={() => {
            setFailed(false);
            setAttempt((count) => count + 1);
          }}
        >
          Try again
        </Button>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {regionNames.map((name, region) => (
            <RegionList
              key={name}
              name={name}
              view={view?.regions[region]}
              onMove={(item, index) =>
                write(region, (current) => current.move_item(region, item, index))
              }
              onRemove={(item) => write(region, (current) => current.remove_item(region, item))}
            />
          ))}
        </div>
      )}
    </Experiment>
  );
}

function RegionList(props: {
  name: string;
  view: RegionView | undefined;
  onMove(item: string, index: number): void;
  onRemove(item: string): void;
}) {
  const items = props.view?.items.items ?? [];
  return (
    <section aria-label={props.name} className="grid content-start gap-3">
      <h2 className="font-medium">{props.name}</h2>
      <ol className="grid min-h-48 content-start gap-2">
        {items.map((item, index) => (
          <li
            key={item.id}
            className="flex items-center gap-1 rounded-md border bg-background pl-3"
          >
            <span className="flex-1 text-sm">{item.value}</span>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Move ${item.value} up in ${props.name}`}
              disabled={index === 0}
              onClick={() => props.onMove(item.id, index - 1)}
            >
              <ArrowUpIcon />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Move ${item.value} down in ${props.name}`}
              disabled={index === items.length - 1}
              onClick={() => props.onMove(item.id, index + 1)}
            >
              <ArrowDownIcon />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={`Remove ${item.value} in ${props.name}`}
              onClick={() => props.onRemove(item.id)}
            >
              <Trash2Icon />
            </Button>
          </li>
        ))}
      </ol>
      <Readings
        items={[
          ["Accepted", props.view?.accepted ?? 0],
          ["Rejected", props.view?.rejected ?? 0],
        ]}
      />
    </section>
  );
}
