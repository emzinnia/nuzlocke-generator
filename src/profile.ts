// Each value has its own sync version, including each move and stat.
export const stats = ["HP", "Atk", "Def", "SpA", "SpD", "Spe"] as const;
export const columns = ["Stat", "IV", "EV"] as const;
type StatKey = `${(typeof stats)[number]} ${(typeof columns)[number]}`;
const statKeys = stats.flatMap((stat) => columns.map((col) => stat + " " + col));
export const flags = {
  shiny: "Shiny",
  alpha: "Alpha",
  egg: "Egg",
  gift: "Gift",
  mvp: "MVP",
  hidden: "Hide in result",
};
export const labels = {
  ...flags,
  form: "Form",
  gender: "Gender",
  sprite: "Sprite",
  number: "Dex number",
  type1: "Primary type",
  type2: "Second type",
  teraType: "Tera type",
  ability: "Ability",
  nature: "Nature",
  item: "Held item",
  move1: "Move 1",
  move2: "Move 2",
  move3: "Move 3",
  move4: "Move 4",
  extraMoves: "Other moves",
  origin: "Game of origin",
  met: "Met at",
  metLevel: "Met level",
  metDate: "Date met",
  method: "Method",
  ball: "Poké Ball",
  tradedFor: "Traded for",
  friendship: "Friendship",
  status: "Status",
  linkedTo: "Linked to",
  // The partner behind that name in a Soul Link, as "<run>/<Pokémon>".
  linkedId: "Linked Pokémon",
  badges: "Badges",
  checkpoints: "Milestones",
  // No longer shown or edited. Kept so older saves and API clients still work.
  deathDate: "Date of death",
  notes: "Notes",
  extra: "Custom fields",
  ...(Object.fromEntries(statKeys.map((key) => [key, key])) as Record<StatKey, string>),
};
export type DetailKey = keyof typeof labels;
export type Details = Partial<Record<DetailKey, string>>;
export function isDetail(key: unknown): key is DetailKey {
  return typeof key === "string" && Object.hasOwn(labels, key);
}
export function multiline(key: DetailKey) {
  return key === "notes" || key === "extra" || key === "checkpoints";
}
export function limit(key: DetailKey) {
  return multiline(key) ? 2000 : 120;
}
export const validLink = (value: unknown) =>
  typeof value === "string" && /^(red|[0-9a-f-]{36})\/(?:[a-z]{1,20}|[0-9a-f-]{36})$/.test(value);
export function validDetail(key: DetailKey, value: unknown) {
  if (value === "") return true;
  if (Object.hasOwn(flags, key)) return value === "1";
  if (key === "linkedId") return typeof value === "string" && validLink(value);
  return (
    typeof value === "string" &&
    value.length <= limit(key) &&
    value === value.trim() &&
    !/[\x00-\x09\x0b-\x1f\uD800-\uDFFF]/u.test(value) &&
    (multiline(key) || !value.includes("\n"))
  );
}
export function validDetails(data: unknown): data is Details {
  return (
    !!data &&
    typeof data === "object" &&
    !Array.isArray(data) &&
    Object.entries(data).every(
      ([key, value]) => isDetail(key) && value !== "" && validDetail(key, value),
    )
  );
}
