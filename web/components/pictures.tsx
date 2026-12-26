"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Fragment, type PointerEvent, type ReactNode, useState } from "react";

export type Tone = "primary" | "warning" | "destructive" | "muted" | "neutral";
export const toneClass: Record<Tone, string> = {
  primary: "bg-primary",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/60",
  neutral: "bg-foreground",
};
/** Every tone also has its own height and place, so the marks differ without their colour. */
const toneShape: Record<Tone, string> = {
  primary: "inset-y-0",
  warning: "bottom-0 top-1/3",
  muted: "bottom-0 top-2/3",
  neutral: "inset-y-[38%]",
  destructive: "top-0 bottom-2/3",
};

/** Something that lasts from one event to another, both included. */
export type Span = { from: number; to: number; label: string };

export function Legend({
  items,
}: {
  items: readonly (readonly [mark: ReactNode, text: string])[];
}) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map(([mark, text]) => (
        <li key={text} className="flex items-center gap-1.5">
          {mark}
          {text}
        </li>
      ))}
    </ul>
  );
}

/** A row of events in order of arrival. A tap, the arrow buttons or the slider pick one of them. */
export function Timeline(props: {
  label: string;
  /** What one event is, such as "Request". */
  noun: string;
  count: number;
  spans?: readonly Span[];
  /** The label under an event, usually its time. */
  tick?(index: number): string;
  height: string;
  start?: number;
  legend: ReactNode;
  mark(index: number): ReactNode;
  detail(index: number): string;
  children?(index: number): ReactNode;
}) {
  const last = props.count - 1;
  const [picked, setPicked] = useState(props.start ?? 0);
  const index = Math.min(picked, last);
  const pick = (next: number) => setPicked(Math.min(last, Math.max(0, next)));
  const pickAt = (event: PointerEvent<HTMLElement>) => {
    if (event.type === "pointermove" && event.pointerType !== "mouse" && event.buttons === 0)
      return;
    const box = event.currentTarget.getBoundingClientRect();
    pick(Math.floor(((event.clientX - box.left) / box.width) * props.count));
  };
  const place = (from: number, to: number) => ({
    left: `${(from / props.count) * 100}%`,
    width: `${((to - from + 1) / props.count) * 100}%`,
  });
  const spans = props.spans ?? [];
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => Math.round(share * last));

  return (
    <figure className="grid gap-2">
      <figcaption className="text-sm font-medium">{props.label}</figcaption>
      <div className="grid gap-1">
        {spans.map((span) => (
          <div key={span.label} className="relative h-5 text-xs">
            <span
              className="absolute inset-y-0 border-x border-t border-foreground/60"
              style={place(span.from, span.to)}
            />
            <span
              className="absolute inset-y-0 truncate px-1.5 leading-5"
              style={{ left: `${(span.from / props.count) * 100}%`, right: 0 }}
            >
              {span.label}
            </span>
          </div>
        ))}
        <div
          role="img"
          aria-label={`${props.label}${spans.map((span) => `. ${span.label}: ${props.noun.toLowerCase()} ${span.from + 1} to ${span.to + 1}`).join("")}`}
          className={`relative cursor-pointer touch-pan-y ${props.height}`}
          onPointerDown={pickAt}
          onPointerMove={pickAt}
        >
          {spans.map((span) => (
            <span
              key={span.label}
              className="absolute inset-y-0 border-x border-dashed border-foreground/40 bg-muted/60"
              style={place(span.from, span.to)}
            />
          ))}
          <div className="absolute inset-0 flex">
            {Array.from({ length: props.count }, (_, at) => (
              <span key={at} className="relative h-full min-w-0 flex-1 border-r border-transparent">
                {props.mark(at)}
              </span>
            ))}
          </div>
          <span
            className="pointer-events-none absolute -inset-y-1 min-w-1.5 border-x border-foreground sm:border-x-2"
            style={place(index, index)}
          />
        </div>
        {props.tick ? (
          <div
            aria-hidden="true"
            className="flex justify-between text-xs text-muted-foreground tabular-nums"
          >
            {ticks.map((at, position) => (
              <span key={position}>{props.tick?.(at)}</span>
            ))}
          </div>
        ) : null}
      </div>
      {props.legend}
      <div className="grid gap-2 rounded-md border bg-background px-3 py-2">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Previous ${props.noun.toLowerCase()}`}
            disabled={index === 0}
            onClick={() => pick(index - 1)}
          >
            <ChevronLeftIcon />
          </Button>
          <input
            type="range"
            className="h-10 min-w-0 flex-1 accent-primary"
            aria-label={`${props.noun} to look at`}
            aria-valuetext={props.detail(index)}
            min={0}
            max={last}
            value={index}
            onChange={(event) => pick(Number(event.currentTarget.value))}
          />
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Next ${props.noun.toLowerCase()}`}
            disabled={index === last}
            onClick={() => pick(index + 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
        <p className="min-h-10 text-sm tabular-nums">{props.detail(index)}</p>
        {props.children?.(index)}
      </div>
    </figure>
  );
}

