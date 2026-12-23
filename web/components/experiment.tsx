"use client";

import { Button } from "@moritzbrantner/ui/components/stable/button";
import {
  NativeSelect,
  NativeSelectOption,
} from "@moritzbrantner/ui/components/stable/native-select";
import { Switch } from "@moritzbrantner/ui/components/stable/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@moritzbrantner/ui/components/stable/table";
import { PageDescription, PageTitle, Surface, SurfaceContent } from "@moritzbrantner/ui/shell";
import { Fragment, type ReactNode, useId, useState } from "react";

import { type PagePath, pageInfo } from "@/lib/pages";

import { NumericControl } from "./numeric-control";

export function PageHeading({ path }: { path: PagePath }) {
  const { title, summary } = pageInfo(path);
  return (
    <header className="grid gap-1">
      <PageTitle>{title}</PageTitle>
      <PageDescription>{summary}</PageDescription>
    </header>
  );
}

export function Experiment(props: {
  path: PagePath;
  controls: ReactNode;
  children: ReactNode;
  /** What the model leaves out. */
  note: ReactNode;
}) {
  return (
    <article className="grid gap-4">
      <PageHeading path={props.path} />
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Surface aria-label="Controls">
          <SurfaceContent className="grid gap-4">{props.controls}</SurfaceContent>
        </Surface>
        <Surface aria-label="Result" className="order-first min-w-0 lg:order-none">
          <SurfaceContent className="grid gap-6">{props.children}</SurfaceContent>
        </Surface>
      </div>
      <p className="max-w-3xl text-sm leading-6 text-muted-foreground">{props.note}</p>
    </article>
  );
}

/** Settings of one experiment. `update` changes some of them at once. */
export function useSettings<Settings extends object>(initial: Settings) {
  const [settings, setSettings] = useState(initial);
  const update = (change: Partial<Settings>) =>
    setSettings((current) => ({ ...current, ...change }));
  return [settings, update] as const;
}

type NumberKey<Settings> = {
  [Key in keyof Settings]: Settings[Key] extends number ? Key : never;
}[keyof Settings];

export type NumberField<Settings> = {
  key: NumberKey<Settings>;
  label: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
};

/** Whole-number settings, each with a slider and an exact field. */
export function Numbers<Settings extends object>(props: {
  settings: Settings;
  update(change: Partial<Settings>): void;
  fields: readonly NumberField<Settings>[];
}) {
  return props.fields.map(({ key, ...field }) => (
    <NumericControl
      key={field.label}
      {...field}
      integer
      slider
      value={props.settings[key] as number}
      onCommit={(value) => props.update({ [key]: value } as Partial<Settings>)}
    />
  ));
}

/** Seed of the random numbers in a model. */
export function SeedControl(props: { value: number; onCommit(seed: number): void }) {
  return <NumericControl label="Seed" integer min={0} max={4294967295} {...props} />;
}

export function Presets(props: {
  items: readonly (readonly [string, () => void])[];
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Examples" className="grid grid-cols-2 gap-2">
      {props.items.map(([label, apply]) => (
        <Button key={label} size="sm" variant="outline" disabled={props.disabled} onClick={apply}>
          {label}
        </Button>
      ))}
    </div>
  );
}

export function SelectControl<Value extends string>(props: {
  label: string;
  value: Value;
  options: Record<Value, string>;
  disabled?: boolean;
  disabledOptions?: readonly Value[];
  onChange(value: Value): void;
}) {
  return (
    <label className="grid gap-1 text-sm">
      {props.label}
      <NativeSelect
        className="w-full"
        value={props.value}
        disabled={props.disabled}
        onChange={(event) => props.onChange(event.currentTarget.value as Value)}
      >
        {(Object.entries(props.options) as [Value, string][]).map(([value, label]) => (
          <NativeSelectOption
            key={value}
            value={value}
            disabled={props.disabledOptions?.includes(value)}
          >
            {label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </label>
  );
}

export function SwitchControl(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <label htmlFor={id}>{props.label}</label>
      <Switch
        id={id}
        checked={props.checked}
        disabled={props.disabled}
        onCheckedChange={props.onChange}
      />
    </div>
  );
}

export function Readings({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-baseline justify-between gap-3 border-b py-1">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="text-right font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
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
      className="flex flex-col gap-1 text-sm sm:flex-row sm:items-stretch sm:gap-2"
    >
      {props.items.map((item, index) => (
        <Fragment key={item.title}>
          {index > 0 ? (
            <li
              aria-hidden="true"
              className="rotate-90 self-center text-muted-foreground sm:rotate-0"
            >
              →
            </li>
          ) : null}
          <li className="grid min-w-0 flex-1 content-start gap-0.5 rounded-md border bg-background px-3 py-2">
            <span className="text-muted-foreground">{item.title}</span>
            <strong className="font-medium tabular-nums">{item.value}</strong>
            {item.detail ? (
              <span className="text-xs text-muted-foreground">{item.detail}</span>
            ) : null}
          </li>
        </Fragment>
      ))}
    </ol>
  );
}

/** What the current run shows, one short statement per term. */
export function Findings({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="grid gap-x-8 gap-y-4 text-sm leading-6 sm:grid-cols-2">
      {items.map(([term, text]) => (
        <div key={term}>
          <dt className="font-medium">{term}</dt>
          <dd className="text-muted-foreground">{text}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="grid min-w-0 gap-2">
      <h2 className="text-sm font-medium">{props.title}</h2>
      {props.children}
    </section>
  );
}

export function DataTable(props: {
  title: string;
  columns: readonly string[];
  /** The first cell of a row names it. */
  rows: readonly (readonly ReactNode[])[];
}) {
  return (
    <Section title={props.title}>
      <Table aria-label={props.title}>
        <TableHeader>
          <TableRow>
            {props.columns.map((column) => (
              <TableHead key={column}>{column}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              {row.map((cell, index) => (
                <TableCell key={index} className="tabular-nums">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

export function Outcome({ good, children }: { good: boolean; children: ReactNode }) {
  return (
    <span className={good ? "text-foreground" : "font-medium text-destructive"}>{children}</span>
  );
}

export type Tone = "primary" | "warning" | "destructive" | "muted";
const toneClass: Record<Tone, string> = {
  primary: "bg-primary",
  warning: "bg-warning",
  destructive: "bg-destructive",
  muted: "bg-muted-foreground/40",
};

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

/** One coloured cell per event, in order. */
export function EventStrip(props: {
  label: string;
  items: readonly { tone: Tone; title: string }[];
  legend: readonly (readonly [Tone, string])[];
}) {
  return (
    <figure className="grid gap-2">
      <figcaption className="text-sm font-medium">{props.label}</figcaption>
      <div role="img" aria-label={props.label} className="flex h-8 gap-px">
        {props.items.map((item, index) => (
          <span
            key={index}
            title={item.title}
            className={`min-w-0 flex-1 rounded-xs ${toneClass[item.tone]}`}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {props.legend.map(([tone, label]) => (
          <li key={label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className={`size-2.5 rounded-sm ${toneClass[tone]}`} />
            {label}
          </li>
        ))}
      </ul>
    </figure>
  );
}
