import { ApiError, object } from "./api-input.ts";
import { games, hackOf, isGame, type Game } from "./games.ts";
import { ruleLabels, type Rules } from "./rulesets.ts";

const core: Rules["enabled"] = ["first", "faint"];
// These use the editor's existing custom rule rows, so they're editable and travel with the run.
const house = {
  uniqueTypes: "No two party Pokémon may share a type",
  noLegendaries: "No Legendary or Mythical Pokémon",
  noMedicine: "No buying healing items",
  oneBall: "Throw only one ball per encounter",
  missedCatch: "After a failed catch, skip the next area’s encounter",
  oneGift: "Accept only one optional gift Pokémon after your starter",
  lateEvolution: "Delay optional evolutions until level 30",
  rotate: "After each boss win, swap a survivor for a boxed Pokémon if you can",
  fourStrong: "Bring at most four Pokémon to each boss fight",
  randomLead: "Pick your lead at random before each boss fight",
  callTheShot: "Predict who will land the last hit on each boss. If you’re wrong, bench your pick for the next boss",
  relay: "Switch out after two KOs in a row if you can",
  noRepeat: "A Pokémon can’t use the same move twice in a row if it has a choice",
  uniqueItems: "No duplicate held items in your party",
  oneTM: "Teach each Pokémon at most one TM move",
  limitedHeals: "Use each free healing spot only once, excluding forced heals",
  noCandy: "No Rare Candies or Exp. Candies",
  shopping: "Start with one shopping trip. Earn another for each boss win",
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
export type Options = { games: Game[]; min: number; max: number; always: Extra[]; never: Extra[] };
export type Roll = { game: Game; extras: Extra[] };
const all = Object.keys(games) as Game[];
const keys = Object.keys(extras) as Extra[];
const groups: Record<string, Extra[]> = {
  "Encounters": ["nicknames", "dupes", "shiny", "oneBall", "missedCatch", "oneGift"],
  "Team building": ["uniqueTypes", "noLegendaries", "lateEvolution", "rotate"],
  "Boss fights": ["caps", "fourStrong", "randomLead", "callTheShot"],
  "Battles": ["set", "items", "relay", "noRepeat", "uniqueItems", "oneTM"],
  "Healing and shopping": ["noMedicine", "limitedHeals", "noCandy", "shopping"],
};
// Keep the original API's exact count for clients that omit the count fields.
const defaults = { games: all.filter((game) => !hackOf(game)), count: 3, always: [], never: [] };
const range = { min: 2, max: 5 };
const genOne = all.filter((game) => games[game].gen === 1);
const unavailable: Partial<Record<Extra, Game[]>> = {
  shiny: genOne,
  caps: ["odyssey-picnic"],
  set: ["colosseum", "xd", "legends-arceus", "legends-za"],
  uniqueItems: [...genOne, "lets-go-pikachu", "lets-go-eevee", "legends-arceus"],
  oneTM: ["legends-arceus"],
};
export const randomizer = { defaults, range, core, extras, groups, unavailable };

function applicable(game: Game, key: Extra) {
  return !unavailable[key]?.includes(game);
}

export function capacity(options: Options, game: Game) {
  return keys.filter((key) => !options.never.includes(key) && applicable(game, key)).length;
}

export function eligible(options: Options) {
  return options.games.filter((game) =>
    options.always.every((key) => applicable(game, key)) && capacity(options, game) >= options.min,
  );
}

export function gameChoices(options: Options, roll: Roll) {
  return options.games.filter((game) =>
    game !== roll.game && roll.extras.every((key) => applicable(game, key)),
  );
}

export function canRerollRules(options: Options, game: Game) {
  return options.min < capacity(options, game) &&
    (options.min < options.max || options.min > options.always.length);
}

// A game with one possible slate is still a valid "both" reroll when it
// excludes one of the current rules.
export function bothChoices(options: Options, roll: Roll) {
  return eligible(options).filter((game) =>
    game !== roll.game && (canRerollRules(options, game) || roll.extras.some((key) => !applicable(game, key))),
  );
}

function pick<T>(pool: T[]): T | undefined {
  return pool[Math.floor(Math.random() * pool.length)];
}

export function draw(options: Options, previous?: Roll, part: "game" | "rules" | "both" = "both"): Roll {
  if (previous && part === "game")
    return { ...previous, game: pick(gameChoices(options, previous)) ?? previous.game };
  // Choose a game first, so games with more possible sets of rules get no extra weight.
  const pool = eligible(options);
  if (!pool.length) throw new ApiError("No selected game supports these rules.", 422);
  const both = previous && part === "both" ? bothChoices(options, previous) : [];
  const game = previous && part === "rules" && pool.includes(previous.game)
    ? previous.game
    : pick(both.length ? both : pool.filter((id) => id !== previous?.game)) ?? pool[0];
  const remaining = keys.filter((key) =>
    !options.always.includes(key) && !options.never.includes(key) && applicable(game, key),
  );
  // Draw uniformly over the sizes this game supports. At either extreme there
  // may be just one possible set (only required rules, or every allowed rule).
  const required = options.always.length, available = required + remaining.length;
  let min = options.min, max = Math.min(options.max, available);
  if (previous && min < max && options.always.every((key) => previous.extras.includes(key)) &&
      previous.extras.every((key) => options.always.includes(key) || remaining.includes(key))) {
    if (previous.extras.length === required) min = Math.max(min, required + 1);
    if (previous.extras.length === available) max = Math.min(max, available - 1);
  }
  const count = min === max ? min : min + Math.floor(Math.random() * (max - min + 1));
  const chosen: Extra[] = [];
  while (chosen.length < count - required) {
    const index = Math.floor(Math.random() * remaining.length);
    chosen.push(remaining.splice(index, 1)[0]);
  }
  // A reroll should visibly change the result, even with only two possible slates.
  if (previous && chosen.length && remaining.length && previous.extras.length === count &&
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
  object(input, ["games", "count", "min", "max", "always", "never", "previous", "reroll"]);
  const { games = defaults.games, count, always = [], never = [], previous, reroll = "both" } = input;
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
  const ranged = input.min !== undefined || input.max !== undefined;
  const fixed = count === undefined ? defaults.count : count;
  const min = ranged ? input.min : fixed, max = ranged ? input.max : fixed;
  if ((ranged && count !== undefined) || typeof min !== "number" || typeof max !== "number" ||
      !Number.isInteger(min) || !Number.isInteger(max) ||
      min < always.length || max < min || max > keys.length - never.length)
    throw new ApiError(ranged ? "Choose a minimum and maximum that fit the selected rules, without count." :
      "Choose an extra rule count that fits the selected rules.", 422);
  const options = { games, min, max, always, never };
  if (reroll !== "game" && reroll !== "rules" && reroll !== "both")
    throw new ApiError("Reroll game, rules or both.", 422);
  let prior: Roll | undefined;
  if (previous !== undefined) {
    object(previous, ["game", "extras"]);
    const { game, extras } = previous;
    if (!isGame(game) || !games.includes(game) || !list(extras) || extras.length < min || extras.length > max ||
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
