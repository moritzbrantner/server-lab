"use client";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@moritzbrantner/ui/components/stable/input-group";
import { type KeyboardEvent, useId, useState } from "react";

export type NumericBounds = { min: number; max: number; integer?: boolean };

export type NumericDraftResolution =
  | { status: "commit"; value: number }
  | { status: "revert"; value: number; reason: "empty" | "invalid" | "out-of-range" };

// One draft policy for every experiment parameter: an exact, finite, in-range number commits as
// typed (no step quantization); anything else reverts to the current value instead of being coerced.
export function resolveNumericDraft(
  draft: string,
  { min, max, integer = false }: NumericBounds,
  current: number,
): NumericDraftResolution {
  const trimmed = draft.trim();
  if (trimmed === "") {
    return { status: "revert", value: current, reason: "empty" };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || (integer && !Number.isInteger(parsed))) {
    return { status: "revert", value: current, reason: "invalid" };
  }
  if (parsed < min || parsed > max) {
    return { status: "revert", value: current, reason: "out-of-range" };
  }
  return { status: "commit", value: parsed };
}

export function NumericControl({
  label,
  hint,
  value,
  min,
  max,
  step = 1,
  unit,
  slider = false,
  disabled = false,
  integer = false,
  onCommit,
}: {
  label: string;
  /** What the setting means, in a few words. */
  hint?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  slider?: boolean;
  disabled?: boolean;
  /** For counts: a fraction reverts instead of reaching the model. */
  integer?: boolean;
  onCommit: (value: number) => void;
}) {
  // `null` means "not editing": the input shows the authoritative value, so external changes
  // (the slider, dependent bounds, resets) are reflected immediately.
  const [draft, setDraft] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const unitId = useId();
  const hintId = useId();

  const commitDraft = (text: string) => {
    const resolution = resolveNumericDraft(text, { min, max, integer }, value);
    setDraft(null);
    setRefused(
      resolution.status === "revert" && resolution.reason !== "empty" ? text.trim() : null,
    );
    if (resolution.status === "commit" && resolution.value !== value) {
      onCommit(resolution.value);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      commitDraft(event.currentTarget.value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      setDraft(null);
    }
  };

  return (
    <div className="grid gap-1">
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm">{label}</span>
        <InputGroup className="w-32 shrink-0 pointer-coarse:h-11">
          <InputGroupInput
            type="number"
            inputMode={integer ? "numeric" : "decimal"}
            enterKeyHint="done"
            className="text-right tabular-nums"
            min={min}
            max={max}
            step="any"
            disabled={disabled}
            value={draft ?? String(value)}
            aria-describedby={unit ? `${unitId} ${hintId}` : hintId}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              setRefused(null);
              setDraft(event.currentTarget.value);
            }}
            onBlur={(event) => {
              if (draft !== null) {
                commitDraft(event.currentTarget.value);
              }
            }}
            onKeyDown={handleKeyDown}
          />
          {unit ? (
            <InputGroupAddon align="inline-end">
              <InputGroupText id={unitId}>{unit}</InputGroupText>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      </label>
      {slider ? (
        <input
          type="range"
          className="h-6 w-full accent-primary pointer-coarse:h-10"
          aria-label={`${label}, coarse`}
          min={min}
          max={max}
          step={step}
          disabled={disabled}
          value={value}
          onChange={(event) => {
            setDraft(null);
            setRefused(null);
            onCommit(Number(event.currentTarget.value));
          }}
        />
      ) : null}
      <p
        id={hintId}
        aria-live="polite"
        className={`text-xs ${refused === null ? "text-muted-foreground" : "text-destructive"}`}
      >
        {refused === null
          ? `${hint ? `${hint} ` : ""}${min} to ${max}${unit === "%" ? "%" : ""}`
          : `${refused} is not ${integer ? "a whole number " : ""}from ${min} to ${max}. Still ${value}.`}
      </p>
    </div>
  );
}
