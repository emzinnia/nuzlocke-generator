import { isChamps, isDead } from "./box.ts";
import { familyRoot } from "./evolutions.ts";
import { gameName } from "./games.ts";
import { encounterStep, guideLog, isCarriedDeath, journeyFor, splitForm, type Entry } from "./journey.ts";
import { classicRules } from "./rulesets.ts";
import type { Member, Run } from "./run.ts";
import { searchKey } from "./utils/pokemon.ts";

// Every place with an encounter, and what this run did there.
export type Area = {
  name: string;
  // Added by the player rather than listed in the game's guide.
  custom: boolean;
  hidden: boolean;
  // The only encounters here are gifts or trades.
  gift: boolean;
  state: "caught" | "missed" | "open";
  members: string[];
};
export const maxArea = 80;
const gifts = new Set(["Gift", "Trade", "Egg", "Fossil"]);
// Areas once listed under the wrong name, which older runs may still mention.
const unova = new Map([
  ["PWT", "Cold Storage"],
  ["Team Flare Secret HQ", "Unova (Roaming)"],
  ["Pinwheel Forest", "Pinwheel Forest (Outside)"],
].map(([from, to]) => [searchKey(from), searchKey(to)]));
const areaKey = (run: Run, name: string) => {
  const key = searchKey(name);
  return (!run.customGame?.definition && (run.game === "black" || run.game === "white") && unova.get(key)) || key;
};
const lines = (text?: string) => (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
const isGift = (run: Run, m: Member) => {
  const caught = run.journal?.find((e) => e.id === m.id && e.kind === "catch");
  return !!m.details?.gift || gifts.has(m.details?.method ?? "") || gifts.has(caught?.method ?? "");
};

// Pokémon carried over from another game, going by their Game of origin.
export function isVisitor(run: Run, m: Member) {
  return !!m.details?.origin && searchKey(m.details.origin) !== searchKey(gameName(run));
}
// Whether a Pokémon is only here from an earlier game: a Champ, or one that has fallen since.
export function carriedOver(run: Run, { exceptChamps = false } = {}) {
  const boxes = new Map(run.boxes.map((b) => [b.id, b]));
  return (m: Member) => {
    const box = m.slot ? undefined : boxes.get(m.box ?? "0");
    return !!box && ((!exceptChamps && isChamps(box)) || (isDead(box) && isVisitor(run, m)));
  };
}

// Build the family index once per roster. A carried death belongs to the
// previous run even when both runs use the same game. Older saves may only
// have a Dead box and the Pokémon's game of origin.
export function dupesClause(run: Run) {
  const rules = (run.rules ?? classicRules).enabled;
  if (!rules.includes("dupes")) return () => undefined;
  const past = carriedOver(run, { exceptChamps: rules.includes("dupeChamps") });
  const fallen = new Set(run.journal?.filter(isCarriedDeath).map((e) => e.id));
  const owned = new Map<string, string>();
  for (const m of run.members) {
    if (fallen.has(m.id) || past(m)) continue;
    owned.set(familyRoot(m.species, run), m.species);
  }
  return (encounter: string) => owned.get(familyRoot(splitForm(encounter).species, run));
}

export function caughtArea(run: Run, m: Member, caught?: Entry) {
  const step = m.details?.met || caught?.step;
  if (run.customGame?.definition || !step || (run.game !== "black" && run.game !== "white")) return step;
  if (searchKey(step) !== "pinwheelforest") return step;
  if (caught?.step.startsWith("Pinwheel Forest (")) return caught.step;
  return encounterStep(journeyFor(run), {
    step, species: caught?.species ?? m.species, method: caught?.method ?? m.details?.method,
    level: caught?.level ?? Number(m.details?.metLevel),
  });
}

// Catches count through the timeline or a Pokémon's Met at field. With gifts set aside, a gift leaves its area open.
export function areasFor(run: Run, { gifts: withGifts = true } = {}): Area[] {
  const journey = journeyFor(run);
  const { steps, encounters } = journey;
  const listed = steps.filter((step) => step !== "Starter" && Object.hasOwn(encounters, step));
  const hidden = new Set(lines(run.trainer?.hiddenAreas).map((name) => areaKey(run, name)));
  const names = new Map<string, { name: string; custom: boolean }>();
  for (const name of listed) names.set(searchKey(name), { name, custom: false });
  for (const name of lines(run.trainer?.areas))
    if (!names.has(areaKey(run, name))) names.set(searchKey(name), { name, custom: true });

  const found = new Map<string, Member[]>();
  const log = guideLog(journey, run.journal ?? []);
  const catches = new Map(log.filter((e) => e.kind === "catch").map((e) => [e.id, e]));
  for (const m of run.members) {
    // Visitors leave this game's areas alone.
    if (isVisitor(run, m)) continue;
    if (!withGifts && isGift(run, m)) continue;
    const place = caughtArea(run, m, catches.get(m.id));
    if (!place) continue;
    const key = areaKey(run, place);
    found.set(key, [...(found.get(key) ?? []), m]);
  }
  const missed = new Set(log.filter((e) => e.kind === "miss").map((e) => areaKey(run, e.step)));
  return [...names].map(([key, { name, custom }]) => {
    const all = found.get(key) ?? [];
    // One hidden from the image stands for an encounter that got away.
    const kept = all.filter((m) => !m.details?.hidden);
    const methods = custom ? [] : Object.keys(encounters[name]);
    return {
      name,
      custom,
      hidden: hidden.has(key),
      gift: methods.length > 0 && methods.every((method) => gifts.has(method)),
      // A later Met at value (for example a gift in a live party) must not
      // replace an explicit missed encounter in the journal.
      state: missed.has(key) ? "missed" : kept.length ? "caught" : all.length ? "missed" : "open",
      members: (kept.length ? kept : all).map((m) => m.id),
    };
  });
}
export function areaCounts(areas: Area[]) {
  const shown = areas.filter((a) => !a.hidden);
  const count = (state: Area["state"]) => shown.filter((a) => a.state === state).length;
  return { total: shown.length, caught: count("caught"), missed: count("missed"), open: count("open") };
}
// The text to store after hiding, showing, adding or removing one area.
export function withArea(run: Run, key: "areas" | "hiddenAreas", name: string, on: boolean) {
  const rest = lines(run.trainer?.[key]).filter((line) => areaKey(run, line) !== areaKey(run, name));
  return (on ? [...rest, name.trim()] : rest).join("\n");
}
