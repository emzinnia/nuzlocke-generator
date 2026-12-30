import { maxMove, maxType, readMoveTypes, readTypes, writeMoveTypes, writeTypes } from "./custom-types.ts";
import { isChamps, isDead, styles, validStyle, wallpapers, type Box, type BoxStyle } from "./box.ts";
import { maxCheckpoint, tidyPlaces, writeCheckpoints, type Line } from "./checkpoints.ts";
import { dexNumber } from "./dex.ts";
import { familyRoot } from "./evolutions.ts";
import { games, gameTitle, hackOf, type Game, type GameChoice } from "./games.ts";
import { typesIn } from "./hacks.ts";
import { awardName, badgeNotes, choose, encounterStep, journeyFor, maxCause, maxEntries, splitForm, withWinningTeam, type Entry } from "./journey.ts";
import { validChange, type Create } from "./library.ts";
import { limit, validDetail, type DetailKey, type Details } from "./profile.ts";
import { isUUID } from "./run.ts";
import { classicRules, type Rules } from "./rulesets.ts";
import { maxBoxes } from "./save.ts";
import { ownIcon, pictureName, validPicture, writePictures, type Picture } from "./pictures.ts";
import { multilineTrainer, trainerFields, validTrainerField, type Trainer, type TrainerKey } from "./trainer.ts";
import { cut, maxLevel, maxName, maxRoster, maxPartySize, partySize, searchKey } from "./utils/pokemon.ts";

// Reads nuzlocke.json from the original generator. A backup holds the open run and every
// other saved one. Each becomes its own run, with notes on whatever changed or didn't fit.
export type Converted = { title: string; game: string; party: number; boxed: number; notes: string[]; change: Create };
export type Skipped = { title: string; reason: string };
type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  !!value && typeof value === "object" && !Array.isArray(value);
function parse(text: string) {
  let value: unknown = JSON.parse(text);
  // Some old backups were encoded twice.
  for (let i = 0; i < 2 && typeof value === "string"; i++) value = JSON.parse(value);
  return value;
}
// Text as v2 stores it: one line unless it may have several, within its limit.
// v1's custom types and moves, as the lines a run keeps them in.
function readOwnTypes(state: Record<string, unknown>, trainer: Trainer, notes: string[]) {
  const rows = (key: string) => (Array.isArray(state[key]) ? (state[key] as unknown[]) : []).filter(isFields);
  const word = (value: unknown, max: number) => clean(value, max).replaceAll("|", " ");
  const given = {
    types: rows("customTypes").map((t) => {
      const [, short] = clean(t.color, 9).match(/^#([\da-f]{3})$/i) ?? [];
      return `${word(t.type, maxType)} ${short ? "#" + short.replace(/./g, "$&$&") : clean(t.color, 9)}`;
    }),
    moveTypes: rows("customMoveMap").map((m) => `${word(m.move, maxMove)} | ${word(m.type, maxType)}`),
  };
  let dropped = false;
  for (const key of ["types", "moveTypes"] as const) {
    const text = given[key].join("\n");
    const lines = (key === "types" ? writeTypes(readTypes({ types: text })) : writeMoveTypes(readMoveTypes({ moveTypes: text }))).split("\n").filter(Boolean);
    dropped ||= lines.length < given[key].length;
    while (lines.join("\n").length > trainerFields[key][1]) {
      lines.pop();
      dropped = true;
    }
    if (lines.length) trainer[key] = lines.join("\n");
  }
  if (dropped) notes.push("Some custom types or moves were repeated, unreadable or didn’t fit, so they were left out.");
}

function clean(value: unknown, max: number, lines = false) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  const text = String(value)
    .replace(/\r\n?/g, "\n")
    .replace(lines ? /[\x00-\x09\x0b-\x1f]/g : /[\x00-\x1f]+/g, " ")
    .replace(/\p{Surrogate}/gu, "")
    .trim();
  return cut(text, max);
}
const plural = (n: number, one: string, many = one + "s") => n + " " + (n === 1 ? one : many);
const listed = (names: string[]) =>
  names.slice(0, 5).join(", ") + (names.length > 5 ? ` and ${names.length - 5} more` : "");
