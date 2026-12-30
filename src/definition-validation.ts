import { ApiError } from "./api-input.ts";
import { searchKey } from "./utils/pokemon.ts";

// Definitions are small data files. No code, images, URLs, scriptable effects or arbitrary fields.
export const maxDefinitionBytes = 1024 * 1024;
export function expect(ok: unknown, message: string): asserts ok {
  if (!ok) throw new ApiError(message, 422);
}

export function fields(value: unknown, where: string, names: string[]): asserts value is Record<string, unknown> {
  expect(value && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value)), where + " must be an object.");
  for (const key of Object.keys(value))
    expect(names.includes(key), where + " has an unknown field “" + key.slice(0, 48) + "”.");
}

export function list(value: unknown, where: string, max: number, min = 1): asserts value is unknown[] {
  expect(Array.isArray(value) && value.length >= min && value.length <= max &&
    Object.keys(value).length === value.length, where + " needs " + min + " to " + max + " entries.");
}

export function within(value: unknown, where: string, min: number, max: number): asserts value is number {
  expect(typeof value === "number" && Number.isInteger(value) && value >= min && value <= max,
    where + " must be a whole number from " + min + " to " + max + ".");
}

// Names also become keys in encounter tables, battle lookups and search results.
const reserved = new Set([...Object.getOwnPropertyNames(Object.prototype), "prototype"].map(searchKey));
export function label(value: unknown, where: string, max = 32): asserts value is string {
  expect(typeof value === "string" && value && value.length <= max && value === value.trim() &&
    !/[\p{Cc}\p{Cs}\p{Cf}<>\\]|:\/\/|\.\.\//u.test(value),
    "Check " + where + ". Use plain text up to " + max + " characters.");
  const key = searchKey(value);
  expect(key && !reserved.has(key), "Choose another name for " + where + ".");
}

export function unique(seen: Set<string>, key: string, where: string) {
  expect(!seen.has(key), "Duplicate " + where + ".");
  seen.add(key);
}

export function labels(value: unknown, where: string, max: number, min = 1): asserts value is string[] {
  list(value, where, max, min);
  const seen = new Set<string>();
  for (const name of value) {
    label(name, where);
    unique(seen, searchKey(name), where + " entry “" + name + "”");
  }
}

export function byteSize(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value)).length;
  expect(bytes <= maxDefinitionBytes, "Game definitions can contain up to 1 MiB of data.");
  return bytes;
}
