export function ms(value: number | null, digits = 1): string {
  return value === null ? "none" : `${value.toFixed(digits)} ms`;
}

export function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

/** Turns identifiers such as `write-timeout` into words. */
export function words(value: string): string {
  return value.replaceAll("-", " ");
}