const nameOf = (entry: unknown) =>
  typeof entry === "string" ? entry.trim() : isFields(entry) && typeof entry.name === "string" ? entry.name.trim() : "";

const gameIds = new Map(Object.entries(games).map(([id, game]) => [searchKey(game.name), id as Game]));
function readGame(state: Fields, notes: string[]): GameChoice {
  const given = isFields(state.game) ? state.game : {};
  const name = typeof given.name === "string" ? given.name : "";
  const custom = clean(given.customName, 48);
  const game = gameIds.get(searchKey(name));
  if (game && !custom) return { game };
  if (game) return { game, customGame: { name: custom, gen: games[game].gen } };
  notes.push(
    name && name !== "None"
      ? `“${clean(name, 48)}” isn’t a game v2 knows, so this is a custom game with every Pokémon available.`
      : "No game was chosen, so this is a custom game with every Pokémon available. You can pick one under Game.",
  );
  return { game: "scarlet", customGame: { name: custom || (name !== "None" && clean(name, 48)) || "Custom game", gen: 9 } };
}

function readBoxes(state: Fields, statuses: string[], notes: string[]) {
  const source = Array.isArray(state.box) ? state.box.filter(isFields) : [];
  const valid = source.filter((box) => clean(box.name, 32));
  if (!valid.length && state.box !== undefined) notes.push("The boxes were damaged, so they were rebuilt from the Pokémon in them.");
  const order = (box: Fields) => (typeof box.position === "number" ? box.position : Infinity);
  const named = valid
    .map((box, i) => ({ box, i }))
    .sort((a, b) => order(a.box) - order(b.box) || a.i - b.i)
    .map(({ box }) => box);
  const boxes: Box[] = [];
  const byStatus = new Map<string, string>();
  function add(status: string, box: Fields = {}) {
    if (byStatus.has(status) || boxes.length >= maxBoxes) return;
    const id = boxes.length ? crypto.randomUUID() : "0";
    const inheritFrom = styles.find((s) => s === box.inheritFrom) ?? styles.find((s) => s === status) ?? "Boxed";
    let style: BoxStyle | undefined;
    const named = { id, name: clean(status, 32) };
    if (typeof box.background === "string" && box.background) {
      const given = { background: box.background, inheritFrom };
      if (validStyle(given)) style = given;
      else notes.push(`The background of ${clean(status, 32)} can’t be used here.`);
    }
    if (!style && box.inheritFrom && inheritFrom !== "Boxed" && !isDead(named) && !isChamps(named)) style = { background: Object.keys(wallpapers)[0], inheritFrom };
    boxes.push({ id, name: clean(status, 32), ...(style && { style }) });
    byStatus.set(status, id);
  }
  for (const box of named) if (box.name !== "Team") add(String(box.name), box);
  if (!boxes.length) add("Boxed");
  for (const status of statuses) if (clean(status, 32)) add(status);
  return { boxes, byStatus };
}

const genders: Record<string, string> = { m: "Male", male: "Male", f: "Female", female: "Female", neutral: "Neutral" };
const forms: Record<string, string> = {
  alola: "Alolan",
  galar: "Galarian",
  hisui: "Hisuian",
  paldea: "Paldean",
};
const statSources = [
  ["Stat", ["stats", "currentStats"]],
  ["IV", ["ivs", "IVs", "dvs"]],
  ["EV", ["evs", "EVs", "statExp"]],
] as const;
const statNames = { HP: ["hp", "maxHp"], Atk: ["attack", "atk"], Def: ["defense", "def"], SpA: ["specialAttack", "spAtk", "spa", "special"], SpD: ["specialDefense", "spDef", "spd"], Spe: ["speed", "spe"] };

type Source = { from: Fields; id: string; oldId?: string; species: string; name: string; level: number; status: string };

