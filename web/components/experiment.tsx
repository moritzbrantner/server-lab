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
import { ChevronRightIcon, RotateCcwIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { type PagePath, pageInfo } from "@/lib/pages";

import { NumericControl } from "./numeric-control";

export function PageHeading({ path }: { path: PagePath }) {
  const { title, question, summary } = pageInfo(path);
  return (
    <header className="grid gap-1">
      <PageTitle>{title}</PageTitle>
      <p className="text-lg font-medium text-balance">{question}</p>
      <PageDescription>{summary}</PageDescription>
    </header>
  );
}

export function Experiment(props: {
  path: PagePath;
  /** Examples and the reset button. They stay above the result, also on a phone. */
  presets?: ReactNode;
  controls: ReactNode;
  /** What the current settings lead to, in one or two sentences. */
  result: ReactNode;
  /** The picture. */
  children: ReactNode;
  /** Every number and table behind the picture. */
  details?: ReactNode;
  /** What the model leaves out. */
  note: ReactNode;
}) {
  return (
    <article className="grid gap-4">
      <PageHeading path={props.path} />
      {props.presets}
      <div className="grid items-start gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
        <Surface aria-label="Settings" className="overflow-visible">
          <SurfaceContent className="grid gap-4 max-lg:[&_:is(input,select,button,summary)]:scroll-mb-40">
            <h2 className="text-base font-medium">Settings</h2>
            {props.controls}
            {/* On a phone the result is off the screen while a setting changes. */}
            <div
              aria-hidden="true"
              className="sticky bottom-0 z-10 -mx-4 border-t bg-background px-4 py-3 text-sm lg:hidden [&_strong]:font-semibold"
            >
              {props.result}
            </div>
          </SurfaceContent>
        </Surface>
        <Surface aria-label="Result" className="order-first min-w-0 lg:order-none">
          <SurfaceContent className="grid gap-6">
            <p role="status" className="text-base leading-7 text-pretty [&_strong]:font-semibold">
              {props.result}
            </p>
            {props.children}
            {props.details ? <More title="All numbers">{props.details}</More> : null}
          </SurfaceContent>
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

const matches = <Settings extends object>(settings: Settings, wanted: Partial<Settings>) =>
  (Object.keys(wanted) as (keyof Settings)[]).every((key) =>
    typeof wanted[key] === "object"
      ? JSON.stringify(settings[key]) === JSON.stringify(wanted[key])
      : settings[key] === wanted[key],
  );

/** Buttons that set several settings at once, and the way back to the start. */
export function Presets<Settings extends object>(props: {
  initial: Settings;
  settings: Settings;
  update(change: Partial<Settings>): void;
  items?: readonly (readonly [string, Partial<Settings>])[];
}) {
  const items = props.items ?? [];
  const active = items.find(([, wanted]) => matches(props.settings, wanted))?.[0];
  const [last, setLast] = useState(active);
  const changed = !matches(props.settings, props.initial);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {items.length > 0 ? (
        <div role="group" aria-label="Examples" className="flex flex-wrap gap-2">
          {items.map(([label, wanted]) => (
            <Button
              key={label}
              size="sm"
              variant={label === active ? "default" : "outline"}
              aria-pressed={label === active}
              onClick={() => {
                setLast(label);
                props.update(wanted);
              }}
            >
              {label}
            </Button>
          ))}
        </div>
      ) : null}
      <Button
        size="sm"
        variant="ghost"
        disabled={!changed}
        onClick={() => {
          setLast(items.find(([, wanted]) => matches(props.initial, wanted))?.[0]);
          props.update(props.initial);
        }}
      >
        <RotateCcwIcon />
        Reset
      </Button>
      {items.length > 0 && !active ? (
        <span className="text-sm text-muted-foreground">
          {last ? `${last}, with your changes` : "Your own settings"}
        </span>
      ) : null}
    </div>
  );
}

export function SettingGroup(props: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid min-w-0 gap-4 border-t pt-3">
      <legend className="float-left w-full text-sm font-medium text-muted-foreground">
        {props.title}
      </legend>
      {props.children}
    </fieldset>
  );
}

/** Closed until someone wants it. */
export function More(props: { title: string; children: ReactNode }) {
  return (
    <details className="group min-w-0 border-t">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        {props.title}
      </summary>
      <div className="grid min-w-0 gap-6 pt-2">{props.children}</div>
    </details>
  );
}

type NumberKey<Settings> = {
  [Key in keyof Settings]: Settings[Key] extends number ? Key : never;
}[keyof Settings];

export type NumberField<Settings> = {
  key: NumberKey<Settings>;
  label: string;
  hint?: string;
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
  return (
    <NumericControl
      label="Seed"
      hint="Another number gives other random delays."
      integer
      min={0}
      max={4294967295}
      {...props}
    />
  );
}

export function SelectControl<Value extends string>(props: {
  label: string;
  value: Value;
  options: Record<Value, string>;
  /** What each option means. The text of the chosen one is shown. */
  hints?: Record<Value, string>;
  disabled?: boolean;
  disabledOptions?: readonly Value[];
  onChange(value: Value): void;
}) {
  const hintId = useId();
  return (
    <div className="grid gap-1">
      <label className="grid gap-1 text-sm">
        {props.label}
        <NativeSelect
          className="w-full"
          value={props.value}
          disabled={props.disabled}
          aria-describedby={props.hints ? hintId : undefined}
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
      {props.hints ? (
        <p id={hintId} className="text-xs text-muted-foreground">
          {props.hints[props.value]}
        </p>
      ) : null}
    </div>
  );
}

export function SwitchControl(props: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange(checked: boolean): void;
}) {
  const id = useId();
  return (
    <div className="grid text-sm">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="flex min-h-10 flex-1 cursor-pointer items-center">
          {props.label}
        </label>
        <Switch
          id={id}
          checked={props.checked}
          disabled={props.disabled}
          aria-describedby={props.hint ? `${id}-hint` : undefined}
          onCheckedChange={props.onChange}
        />
      </div>
      {props.hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {props.hint}
        </p>
      ) : null}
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
