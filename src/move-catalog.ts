import changes from "../data/generated/move-index.json" with { type: "json" };
import { searchKey } from "./utils/pokemon.ts";

// English names used through Gen V. A single ID also joins learnsets,
// saved spellings, and calculator lookups when the spelling itself changed.
const oldNames = new Map([
  ["Ancient Power", "AncientPower"],
  ["Bubble Beam", "BubbleBeam"],
  ["Double Slap", "DoubleSlap"],
  ["Dragon Breath", "DragonBreath"],
  ["Dynamic Punch", "DynamicPunch"],
  ["Extreme Speed", "ExtremeSpeed"],
  ["Feint Attack", "Faint Attack"],
  ["Feather Dance", "FeatherDance"],
  ["Grass Whistle", "GrassWhistle"],
  ["High Jump Kick", "Hi Jump Kick"],
  ["Poison Powder", "PoisonPowder"],
  ["Sand Attack", "Sand-Attack"],
  ["Self-Destruct", "Selfdestruct"],
  ["Smelling Salts", "SmellingSalt"],
  ["Smokescreen", "SmokeScreen"],
  ["Soft-Boiled", "Softboiled"],
  ["Solar Beam", "SolarBeam"],
  ["Sonic Boom", "SonicBoom"],
  ["Thunder Punch", "ThunderPunch"],
  ["Thunder Shock", "ThunderShock"],
  ["Vise Grip", "ViceGrip"],
]);
const ids = new Map([...oldNames].map(([modern, old]) => [searchKey(old), searchKey(modern)]));
const moves = new Map<string, { name: string; types: Map<number, string> }>();
for (const [generation, types] of Object.entries(changes)) {
  for (const [type, names] of Object.entries(types)) {
    for (const name of names as string[]) {
      const id = searchKey(name);
      const info = moves.get(id) ?? { name, types: new Map<number, string>() };
      info.types.set(Number(generation), type);
      moves.set(id, info);
      if (name.startsWith("Hidden Power ")) ids.set(id.replace("hiddenpower", "hp"), id);
    }
  }
}

export function moveID(name: string) {
  const key = searchKey(name);
  return ids.get(key) ?? key;
}
export function moveName(raw: string, gen: number) {
  const name = moves.get(moveID(raw))?.name;
  if (!name) return raw;
  if (gen === 2 && name === "Conversion 2") return "Conversion2";
  if (gen <= 5) return oldNames.get(name) ?? name;
  if (gen < 8 && name === "Vise Grip") return "Vice Grip";
  return name;
}
export function moveType(raw: string, gen: number, za = false) {
  const move = moves.get(moveID(raw));
  if (!move) return;
  if (za && move.name === "Growth") return "Grass";
  // For a move backported by a hack, fall back to its earliest known type.
  let type: string | undefined;
  for (const [start, value] of move.types) if (!type || gen >= start) type = value;
  return type;
}
export const shadowMoves = [...moves.values()]
  .filter(({ types }) => [...types.values()].includes("Shadow"))
  .map(({ name }) => name);
type Option = { value: string; alias?: string; hint?: string };
const options = new Map<number, Option[]>();
export function moveChoices(gen: number, za = false) {
  const key = za ? -gen : gen;
  const cached = options.get(key);
  if (cached) return cached;
  const current: Option[] = [],
    future: Option[] = [];
  for (const { name, types } of moves.values()) {
    const value = moveName(name, gen);
    const alias = name.startsWith("Hidden Power ")
      ? name.replace("Hidden Power", "HP")
      : value === name
        ? oldNames.get(name)
        : name;
    const list = types.keys().next().value! <= gen ? current : future;
    list.push({ value, alias, hint: moveType(name, gen, za) });
  }
  const byName = (a: Option, b: Option) => a.value.localeCompare(b.value);
  const result = [...current.sort(byName), ...future.sort(byName)];
  options.set(key, result);
  return result;
}