function readDetails(source: Source, choice: GameChoice, partner: (id: string) => string | undefined, warn: (kind: string) => void) {
  const { from } = source;
  const details: Details = {};
  const extra: string[] = [];
  function set(key: DetailKey, value: unknown) {
    const max = limit(key);
    const lines = key === "notes" || key === "extra" || key === "checkpoints";
    const text = clean(value, max, lines);
    if (!text || text === "None") return;
    if (clean(value, Infinity, lines).length > max) warn("Text longer than v2 allows was shortened");
    if (validDetail(key, text)) details[key] = text;
  }
  const gen = choice.customGame?.gen ?? games[choice.game].gen;
  const form = clean(from.forme, 40);
  if (form && form !== "Normal") set("form", forms[form] ?? form);
  set("gender", genders[String(from.gender ?? "").toLowerCase()]);
  // v1 stores every type. Only a changed one needs recording here.
  if (Array.isArray(from.types)) {
    const [first, second] = from.types.map((type) => clean(type, 40));
    const usual = choice.customGame ? undefined : typesIn(choice.game, source.species, gen, details.form);
    const plain = usual ?? typesIn("scarlet", source.species, gen, details.form);
    const same = plain && plain[0] === first && (plain[1] ?? first) === (second || first);
    if (first && !same) {
      set("type1", first);
      if (second && second !== first) set("type2", second);
      // One type for a Pokémon that usually has two.
      else if (typesIn(choice.game, source.species, gen, details.form)?.[1]) details.type2 = "None";
    }
  }
  if (from.teraType && Array.isArray(from.types) && from.teraType !== "Normal") set("teraType", from.teraType);
  for (const key of ["ability", "nature", "item", "met", "notes"] as const) set(key, from[key]);
  if (from.metLevel) set("metLevel", from.metLevel);
  set("ball", from.pokeball);
  set("tradedFor", from.wonderTradedFor);
  const origin = typeof from.gameOfOrigin === "string" ? from.gameOfOrigin : "";
  const known = gameIds.get(searchKey(origin));
  if (origin && known !== choice.game) set("origin", known ? games[known].name : origin);
  if (from.num && !dexNumber(source.species)) set("number", from.num);
  if (Array.isArray(from.moves)) {
    const moves = from.moves.map((move) => clean(move, 120)).filter(Boolean);
    for (const [i, move] of moves.slice(0, 4).entries()) set(("move" + (i + 1)) as DetailKey, move);
    set("extraMoves", moves.slice(4).join(", "));
  }
  for (const key of ["shiny", "alpha", "egg", "gift", "mvp", "hidden"] as const) if (from[key] === true) details[key] = "1";
  if (Array.isArray(from.badges)) set("badges", from.badges.map(nameOf).filter(Boolean).join(", "));
  if (Array.isArray(from.checkpoints)) set("checkpoints", from.checkpoints.map(nameOf).filter(Boolean).join("\n"));
  if (typeof from.linkedTo === "string" && from.linkedTo) {
    const name = partner(from.linkedTo);
    if (name) set("linkedTo", name);
    else warn("A link to a Pokémon that no longer exists was removed");
  }
  // Pictures from the web keep their address. Uploaded ones have nowhere to go yet.
  for (const [key, label] of [["customImage", "Image"], ["customIcon", "Icon"], ["customItemImage", "Item image"]]) {
    const value = from[key];
    if (typeof value !== "string" || !value) continue;
    if (/^https?:\/\//i.test(value) && value.length <= 400) {
      extra.push(label + ": " + value);
      warn("Custom images aren’t shown yet. Their addresses are kept in Custom fields");
    } else warn("Uploaded images can’t be brought over yet");
  }
  const read = isFields(from.extraData) ? from.extraData : {};
  if (typeof read.friendship === "number") set("friendship", read.friendship);
  for (const [column, places] of statSources) {
    // Gen I saves listed their stats without a table of their own.
    const flat = column === "Stat" && "maxHp" in read ? read : undefined;
    const table = places.map((place) => read[place] ?? from[place]).find(isFields) ?? flat;
    if (!table) continue;
    for (const [stat, keys] of Object.entries(statNames)) {
      const names = stat === "SpD" && column !== "Stat" ? [...keys, "special"] : keys;
      const value = names.map((key) => table[key]).find((v) => typeof v === "number" || (typeof v === "string" && /^\d+$/.test(v)));
      if (value !== undefined) set(`${stat} ${column}` as DetailKey, value);
    }
  }
  return { details, extra, set };
}

