import { checkpointsFor } from "./checkpoints.ts";
import { readMoveTypes, readTypes } from "./custom-types.ts";
import { memberAbilities, schemaFor, schemaMoves } from "./game-schema.ts";
import { moveID, moveName } from "./move-catalog.ts";
import { hackData, movesIn } from "./hacks.ts";
import { moveList } from "./moves.ts";
import { definitionDex } from "./definition-dex.ts";
import { dexNumber, rosterNames } from "./dex.ts";
import names from "../data/core/pokemon.json";
import forms from "../data/core/forms.json";
import movesByType from "../data/core/moves.json";
import abilities from "../data/core/abilities.json";
import items from "../data/core/items.json";
import natures from "../data/core/natures.json";
import balls from "../data/core/pokeballs.json";
import locations from "../data/core/locations.json";
import { badgeNames, fieldSprite } from "./profile-sprites.ts";
import { games, gameName, rosterGen } from "./games.ts";
import { awardName, journeyFor } from "./journey.ts";
import { artFor } from "./appearance.ts";
import { candidates } from "./links.ts";
import { autocomplete, type Suggestion } from "./ui/autocomplete.ts";
import { tagField } from "./ui/tag-field.ts";
import type { Field, Member, Run } from "./run.ts";
import { labels, stats, type DetailKey } from "./profile.ts";

export const species = names.map((value, i) => ({
  value,
  hint: dexNumber(value),
  alias: String(i + 1),
  icon: artFor(value).icon,
}));
const types = [...Object.keys(movesByType), "Stellar"];
const areas = Object.entries(locations.locations).flatMap(([hint, values]) =>
  values.map((value) => ({ value, hint })),
);
const catalog = {
  species,
  sprite: species,
  tradedFor: species,
  form: Object.keys(forms).sort((a, b) => Number(a.length === 1) - Number(b.length === 1)),
  type1: types,
  type2: ["None", ...types],
  teraType: types,
  ability: abilities,
  nature: natures,
  item: items,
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
  cause: ["Critical hit", "Poison", "Recoil", "Confusion", "Burn"],
  status: ["Active", "Boxed", "Dead", "Retired", "Champion", "Traded", "Released"],
  badges: badgeNames,
  checkpoints: ["First catch", "Evolution", "Hall of Fame", ...badgeNames],
};
export function moveSuggestions(run: Run, member?: Member) {
  const schema = schemaFor(run);
  if (schema) return schemaMoves(schema, member);
  const gen = rosterGen(run);
  const own = readMoveTypes(run.trainer);
  const retyped = new Set(own.map((m) => moveID(m.name)));
  return [
    ...own.map((m) => ({ value: m.name, hint: m.type })),
    ...movesIn(run, gen).filter((m) => !retyped.has(moveID(m.value))),
    ...run.members.flatMap((m) => moveList(m.details).map((name) => moveName(name, gen))),
  ];
}
const typeFields: DetailKey[] = ["type1", "type2", "teraType"];
const multiple = (key: Field) => key === "badges" || key === "checkpoints";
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

