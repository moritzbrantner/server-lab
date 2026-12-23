"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { ArrowDownIcon, ArrowUpIcon, Trash2Icon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import {
  type RegionView,
  TwoRegionList,
  type TwoRegionView,
  loadTwoRegionList,
  readTwoRegionView,
} from "@/lib/two-region-list";

import {
  Experiment,
  Findings,
  Presets,
  Readings,
  SelectControl,
  SwitchControl,
} from "./experiment";

type Rule = "leader" | "every-region";
const rules: Record<Rule, string> = {
  leader: "Only Frankfurt",
  "every-region": "Both regions",
};
const regionNames = ["Frankfurt", "Virginia"] as const;

export function TwoWritersExperiment() {
  const list = useRef<TwoRegionList>(null);
  const [rule, setRule] = useState<Rule>("every-region");
  const [view, setView] = useState<TwoRegionView>();
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string>();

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
      (cause: unknown) => live && setError(`The Rust module did not load: ${String(cause)}`),
    );
    return () => {
      live = false;
      list.current?.free();
      list.current = null;
    };
  }, []);

  const unsent = view?.regions.reduce((sum, region) => sum + region.unsent, 0) ?? 0;
  const state = !view
    ? (error ?? "Loading the Rust module")
    : view.sameState
      ? "Both regions show the same list."
      : `The lists differ. ${unsent} ${unsent === 1 ? "edit is" : "edits are"} waiting for the link.`;

  return (
    <Experiment
      path="/replication/two-writers/"
      note="The list and its merge rules are the movable list from CRDT Lab, running here as WebAssembly. When both regions move the same item, both agree on one of the two positions. The other move is lost, although it was confirmed."
      controls={
        <>
          <SelectControl
            label="Who accepts edits"
            value={rule}
            options={rules}
            disabled={!view}
            onChange={start}
          />
          <SwitchControl
            label="Link between the regions"
            checked={view?.connected ?? true}
            disabled={!view}
            onChange={(connected) => {
              setMessage("");
              change((current) => current.set_connected(connected));
            }}
          />
          <Presets
            disabled={!view}
            items={[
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
              ["Start again", () => start(rule)],
            ]}
          />
        </>
      }
    >
      <p role="status" data-same-state={view?.sameState} className="text-sm">
        {state} {message}
      </p>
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
      <Findings
        items={
          rule === "leader"
            ? [
                ["One leader", "There is one order of edits, so nothing has to be merged."],
                [
                  "The price",
                  "While the link is cut, Virginia can read its old list but not change it.",
                ],
              ]
            : [
                ["Both regions", "Each region confirms edits at once, also while the link is cut."],
                [
                  "The price",
                  "The lists differ until the link returns, and one of two conflicting edits loses.",
                ],
              ]
        }
      />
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