function readRules(state: Fields, notes: string[]): Rules | undefined {
  if (!Array.isArray(state.rules)) return;
  const lines = state.rules.map((rule) => clean(rule, 2000)).filter(Boolean);
  // v1's own three rules are v2's built-in ones, whatever their exact wording was.
  const known: [Rules["enabled"][number], RegExp][] = [
    ["faint", /^each pok[eé]mon that faints is considered dead/i],
    ["first", /^you can only catch the first pok[eé]mon/i],
    ["nicknames", /^all pok[eé]mon must be nicknamed/i],
  ];
  const enabled = known.filter(([, test]) => lines.some((line) => test.test(line))).map(([key]) => key);
  const custom = lines.filter((line) => !known.some(([, test]) => test.test(line)));
  let text = custom.join("\n");
  if (text.length > 2000) {
    while (text.length > 2000) {
      custom.pop();
      text = custom.join("\n");
    }
    notes.push("The rules were longer than v2 allows, so the last ones were left out.");
  }
  return { enabled: classicRules.enabled.filter((key) => enabled.includes(key)), notes: text };
}

// v1's own checkpoints, and badges with no fight here that awards them.
function readOwn(state: Fields, others: string[], known: Map<string, string>, pictures: Picture[], warn: () => void) {
  const lines: Line[] = [];
  const taken = new Set<string>();
  const listed = Array.isArray(state.checkpoints) ? state.checkpoints : [];
  const given = isFields(state.trainer) && Array.isArray(state.trainer.badges) ? state.trainer.badges : [];
  const earned = new Set(others.map(searchKey));
  for (const from of [...listed, ...given]) {
    const name = clean(nameOf(from), maxCheckpoint).replaceAll("|", " ").trim();
    const key = searchKey(name);
    // This game's own badges only mark where the others go.
    const badge = known.get(key);
    if (badge && listed.includes(from) && !lines.some((l) => l.name === badge)) lines.push({ name: badge, earned: false, place: true });
    if (!key || badge || taken.has(key)) continue;
    taken.add(key);
    const image = isFields(from) && typeof from.image === "string" ? from.image : "";
    // Its built-in pictures have the same names here.
    let icon = /^[a-z0-9][a-z0-9_-]*$/i.test(image) && image !== "unknown" ? image : undefined;
    if (validPicture(image)) {
      const id = pictures.find((p) => p.src === image)?.id ?? pictureName(name, pictures);
      const more = pictures.some((p) => p.id === id) ? pictures : [...pictures, { id, src: image }];
      if (writePictures(more).length > trainerFields.pictures[1]) warn();
      else {
        if (more !== pictures) pictures.push(more.at(-1)!);
        icon = ownIcon(id);
      }
    } else if (/^(https?|data):/i.test(image)) warn();
    lines.push({ name, earned: earned.has(key), ...(icon && { icon }) });
  }
  return tidyPlaces(lines, [...new Set(known.values())]);
}
// Badges come from won fights here, so each earned badge logs the win that awards it.
function readBadges(state: Fields, choice: GameChoice) {
  const trainer = isFields(state.trainer) ? state.trainer : {};
  const earned = new Set(Array.isArray(trainer.badges) ? trainer.badges.map(nameOf).filter(Boolean) : []);
  const wins: string[] = [];
  if (!choice.customGame)
    for (const [step, badge] of Object.entries(journeyFor(choice.game).badges))
      for (const name of earned)
        if ([badge, awardName(badge)].some((own) => searchKey(own) === searchKey(name))) {
          wins.push(step);
          earned.delete(name);
        }
  return { wins, others: [...earned] };
}