const awards = (run: Run) => [...new Set([...Object.values(journeyFor(run).badges).map(awardName), ...checkpointsFor(run).map((c) => c.name)])];
export function pokemonChoices(key: Field, run: Run, current: Member, partner?: Run): Suggestion[] {
  const schema = schemaFor(run);
  const hack = hackData(run.game);
  const dex = definitionDex(run);
  if ((hack || dex) && (key === "species" || key === "tradedFor")) {
    const entries: Suggestion[] = rosterNames(run, schema).map((value) => {
      const hint = dexNumber(value, run);
      return { value, hint, alias: hint.slice(1), icon: artFor(value).icon };
    });
    return schema ? entries : [...entries, ...run.members.map((m) => m.species)];
  }
  if (schema) {
    if (key === "species" || key === "tradedFor")
      return species.filter((s) => schema.species.includes(s.value));
    if (key === "met") return schema.locations;
    if (key === "method" || key === "ball")
      return (key === "ball" ? schema.balls : schema.methods).map((value) => ({
        value,
        icon: fieldSprite(key, value) || undefined,
      }));
    if (key === "badges") return awards(run);
    if (key === "checkpoints") return [...checkpointsFor(run).filter((c) => c.custom).map((c) => c.name), ...(run.journal ?? []).map((e) => e.opponent || e.step)];
    if (key === "ability") return memberAbilities(schema, current);
    if (key === "nature") return natures;
    if (key === "item")
      return (schema.items ?? []).map((value) => ({ value, icon: fieldSprite(key, value) || undefined }));
    if (key.endsWith(" IV")) return [String(schema.maxIV), "0"];
    if (key.endsWith(" EV")) return ["0", String(schema.maxEV)];
    if (key.endsWith(" Stat")) return [];
    if (key === "metLevel") return current.level <= schema.maxLevel ? [String(current.level)] : [];
  }
  const roster = run.members;
  const journal = run.journal ?? [];
  if (key === "name")
    return [
      current.species,
      ...roster
        .filter((m) => m.species === current.species && m.id !== current.id)
        .map((m) => m.name),
    ];
  // With a Soul Link, offer the partner's Pokémon and put the same area first.
  if (key === "linkedTo" && partner)
    return candidates(run, current, partner).map(({ partner: m, area, taken }) => ({
      value: m.name,
      hint: taken ? "Already linked" : area ? "Also " + area : m.species,
      alias: m.species,
      icon: artFor(m.species, m.details).icon,
    }));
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
    return [
      ...journal.flatMap((e) => Object.values(e.causes ?? {})),
      ...catalog.cause,
      ...moveSuggestions(run),
    ];
  if (key === "species") return [...species, ...roster.map((m) => m.species)];
  if (key === "level" || key === "slot") return [];
  const preferred: Suggestion[] = [];
  const region = games[run.game].region;
  if (dex && key === "ability") preferred.push(...dex.row(current.species, current.details?.form)?.abilities ?? []);
  if (dex && key === "item") preferred.push(...dex.dex.items ?? []);
  if (dex && typeFields.includes(key as DetailKey)) preferred.push(...Object.keys(dex.palette));
  if ((hack || run.customGame?.definition) && key === "met") preferred.push(...Object.keys(journeyFor(run).encounters).filter((s) => s !== "Starter"));
  if (hack && key === "ability") preferred.push(...hack.abilityChoices(current.species, current.details?.form));
  if (hack && key === "item") preferred.push(...hack.items);
  if (key === "met") preferred.push(...areas.filter((a) => a.hint === region));
  if (key === "origin") preferred.push(gameName(run));
  if (key === "status") preferred.push(...run.boxes.map((b) => b.name));
  if (typeFields.includes(key as DetailKey)) preferred.push(...readTypes(run.trainer).map((t) => t.name));
  if (key === "badges") preferred.push(...awards(run));
  if (key === "checkpoints") preferred.push(...checkpointsFor(run).filter((c) => c.custom).map((c) => c.name), ...journal.map((e) => e.opponent || e.step));
  if (key === "metDate") preferred.push(...recentDates());
  if (key === "metLevel") preferred.push(String(current.level));
  if (key.endsWith(" IV")) preferred.push("31", "0");
  if (key.endsWith(" EV")) preferred.push("0", "4", "252");
  if (key === "friendship") preferred.push("0", "70", "220", "255");
  if (key === "form") {
    if (dex) {
      preferred.push(...dex.forms.get(current.species) ?? []);
      if (schema && dex.dex.mode === "only") return preferred;
    }
    if (hack) preferred.push(...hack.forms(current.species));
    const art = artFor(current.species);
    preferred.push(
      ...Object.entries(forms)
        .filter(([, form]) => art.forms?.[form.iconSuffix])
        .map(([name]) => name),
    );
  }
  // Reuse custom values from this run across corresponding fields.
  const column = key.endsWith(" IV") ? "IV" : key.endsWith(" EV") ? "EV" : undefined;
  const keys: DetailKey[] = column
    ? stats.map((stat) => `${stat} ${column}` as const)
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
  current: () => { run: Run; member: Member; partner?: Run },
) {
  for (const [key, control] of fields) {
    if (control.type === "checkbox" || key === "level" || key === "extra" || key === "notes")
      continue;
    const list = () => {
      const { run, member, partner } = current();
      return pokemonChoices(key, run, member, partner);
    };
    // Badges hold several values: pick them as chips.
    if (key === "badges" && control instanceof HTMLInputElement) {
      tagField(control, labels[key], list, (value) => fieldSprite(key, value));
      continue;
    }
    autocomplete(
      control,
      list,
      multiple(key),
    );
  }
}
