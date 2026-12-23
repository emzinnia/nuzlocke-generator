// What each person shows others while they're on a run: a chosen Pokémon and
// name, and a rough pointer position. Shared by the page and the server. None
// of it is saved with the run.

export type Identity = { name: string; icon: string; shiny: boolean };
// A pointer is placed relative to named parts of the page, most specific first,
// so it lands in about the same place on a screen with a different layout.
export type Spot = [region: string, x: number, y: number];
export type Cursor = { run: string; at: Spot[] };

export const maxPersonName = 24;
export const regions = [
  "stage",
  "picker",
  "profile",
  "roster-actions",
  "editor-tabs",
  "style-panel",
  "trainer-panel",
  "game-panel",
  "roster-panel",
  "details",
  "result",
  "timeline",
  "header",
] as const;

const plain = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
// Letters, digits, spaces and the punctuation in Pokémon names.
const speciesPattern = /^[\p{L}\p{N}][\p{L}\p{N} .'’:♀♂-]{0,39}$/u;

export function readIdentity(value: unknown): Identity | undefined {
  if (!plain(value) || Object.keys(value).some((k) => !["name", "icon", "shiny"].includes(k)))
    return;
  const { name, icon, shiny } = value;
  if (typeof name !== "string" || typeof icon !== "string" || typeof shiny !== "boolean") return;
  const trimmed = name.normalize().trim().replace(/\s+/g, " ");
  if (trimmed.length > maxPersonName || /\p{Cc}|\p{Cf}/u.test(trimmed)) return;
  if (!speciesPattern.test(icon)) return;
  return { name: trimmed, icon, shiny };
}

export function readCursor(value: unknown): Cursor | undefined {
  if (!plain(value) || Object.keys(value).some((k) => !["run", "at"].includes(k))) return;
  const { run, at } = value;
  if (typeof run !== "string" || run.length > 64 || !Array.isArray(at)) return;
  if (!at.length || at.length > 3) return;
  const spots: Spot[] = [];
  for (const spot of at) {
    if (!Array.isArray(spot) || spot.length !== 3) return;
    const [region, x, y] = spot;
    if (!(regions as readonly unknown[]).includes(region)) return;
    if (![x, y].every((n) => typeof n === "number" && Number.isFinite(n) && n >= -0.5 && n <= 1.5))
      return;
    spots.push([region, Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4]);
  }
  return { run, at: spots };
}