// Game saves come through here too, once their parser has put them in v1’s shape.
export function convert(state: Fields, badgeNote = badgeNotes.v1, gymBadge?: string): Converted {
  const notes: string[] = [];
  const choice = readGame(state, notes);
  const list = Array.isArray(state.pokemon) ? state.pokemon : [];
  if (!Array.isArray(state.pokemon)) notes.push("The Pokémon list was missing or damaged.");
  const position = (p: Fields) => (typeof p.position === "number" ? p.position : Infinity);
  const read = list
    .filter(isFields)
    .map((p, i) => ({ p, i }))
    .sort((a, b) => position(a.p) - position(b.p) || a.i - b.i)
    .map(({ p }) => p);
  const usable = read.filter((p) => clean(p.species, maxName) || clean(p.nickname, maxName));
  const blank = list.length - usable.length;
  if (blank) notes.push(plural(blank, "blank entry", "blank entries") + " in the Pokémon list left out.");
  if (usable.length > maxRoster) notes.push(`Only the first ${maxRoster} Pokémon fit.`);

  const taken = new Set<string>();
  let leveled = 0;
  const sources: Source[] = usable.slice(0, maxRoster).map((from) => {
    const oldId = typeof from.id === "string" ? from.id : undefined;
    const id = oldId && isUUID(oldId) && !taken.has(oldId) ? oldId : crypto.randomUUID();
    taken.add(id);
    const species = clean(from.species, maxName) || "Unknown";
    const level = [from.level, from.metLevel].map(Number).find((n) => Number.isInteger(n) && n >= 1);
    if (!level) leveled++;
    return {
      from,
      id,
      oldId,
      species,
      name: clean(from.nickname, maxName) || species,
      level: Math.min(level ?? 1, maxLevel),
      status: typeof from.status === "string" && clean(from.status, 32) ? from.status : "",
    };
  });
  if (leveled) notes.push(plural(leveled, "Pokémon had", "Pokémon had") + " no level, so v2 shows level 1.");

  const { boxes, byStatus } = readBoxes(state, sources.map((s) => s.status).filter((s) => s && s !== "Team"), notes);
  const byOldId = new Map(sources.filter((s) => s.oldId).map((s) => [s.oldId!, s]));
  const warnings = new Map<string, number>();
  const { wins, others } = readBadges(state, choice);
  const journey = choice.customGame ? undefined : journeyFor(choice.game);
  const caught = new Map<string, Entry>();
  const deaths: { at: number; entry: Entry }[] = [];
  let slot = 0;
  const overflow: string[] = [];
  let unlogged = 0;

  const members = sources.map((source) => {
    const seen = new Set<string>();
    const { details, extra, set } = readDetails(source, choice, (id) => byOldId.get(id)?.name, (kind) => {
      if (!seen.has(kind)) warnings.set(kind, (warnings.get(kind) ?? 0) + 1);
      seen.add(kind);
    });
    const { from, id, species, level, status } = source;
    const place = status === "Team" && slot < maxPartySize ? ++slot : 0;
    if (status === "Team" && !place) overflow.push(source.name);
    const box = place ? undefined : byStatus.get(status);
    const cause = clean(from.causeOfDeath, maxCause);
    const when = new Date(from.deathTimestamp as string | number).getTime();
    const died = !place && boxes.some((b) => b.id === (box ?? "0") && (b.name.toLowerCase() === "dead" || b.style?.inheritFrom === "Dead"));
    if (died && (cause || Number.isFinite(when)) && deaths.length < maxEntries / 2)
      deaths.push({
        at: Number.isFinite(when) ? when : 0,
        entry: { id: crypto.randomUUID(), step: "Dead", kind: "death", deaths: [id], ...(cause && { causes: { [id]: cause } }) },
      });
    else if (cause) extra.unshift("Cause of death: " + cause);
    if (extra.length) set("extra", extra.join("\n"));

    // A catch at a place in the guide marks that area as used.
    // Pokémon carried over from another game leave this one's areas alone.
    const local = journey && !details.origin;
    const met = Number(details.metLevel);
    const root = familyRoot(species, choice.game);
    const first = local && journey.starters.find((key) => familyRoot(splitForm(key).species, choice.game) === root);
    const starter = first && !caught.has("Starter") && journey.encounters.Starter.Starter[first].includes(met) && first;
    if (starter) caught.set("Starter", { id, step: "Starter", kind: "catch", species: starter, method: "Starter", level: met });
    // With paired starters, either one can be first in a party or stored
    // in the PC. Keep the partner gift separate from a wild catch in town.
    const partner = !starter && first && hackOf(choice.game)?.starterPair && caught.has("Starter")
      && caught.get("Starter")?.species !== first && !caught.has("Starter partner")
      && journey.encounters["Starter partner"].Gift[first]?.includes(met) && first;
    if (partner) caught.set("Starter partner", { id, step: "Starter partner", kind: "catch", species: partner, method: "Gift", level: met });
    const placeName = local && !starter && !partner && details.met && encounterStep(journey, {
      step: details.met, species, level: met, method: details.method,
    });
    const area = placeName && Object.keys(journey!.encounters).find((step) => step !== "Starter" && searchKey(step) === searchKey(placeName));
    if (area && !caught.has(area)) {
      if (Number.isInteger(met) && met >= 1 && met <= maxLevel) {
        const found = Object.entries(journey!.encounters[area]).flatMap(([method, all]) =>
          Object.entries(all).map(([key, levels]) => ({ method, key, fits: levels.includes(met) })),
        ).filter(({ key }) => familyRoot(splitForm(key).species, choice.game) === root);
        const match = found.find((f) => f.fits) ?? found[0];
        caught.set(area, { id, step: area, kind: "catch", species: match?.key ?? species, method: match?.method ?? "Other", level: met });
      } else unlogged++;
    }
    return {
      id,
      species,
      name: source.name,
      level,
      slot: place,
      ...(box && box !== "0" && { box }),
      ...(Object.keys(details).length && { details }),
    };
  });
  if (overflow.length) notes.push(`A party holds up to ${maxPartySize}, so ${listed(overflow)} moved to ${boxes[0].name}.`);
  if (unlogged) notes.push(unlogged === 1 ? "1 catch had no met level, so its area still looks open in the timeline." : unlogged + " catches had no met level, so their areas still look open in the timeline.");
  for (const [text, count] of warnings) notes.push(text + " (" + plural(count, "Pokémon", "Pokémon") + ").");

  const steps = new Map(journey?.steps.map((step, i) => [step, i]));
  const log: Entry[] = [
    ...caught.values(),
    ...wins.map((step): Entry => {
      const win: Entry = { id: crypto.randomUUID(), step, kind: "win", deaths: [], note: badgeNote };
      if (!gymBadge || !journey || journey.badges[step] !== gymBadge) return win;
      win.step = choose(journey.groupOf.get(step)!, [], caught.get("Starter")?.species);
      return withWinningTeam({ members }, win);
    }),
  ].sort((a, b) => steps.get(a.step)! - steps.get(b.step)!);
  const entries = [...deaths.sort((a, b) => a.at - b.at).map((d) => d.entry), ...log].slice(0, maxEntries);

  const trainer: Trainer = {};
  const given = isFields(state.trainer) ? state.trainer : {};
  for (const key of Object.keys(trainerFields) as TrainerKey[]) {
    const value = clean(given[key], trainerFields[key][1], multilineTrainer(key));
    if (!value) continue;
    if (validTrainerField(key, value)) trainer[key] = value;
    else if (key === "image") notes.push("The trainer’s image was uploaded from a device and can’t be brought over yet.");
  }
  const stats = (Array.isArray(state.stats) ? state.stats.filter(isFields) : [])
    .map((s) => [clean(s.key, 80).replaceAll(":", " ").trim(), clean(s.value, 200)])
    .filter(([key, value]) => key && value)
    .map(([key, value]) => key + ": " + value);
  while (stats.join("\n").length > trainerFields.stats[1]) {
    if (!notes.includes("Some run statistics didn’t fit.")) notes.push("Some run statistics didn’t fit.");
    stats.pop();
  }
  if (stats.length) trainer.stats = stats.join("\n");
  const options = isFields(state.style) && isFields(state.style.statsOptions) ? state.style.statsOptions : {};
  const cap = clean(options.levelCapValue, 3);
  if (options.levelCap && cap && validTrainerField("levelCap", cap)) trainer.levelCap = cap;
  for (const [from, to] of [["customAreas", "areas"], ["excludedAreas", "hiddenAreas"]] as const) {
    const areas = (Array.isArray(state[from]) ? (state[from] as unknown[]) : []).map((name) => clean(name, 80)).filter(Boolean);
    let text = [...new Set(areas)].join("\n");
    if (text.length > trainerFields[to][1]) {
      text = text.slice(0, trainerFields[to][1]).replace(/\n[^\n]*$/, "");
      notes.push("Some added or hidden areas didn’t fit.");
    }
    if (text) trainer[to] = text;
  }
  let pictures = false;
  const images: Picture[] = [];
  const badges = journey ? Object.values(journey.badges).flatMap((badge) => [badge, awardName(badge)].map((name) => [searchKey(name), awardName(badge)] as const)) : [];
  const own = readOwn(state, others, new Map(badges), images, () => (pictures = true));
  if (images.length) trainer.pictures = writePictures(images);
  if (own.length) {
    const kept = own.length;
    while (writeCheckpoints(own).length > trainerFields.checkpoints[1]) own.pop();
    if (own.length < kept) notes.push("Some checkpoints didn’t fit.");
    trainer.checkpoints = writeCheckpoints(own);
  }
  if (pictures) notes.push("Large checkpoint pictures and ones from the web don’t carry over, so those have a ribbon.");

  readOwnTypes(state, trainer, notes);
  if (isFields(state.style)) notes.push("The image starts in v2’s Classic style. v1 templates and CSS don’t carry over.");

  const title = clean(given.title, 64) || cut(gameTitle(choice.game, choice.customGame), 64);
  const rules = readRules(state, notes);
  const change: Create = {
    action: "create",
    id: crypto.randomUUID(),
    title,
    ...choice,
    ...(rules && { rules }),
    ...(Object.keys(trainer).length && { trainer }),
    ...(slot > partySize && { partySize: slot }),
    copy: { members, boxes, journal: entries, activity: [] },
  };
  if (!validChange(change)) throw Error("Something in this run isn’t valid, so it was left alone.");
  return {
    title,
    game: choice.customGame?.name ?? games[choice.game].name,
    party: slot,
    boxed: members.length - slot,
    notes,
    change,
  };
}

