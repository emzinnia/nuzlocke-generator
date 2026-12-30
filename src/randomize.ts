import { ApiError, object } from "./api-input.ts";
import { games, hackOf, isGame, type Game } from "./games.ts";
import { ruleLabels, type Rules } from "./rulesets.ts";

const core: Rules["enabled"] = ["first", "faint"];
// These use the editor's existing custom rule rows, so they're editable and travel with the run.
const house = {
  uniqueTypes: "No two party Pokémon may share a type",
  noLegendaries: "No Legendary or Mythical Pokémon",
  noMedicine: "No buying healing items",
};
const extras = {
  nicknames: ruleLabels.nicknames,
  dupes: ruleLabels.dupes,
  shiny: ruleLabels.shiny,
  caps: ruleLabels.caps,
  set: ruleLabels.set,
  items: ruleLabels.items,
  ...house,
};
export type Extra = keyof typeof extras;
export type Options = { games: Game[]; count: number; always: Extra[]; never: Extra[] };
export type Roll = { game: Game; extras: Extra[] };
const all = Object.keys(games) as Game[];
const keys = Object.keys(extras) as Extra[];
const defaults: Options = { games: all.filter((game) => !hackOf(game)), count: 3, always: [], never: [] };
const unavailable: Partial<Record<Extra, Game[]>> = {
  shiny: all.filter((game) => games[game].gen === 1),
  caps: ["odyssey-picnic"],
  set: ["colosseum", "xd", "legends-arceus", "legends-za"],
};
export const randomizer = { defaults, core, extras, unavailable };

function applicable(game: Game, key: Extra) {
  return !unavailable[key]?.includes(game);
}

// Choose a game first, so games with more possible sets of rules get no extra weight.
export function eligible({ games, count, always, never }: Options) {
  return games.filter((game) =>
    always.every((key) => applicable(game, key)) &&
    keys.filter((key) => !never.includes(key) && applicable(game, key)).length >= count,
  );
}

export function gameChoices(options: Options, roll: Roll) {
  return options.games.filter((game) =>
    game !== roll.game && roll.extras.every((key) => applicable(game, key)),
  );
}

function optional({ always, never }: Options, game: Game) {
  return keys.filter((key) => !always.includes(key) && !never.includes(key) && applicable(game, key));
}

export function canRerollRules(options: Options, game: Game) {
  const needed = options.count - options.always.length;
  return needed > 0 && optional(options, game).length > needed;
}

function pick<T>(pool: T[]): T | undefined {
  return pool[Math.floor(Math.random() * pool.length)];
}

export function draw(options: Options, previous?: Roll, part: "game" | "rules" | "both" = "both"): Roll {
  if (previous && part === "game")
    return { ...previous, game: pick(gameChoices(options, previous)) ?? previous.game };
  const pool = eligible(options);
  if (!pool.length) throw new ApiError("No selected game supports these rules.", 422);
  const game = previous && part === "rules" && pool.includes(previous.game)
    ? previous.game
    : pick(pool.filter((id) => id !== previous?.game)) ?? pool[0];
  const remaining = optional(options, game);
  const chosen: Extra[] = [];
  while (chosen.length < options.count - options.always.length) {
    const index = Math.floor(Math.random() * remaining.length);
    chosen.push(remaining.splice(index, 1)[0]);
  }
  // A reroll should visibly change the result, even with only two possible slates.
  if (previous && chosen.length && remaining.length && previous.extras.length === options.count &&
      [...options.always, ...chosen].every((key) => previous.extras.includes(key))) {
    chosen[Math.floor(Math.random() * chosen.length)] = pick(remaining)!;
  }
  return { game, extras: keys.filter((key) => options.always.includes(key) || chosen.includes(key)) };
}

export function rolledRules(roll: Roll): Rules {
  const enabled = [...core], notes: string[] = [];
  for (const key of roll.extras) {
    if (key in house) notes.push(extras[key]);
    else enabled.push(key as keyof typeof ruleLabels);
  }
  return { enabled, notes: notes.join("\n") };
}

// Read-only preview. Keep the compact choice IDs for rerolls, and send the resolved
// setup to create so retries, offline edits and imports never draw again.
export function randomize(input: unknown = {}) {
  object(input, ["games", "count", "always", "never", "previous", "reroll"]);
  const { games = defaults.games, count = defaults.count, always = [], never = [], previous, reroll = "both" } = input;
  if (!Array.isArray(games) || !games.length || games.length > all.length ||
      !Array.from(games).every(isGame) || new Set(games).size !== games.length)
    throw new ApiError("Choose one or more distinct games from the catalog.", 422);
  function list(value: unknown): value is Extra[] {
    return Array.isArray(value) && value.length <= keys.length &&
      Array.from(value).every((key) => typeof key === "string" && Object.hasOwn(extras, key)) &&
      new Set(value).size === value.length;
  }
  if (!list(always) || !list(never) || always.some((key) => never.includes(key)))
    throw new ApiError("Choose each extra rule at most once.", 422);
  if (typeof count !== "number" || !Number.isInteger(count) ||
      count < always.length || count > keys.length - never.length)
    throw new ApiError("Choose an extra rule count that fits the selected rules.", 422);
  const options = { games, count, always, never };
  if (reroll !== "game" && reroll !== "rules" && reroll !== "both")
    throw new ApiError("Reroll game, rules or both.", 422);
  let prior: Roll | undefined;
  if (previous !== undefined) {
    object(previous, ["game", "extras"]);
    const { game, extras } = previous;
    if (!isGame(game) || !games.includes(game) || !list(extras) || extras.length !== count ||
        !always.every((key) => extras.includes(key)) ||
        extras.some((key) => never.includes(key) || !applicable(game, key)))
      throw new ApiError("The previous roll must fit the selected games and rules.", 422);
    prior = { game, extras: [...extras] };
  } else if (reroll !== "both") {
    throw new ApiError("Supply a previous roll to keep its game or rules.", 422);
  }
  const roll = draw(options, prior, reroll);
  return { roll, setup: { game: roll.game, guided: true, rules: rolledRules(roll) } };
}
