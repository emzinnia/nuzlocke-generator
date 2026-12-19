import names from "../reference/pokemon.json";
import forms from "../reference/forms.json";
import movesByType from "../reference/movesByType.json";
import abilities from "../reference/abilities.json";
import items from "../reference/items.json";
import natures from "../reference/natures.json";
import balls from "../reference/pokeballs.json";
import locations from "../reference/locations.json";
import { badgeNames, fieldSprite } from "./profile-sprites.ts";
import { games, gameName } from "./games.ts";
import { badges } from "./red/journey.ts";
import { artFor } from "./appearance.ts";
import { autocomplete, type Suggestion } from "./ui/autocomplete.ts";
import type { Field, Member, Run } from "./run.ts";
import { stats, type DetailKey } from "./profile.ts";

const species = names.map((value, i) => ({
  value,
  hint: "#" + String(i + 1).padStart(3, "0"),
  alias: String(i + 1),
  icon: artFor(value).icon,
}));
const numbers = species.map(({ value, alias, icon }) => ({
  value: alias,
  alias: value,
  hint: value,
  icon,
}));
const types = [...Object.keys(movesByType), "Stellar"];
const moves = Object.entries(movesByType)
  .flatMap(([hint, values]) => values.map((value) => ({ value, hint })))
  .sort((a, b) => a.value.localeCompare(b.value));
const areas = Object.entries(locations.locations).flatMap(([hint, values]) =>
  values.map((value) => ({ value, hint })),
);
const catalog = {
  species,
  sprite: species,
  number: numbers,
  tradedFor: species,
  form: Object.keys(forms).sort((a, b) => Number(a.length === 1) - Number(b.length === 1)),
  gender: ["Female", "Male", "Genderless", "Unknown"],
  type1: types,
  type2: ["None", ...types],
  teraType: types,
  ability: abilities,
  nature: natures,
  item: items,
  move1: moves,
  move2: moves,
  move3: moves,
  move4: moves,
  extraMoves: moves,
  origin: Object.values(games).map((g) => ({ value: g.name, hint: g.region })),
  ball: balls.map((b) => (b === "poke" ? "Poké Ball" : b[0].toUpperCase() + b.slice(1) + " Ball")),
  method: [
    "Starter",
    "Grass",
    "Surf",
    "Fishing",
    "Gift",
    "Trade",
    "Hatched",
    "Static",
    "Cave",
    "Headbutt",
    "Old Rod",
    "Good Rod",
    "Super Rod",
  ],
  cause: [
    "Critical hit",
    "Poison",
    "Recoil",
    "Confusion",
    "Burn",
    "Self-Destruct",
    "Explosion",
    "Destiny Bond",
    "Perish Song",
    ...moves,
  ],
  status: ["Active", "Boxed", "Dead", "Retired", "Champion", "Traded", "Released"],
  badges: badgeNames,
  checkpoints: ["First catch", "Evolution", "Hall of Fame", ...badgeNames],
};
const moveFields: DetailKey[] = ["move1", "move2", "move3", "move4", "extraMoves"];
const typeFields: DetailKey[] = ["type1", "type2", "teraType"];
const multiple = (key: Field) => key === "badges" || key === "extraMoves" || key === "checkpoints";
function recentDates() {
  return ["Today", "Yesterday"].map((hint, i) => {
    const d = new Date();
    d.setDate(d.getDate() - i);
    return {
      value: [
        d.getFullYear(),
        String(d.getMonth() + 1).padStart(2, "0"),
        String(d.getDate()).padStart(2, "0"),
      ].join("-"),
      hint,
    };
  });
}

function choices(key: Field, run: Run, current: Member): Suggestion[] {
  const roster = run.members;
  const journal = run.journal ?? [];
  if (key === "name")
    return [
      current.species,
      ...roster
        .filter((m) => m.species === current.species && m.id !== current.id)
        .map((m) => m.name),
    ];
  if (key === "linkedTo")
    return roster
      .filter((m) => m.id !== current.id)
      .map((m) => ({
        value: m.name,
        hint: m.species,
        alias: m.species,
        icon: artFor(m.species, m.details).icon,
      }));
  if (key === "cause")
    return [...journal.flatMap((e) => Object.values(e.causes ?? {})), ...catalog.cause];
  if (key === "species") return [...species, ...roster.map((m) => m.species)];
  if (key === "level" || key === "slot") return [];
  const preferred: Suggestion[] = [];
  const region = games[run.game].region;
  if (key === "met") preferred.push(...areas.filter((a) => a.hint === region));
  if (key === "origin") preferred.push(gameName(run));
  if (key === "status") preferred.push(...run.boxes.map((b) => b.name));
  if (key === "badges" && region === "Kanto")
    preferred.push(...Object.values(badges).map((b) => b + " Badge"));
  if (key === "checkpoints") preferred.push(...journal.map((e) => e.opponent || e.step));
  if (key === "metDate" || key === "deathDate") preferred.push(...recentDates());
  if (key === "metLevel") preferred.push(String(current.level));
  if (key.endsWith(" IV")) preferred.push("31", "0");
  if (key.endsWith(" EV")) preferred.push("0", "4", "252");
  if (key === "friendship") preferred.push("0", "70", "220", "255");
  if (key === "form") {
    const art = artFor(current.species);
    preferred.push(
      ...Object.entries(forms)
        .filter(([, form]) => art.forms?.[form.iconSuffix])
        .map(([name]) => name),
    );
  }
  if (key === "number") {
    const match = numbers.find((n) => n.hint === current.species);
    if (match) preferred.push(match);
  }
  // Reuse custom values from this run across corresponding fields and move slots.
  const column = key.endsWith(" IV") ? "IV" : key.endsWith(" EV") ? "EV" : undefined;
  const keys: DetailKey[] = column
    ? stats.map((stat) => `${stat} ${column}` as const)
    : moveFields.includes(key)
      ? moveFields
      : typeFields.includes(key)
        ? typeFields
        : [key];
  const prior = new Set<string>();
  for (const m of roster) {
    if (!m.details) continue;
    for (const k of keys) {
      const text = m.details[k];
      if (!text || (text === "None" && k !== key)) continue;
      for (const part of multiple(k) ? text.split(/,(?!\d)|\n/) : [text]) prior.add(part.trim());
    }
  }
  const values =
    key === "met" ? areas : Object.hasOwn(catalog, key) ? catalog[key as keyof typeof catalog] : [];
  return [...preferred, ...values, ...prior].map((choice) => {
    if (typeof choice !== "string") return choice;
    const icon = fieldSprite(key, choice);
    return icon ? { value: choice, icon } : choice;
  });
}

export function pokemonSuggestions(
  fields: Map<Field, HTMLInputElement | HTMLTextAreaElement>,
  current: () => { run: Run; member: Member },
) {
  for (const [key, control] of fields) {
    if (control.type === "checkbox" || key === "level" || key === "extra" || key === "notes")
      continue;
    autocomplete(
      control,
      () => {
        const { run, member } = current();
        return choices(key, run, member);
      },
      multiple(key),
    );
  }
}