function unpack(value: unknown): Fields | undefined {
  if (!isFields(value)) return;
  // Browser storage keeps each part of a run as text of its own.
  if (typeof value.pokemon !== "string" && typeof value.nuzlockes !== "string") return value;
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, part]) => {
      if (typeof part !== "string") return [[key, part]];
      try {
        return [[key, JSON.parse(part)]];
      } catch {
        return [];
      }
    }),
  );
}
const looksLikeRun = (state: Fields) => ["pokemon", "trainer", "game", "box"].some((key) => key in state);

// Everything in a backup, in the order v1 lists it. A damaged run never hides the others.
export function readV1(text: string): { runs: Converted[]; skipped: Skipped[] } {
  let state: Fields | undefined;
  try {
    state = unpack(parse(text.replace(/^\uFEFF/, "")));
  } catch {
    throw Error("This file isn’t complete JSON. It may have been cut off while downloading.");
  }
  const catalog = state && (isFields(state.nuzlockes) ? state.nuzlockes : isFields(state.nuzlocke) ? state.nuzlocke : {});
  const saves = catalog && Array.isArray(catalog.saves) ? catalog.saves.filter(isFields) : [];
  if (!state || (!looksLikeRun(state) && !saves.length))
    throw Error("This isn’t a save from the original Nuzlocke Generator.");
  const runs: Converted[] = [];
  const skipped: Skipped[] = [];
  function add(read: () => Fields | undefined, label: string) {
    try {
      const found = read();
      if (!found || !looksLikeRun(found)) throw Error("It has no run in it.");
      runs.push(convert(found));
    } catch (error) {
      skipped.push({ title: label, reason: error instanceof SyntaxError ? "Its data is damaged." : (error as Error).message });
    }
  }
  const current = looksLikeRun(state) ? state : undefined;
  const isCurrent = (save: Fields) => !!current && !!save.id && save.id === catalog!.currentId;
  // The open run is newer than its own entry in the list.
  if (current && !saves.some(isCurrent)) add(() => current, "Open run");
  for (const [i, save] of saves.entries()) {
    if (isCurrent(save)) add(() => current, "Open run");
    else add(() => unpack(typeof save.data === "string" ? parse(save.data) : save.data), "Run " + (i + 1));
  }
  // Two runs of the same game would otherwise look alike in the library.
  const used = new Map<string, number>();
  for (const run of runs) {
    const n = (used.get(run.title) ?? 0) + 1;
    used.set(run.title, n);
    if (n > 1) run.title = run.change.title = cut(run.title, 60) + " " + n;
  }
  return { runs, skipped };
}
