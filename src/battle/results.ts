// A move can have one damage roll, land a critical hit and trigger its extra effect.
// A miss or a Pokémon unable to move stands alone.
export const triStatuses = ["par", "frz", "brn"] as const;
export type TriStatus = (typeof triStatuses)[number];
export const results = ["low", "average", "high", "crit", "miss", "works", "stopped", ...triStatuses] as const;
export type Result = (typeof results)[number];
export const isTriStatus = (value: Result): value is TriStatus => triStatuses.some((s) => s === value);
export const isRoll = (value: Result) => value === "low" || value === "average" || value === "high";
export const exclusive = (value: Result) => value === "miss" || value === "stopped";

export function compatible(values: Result[]) {
  if (values.length <= 1) return values.length === 1;
  if (values.some(exclusive) || values.filter(isRoll).length > 1) return false;
  if (values.filter((r) => r === "works" || isTriStatus(r)).length > 1) return false;
  return new Set(values).size === values.length;
}

// Single results are also the format of older plans.
export function resultsOf(result?: Result | Result[]): Result[] {
  return Array.isArray(result) ? result : result ? [result] : [];
}