/** One mark per event, in order. */
export function EventStrip(props: {
  label: string;
  noun: string;
  items: readonly { tone: Tone; title: string }[];
  legend: readonly (readonly [Tone, string])[];
  spans?: readonly Span[];
  tick?(index: number): string;
  /** The first event of this tone is picked at the start. */
  startAt?: Tone;
}) {
  const start = props.items.findIndex((item) => item.tone === props.startAt);
  return (
    <Timeline
      label={props.label}
      noun={props.noun}
      count={props.items.length}
      spans={props.spans}
      tick={props.tick ?? ((index) => String(index + 1))}
      start={Math.max(0, start)}
      height="h-10"
      mark={(index) => <ToneMark tone={props.items[index].tone} />}
      detail={(index) => props.items[index].title}
      legend={
        <Legend
          items={props.legend.map(([tone, text]) => [
            <span key="mark" aria-hidden="true" className="relative h-4 w-2">
              <ToneMark tone={tone} />
            </span>,
            text,
          ])}
        />
      }
    />
  );
}

function ToneMark({ tone }: { tone: Tone }) {
  return (
    <span className={`absolute inset-x-0 rounded-[1px] ${toneShape[tone]} ${toneClass[tone]}`} />
  );
}

/** Parts of a duration, one after the other. The list names them, so narrow parts stay readable. */
export function Phases(props: {
  label: string;
  items: readonly { label: string; ms: number; tone: Tone }[];
}) {
  const total = props.items.reduce((sum, item) => sum + item.ms, 0);
  return (
    <div className="grid gap-2 text-xs">
      <div aria-hidden="true" className="flex h-6 gap-px">
        {props.items.map((item, index) =>
          item.ms > 0 ? (
            <span
              key={item.label}
              className="relative min-w-px"
              style={{ flexGrow: item.ms, flexBasis: 0 }}
            >
              <span className={`absolute inset-x-0 bottom-0 h-1.5 ${toneClass[item.tone]}`} />
              {item.ms / total > 0.06 ? (
                <span className="font-medium tabular-nums">{index + 1}</span>
              ) : null}
            </span>
          ) : null,
        )}
      </div>
      <ol aria-label={props.label} className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        {props.items.map((item, index) => (
          <li key={item.label} className="flex items-center gap-1.5 tabular-nums">
            <span aria-hidden="true" className={`size-2 rounded-full ${toneClass[item.tone]}`} />
            {index + 1}. {item.label}, {item.ms.toFixed(0)} ms
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One horizontal bar whose length is comparable with its siblings. */
export function Bar({ value, max, tone = "primary" }: { value: number; max: number; tone?: Tone }) {
  return (
    <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-muted">
      <span
        className={`block h-full rounded-full ${toneClass[tone]}`}
        style={{ width: `${Math.min(100, (value / Math.max(max, 1e-9)) * 100)}%` }}
      />
    </span>
  );
}

/** Named bars with their values, for example the load of each server. */
export function BarList(props: {
  label: string;
  max: number;
  items: readonly { name: string; value: number; text: string; note?: string; tone?: Tone }[];
}) {
  return (
    <ul aria-label={props.label} className="grid gap-3 text-sm">
      {props.items.map((item) => (
        <li key={item.name} className="grid gap-1">
          <span className="flex flex-wrap justify-between gap-x-3">
            <span>
              <span className="font-medium">{item.name}</span>
              {item.note ? <span className="ml-2 text-destructive">{item.note}</span> : null}
            </span>
            <span className="text-muted-foreground tabular-nums">{item.text}</span>
          </span>
          <Bar value={item.value} max={props.max} tone={item.tone} />
        </li>
      ))}
    </ul>
  );
}

/** Stations of a request or a recovery, in order. */
export function Route(props: {
  label: string;
  items: readonly { title: string; value: string; detail?: string }[];
}) {
  return (
    <ol
      aria-label={props.label}
      className="flex flex-col text-sm sm:flex-row sm:items-stretch sm:gap-2"
    >
      {props.items.map((item, index) => (
        <Fragment key={item.title}>
          {index > 0 ? (
            <li
              aria-hidden="true"
              className="rotate-90 self-center leading-4 text-muted-foreground sm:rotate-0"
            >
              →
            </li>
          ) : null}
          <li className="grid min-w-0 flex-1 grid-cols-[auto_1fr] content-start gap-x-3 rounded-md border bg-background px-3 py-1.5 max-sm:text-right sm:grid-cols-1 sm:gap-y-0.5 sm:py-2">
            <span className="text-left text-muted-foreground">{item.title}</span>
            <strong className="font-medium tabular-nums">{item.value}</strong>
            {item.detail ? (
              <span className="text-xs text-muted-foreground max-sm:col-span-2">{item.detail}</span>
            ) : null}
          </li>
        </Fragment>
      ))}
    </ol>
  );
}
