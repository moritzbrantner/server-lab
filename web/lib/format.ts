export function ms(value: number | null, digits = 1): string {
  return value === null ? "none" : `${value.toFixed(digits)} ms`;
}

export function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

/** `plural(1, "room")` is "1 room", `plural(3, "room")` is "3 rooms". */
export function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** Turns identifiers such as `write-timeout` into words. */
export function words(value: string): string {
  return value.replaceAll("-", " ");
}
