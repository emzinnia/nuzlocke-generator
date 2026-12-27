// Rebuild how trainers pick moves with node tools/trainer-ai.mjs <directory>.
// The directory keeps downloaded files, so a second run is offline and repeatable.
// Gens III and IV keep a small scoring script for this, plus flags on each trainer that say which
// parts of it they use. Both come from the pret disassemblies. src/battle/ai.ts plays the result.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { searchKey } from "../src/utils/pokemon.ts";
import { moveID } from "../src/move-catalog.ts";

const cache = process.argv[2];
if (!cache) throw Error("Give a directory for downloads.");
await mkdir(cache, { recursive: true });
async function fetched(name, repo, path, branch = "master") {
  const file = `${cache}/${name}`;
  if (!existsSync(file)) {
    const url = `https://raw.githubusercontent.com/pret/${repo}/${branch}/${path}`;
    const res = await fetch(url);
    if (!res.ok) throw Error(`${url} ${res.status}`);
    await writeFile(file, await res.text());
  }
  return readFile(file, "utf8");
}

// The games' names, in the spelling the app looks things up by.
const statusBits = { SLEEP: "slp", SLP: "slp", POISON: "psn", PSN: "psn", BURN: "brn", BRN: "brn", FREEZE: "frz", FRZ: "frz", PARALYSIS: "par", PAR: "par", TOXIC_POISON: "tox", TOXIC: "tox", TOX: "tox" };
const everyStatus = "slp,psn,brn,frz,par,tox";
function statusOf(text) {
  const all = text.split("|").map((part) => {
    const name = part.trim().replace(/^(STATUS1|MON_CONDITION)_/, "");
    if (name === "ANY") return everyStatus;
    if (name === "ANY_POISON") return "psn,tox";
    if (name === "FACADE_BOOST") return "psn,brn,par,tox";
    return statusBits[name] ?? assert.fail("status " + part);
  });
  return [...new Set(all.join().split(","))].join();
}
// Lasting effects, under one name in every game. The app follows some and forgets the rest.
const sameMark = {
  LEECHSEED: "LEECH_SEED", CONFUSED: "CONFUSION", INFATUATED: "ATTRACT", INFATUATION: "ATTRACT", CURSED: "CURSE", ESCAPE_PREVENTION: "MEAN_LOOK",
  WRAPPED: "BIND", TEMP_TRAP: "BIND", ROOTED: "INGRAIN", IMPRISONED: "IMPRISON", IMPRISONED_OTHERS: "IMPRISON", MUDSPORT: "MUD_SPORT", WATERSPORT: "WATER_SPORT",
};
const mark = (text) => ((name) => sameMark[name] ?? name)(text.replace(/^(STATUS[23]_|S_|VOLATILE_CONDITION_|MOVE_EFFECT_)/, ""));
const sideMark = (text) => text.replace(/^(SIDE_STATUS_|SIDE_CONDITION_|S_)/, "").replace("LIGHTSCREEN", "LIGHT_SCREEN").replace("FUTUREATTACK", "FUTURE_SIGHT");
const stat = (text) => ({ ATK: "Atk", ATTACK: "Atk", DEF: "Def", DEFENSE: "Def", SPEED: "Spe", SPATK: "SpA", SP_ATTACK: "SpA", SPDEF: "SpD", SP_DEFENSE: "SpD", ACC: "acc", ACCURACY: "acc", EVASION: "eva" })[text.replace(/^(BATTLE_)?STAT_/, "")] ?? assert.fail("stat " + text);
const who = (text) => ({ AI_USER: "me", USER: "me", AI_BATTLER_ATTACKER: "me", AI_TARGET: "foe", TARGET: "foe", AI_BATTLER_DEFENDER: "foe", AI_USER_PARTNER: "ally", AI_BATTLER_ATTACKER_PARTNER: "ally", AI_TARGET_PARTNER: "other", AI_BATTLER_DEFENDER_PARTNER: "other" })[text] ?? assert.fail("who " + text);
const numbers = {
  TRUE: 1, FALSE: 0, MOVE_POWER_OTHER: 0, MOVE_POWER_DISCOURAGED: 0, MOVE_NOT_MOST_POWERFUL: 1, MOVE_MOST_POWERFUL: 2, MIN_STAT_STAGE: 0, DEFAULT_STAT_STAGE: 6, MAX_STAT_STAGE: 12,
  AI_NO_COMPARISON_MADE: 0, AI_NOT_HIGHEST_DAMAGE: 1, AI_MOVE_IS_HIGHEST_DAMAGE: 2, AI_NOT_HAVE: 0, AI_HAVE: 1, AI_UNKNOWN: 2, USE_MAX_DAMAGE: 0, ROLL_FOR_DAMAGE: 1,
  AI_EFFECTIVENESS_x0: 0, AI_EFFECTIVENESS_x0_25: 10, AI_EFFECTIVENESS_x0_5: 20, AI_EFFECTIVENESS_x1: 40, AI_EFFECTIVENESS_x2: 80, AI_EFFECTIVENESS_x4: 160,
  TYPE_MULTI_IMMUNE: 0, TYPE_MULTI_QUARTER_DAMAGE: 10, TYPE_MULTI_HALF_DAMAGE: 20, TYPE_MULTI_BASE_DAMAGE: 40, TYPE_MULTI_DOUBLE_DAMAGE: 80, TYPE_MULTI_QUADRUPLE_DAMAGE: 160,
  COMPARE_SPEED_FASTER: 0, COMPARE_SPEED_SLOWER: 1, COMPARE_SPEED_TIE: 2, CHECK_HIGHER_THAN_TARGET: 0, CHECK_LOWER_THAN_TARGET: 1, CHECK_EQUAL_TO_TARGET: 2,
};
const weathers = { SUN: "Sun", SUNNY: "Sun", RAIN: "Rain", RAINING: "Rain", SANDSTORM: "Sand", HAIL: "Hail", HAILING: "Hail", DEEP_FOG: "Fog" };
const typeName = (text) => text.replace("TYPE_", "").toLowerCase();
function value(text) {
  if (text in numbers) return numbers[text];
  const sum = text.match(/^(\w+) \+ (\d+)$/);
  if (sum) return value(sum[1]) + Number(sum[2]);
  if (/^[+-]?\d+$/.test(text)) return Number(text);
  if (text === "MOVE_NONE" || text === "ITEM_NONE") return 0;
  const kinds = [
    [/^ABILITY_/, searchKey], [/^MOVE_/, moveID], [/^ITEM_/, searchKey], [/^TYPE_/, (s) => s.toLowerCase()], [/^(BATTLE_)?EFFECT_/, (s) => ({ FLY: "SEMI_INVULNERABLE", SOLARBEAM: "SOLAR_BEAM" })[s] ?? s], [/^HOLD_EFFECT_/, (s) => s],
    [/^(AI|BATTLE)_WEATHER_/, (s) => weathers[s] ?? assert.fail(text)], [/^(MON|GENDER)_(?=(FE)?MALE$)/, (s) => s.toLowerCase()], [/^CLASS_/, (s) => s.toLowerCase()], [/^BATTLE_TYPE_/, (s) => s],
  ];
  const [prefix, read] = kinds.find(([prefix]) => prefix.test(text)) ?? assert.fail("constant " + text);
  return read(text.replace(prefix, ""));
}

// Each command becomes plain steps for the player in src/battle/ai.ts. A jump is the last value.
const compare = (sign) => (n, to) => [[sign, value(n), to]];
const load = (what, ...rest) => [["load", what, ...rest]];
const health = (sign) => (at, n, to) => [["hp" + sign, who(at), value(n), to]];
const stage = (sign) => (at, s, n, to) => [["stage" + sign, who(at), stat(s), value(n), to]];
const has = (not) => (at, s, to) => [[not + "status", who(at), statusOf(s), to]];
const marked = (not) => (at, m, to) => [[not + "mark", who(at), mark(m), to]];
const sided = (not) => (at, m, to) => [[not + "side", who(at), sideMark(m), to]];
const shared = {
  "random<": (n, to) => [["random<", value(n), to]],
  score: (n) => [["score", value(n)]],
  move: (m, to) => [["move", value(m), to]],
  effect: (e, to) => [["effect", value(e), to]],
  "!effect": (e, to) => [["!effect", value(e), to]],
  in: (table, to) => [["in", table, to]],
  "!in": (table, to) => [["!in", table, to]],
  effective: (n, to) => [["effective", value(n), to]],
  knows: (at, m, to) => [["knows", who(at), value(m), to]],
  "!knows": (at, m, to) => [["!knows", who(at), value(m), to]],
  knowsEffect: (at, e, to) => [["knowsEffect", who(at), value(e), to]],
  "!knowsEffect": (at, e, to) => [["!knowsEffect", who(at), value(e), to]],
  about: (what) => (at) => load(what, who(at)),
  team: (at, s, to) => [["teamStatus", who(at), statusOf(s), to]],
  goto: (to) => [["goto", to]],
  end: () => [["end"]],
};
const third = {
  if_random_less_than: shared["random<"], score: shared.score, goto: shared.goto, jump: shared.goto, end: shared.end, call: (to) => [["call", to]],
  if_hp_less_than: health("<"), if_hp_more_than: health(">"), if_hp_equal: health("="), if_hp_not_equal: health("!="),
  if_status: has(""), if_not_status: has("!"), if_status2: marked(""), if_not_status2: marked("!"), if_status3: marked(""), if_not_status3: marked("!"),
  if_side_affecting: sided(""), if_status4: sided(""),
  if_less_than: compare("<"), if_more_than: compare(">"), if_equal: compare("="), if_equal_: compare("="), if_arg_equal: compare("="), if_not_equal: compare("!="),
  if_move: shared.move, if_effect: shared.effect, if_not_effect: shared["!effect"],
  if_in_bytes: shared.in, if_in_hwords: shared.in, if_in_words: shared.in, if_not_in_bytes: shared["!in"], if_not_in_hwords: shared["!in"], if_not_in_words: shared["!in"],
  get_turn_count: () => load("turn"),
  get_type: (what) => load("type", { CURRENT_MOVE: "move", ENEMY_TYPE1: "foe1", ENEMY_TYPE2: "foe2", PLAYER_TYPE1: "me1", PLAYER_TYPE2: "me2" }[what] ?? assert.fail(what)),
  get_curr_move_type: () => load("type", "move"), get_user_type1: () => load("type", "me1"), get_user_type2: () => load("type", "me2"), get_target_type1: () => load("type", "foe1"), get_target_type2: () => load("type", "foe2"),
  get_how_powerful_move_is: () => load("strength", 1), is_most_powerful_move: () => load("strength", 1),
  get_last_used_bank_move: shared.about("lastMove"), get_last_used_move: shared.about("lastMove"), get_move: shared.about("lastMove"),
  // GetWhoStrikesFirst() answers 0 when the user is faster.
  if_target_faster: (to) => [["speed=", 1, to]], if_user_faster: (to) => [["speed=", 0, to]],
  if_would_go_first: (at, to) => [["speed=", who(at) === "me" ? 1 : 0, to]],
  count_usable_party_mons: shared.about("reserves"), count_alive_pokemon: shared.about("reserves"),
  get_considered_move_effect: () => load("effect"), get_effect: () => load("effect"),
  get_ability: shared.about("ability"),
  if_ability: (at, a, to) => [["load", "hasAbility", who(at), value(a)], ["=", 1, to]], if_no_ability: (at, a, to) => [["load", "hasAbility", who(at), value(a)], ["=", 0, to]],
  if_type: (at, t, to) => [["load", "isType", who(at), value(t)], ["=", 1, to]], if_no_type: (at, t, to) => [["load", "isType", who(at), value(t)], ["=", 0, to]],
  if_type_effectiveness: shared.effective, if_damage_bonus: shared.effective,
  if_status_in_party: shared.team,
  get_weather: () => load("weather"),
  if_stat_level_equal: stage("="), if_stat_level_less_than: stage("<"), if_stat_level_more_than: stage(">"),
  if_can_faint: (to) => [["kills", 1, to]],
  if_has_move: shared.knows, if_has_move_with_effect: shared.knowsEffect, if_move_effect: shared.knowsEffect, if_doesnt_have_move_with_effect: shared["!knowsEffect"], if_not_move_effect: shared["!knowsEffect"],
  if_any_move_disabled: (at, to) => [["mark", who(at), "DISABLE", to]], if_any_move_encored: (at, to) => [["mark", who(at), "ENCORE", to]], if_last_move_did_damage: (at, n, to) => [["mark", who(at), n === "0" ? "DISABLE" : "ENCORE", to]],
  get_hold_effect: shared.about("holds"), get_gender: shared.about("gender"), is_first_turn_for: shared.about("fresh"), is_first_turn: shared.about("fresh"), get_stockpile_count: shared.about("stockpile"),
  if_not_double_battle: (to) => [["load", "double"], ["=", 0, to]], is_double_battle: () => load("double"),
  get_used_held_item: shared.about("spentItem"), get_item: shared.about("spentItem"),
  get_move_type_from_result: () => load("typeOf"), get_move_power_from_result: () => load("powerOf"), get_move_effect_from_result: () => load("effectOf"),
  get_protect_count: shared.about("guards"),
  if_level_cond: (n, to) => [["level", value(n), to]], if_target_higher_level: (to) => [["level", 1, to]],
  if_target_not_taunted: (to) => [["!mark", "foe", "TAUNT", to]], if_not_taunted: (to) => [["!mark", "foe", "TAUNT", to]],
  if_target_is_ally: (to) => [["ally", to]], if_flash_fired: (at, to) => [["mark", who(at), "FLASH_FIRE", to]],
  if_holds_item: (at, item, to) => [["item", who(at), value(item), to]],
  if_user_has_no_attacking_moves: (to) => [["harmless", to]], if_user_cant_damage: (to) => [["harmless", to]],
  flee: shared.end, watch: shared.end, if_random_safari_flee: () => [], if_random_100: () => [],
};
const fourth = {
  IfRandomLessThan: shared["random<"], AddToMoveScore: shared.score, GoTo: shared.goto, PopOrEnd: shared.end, PushAndGoTo: third.call,
  IfHPPercentLessThan: health("<"), IfHPPercentGreaterThan: health(">"), IfHPPercentEqualTo: health("="), IfHPPercentNotEqualTo: health("!="),
  IfStatus: has(""), IfNotStatus: has("!"), IfVolatileStatus: marked(""), IfNotVolatileStatus: marked("!"), IfMoveEffect: marked(""), IfNotMoveEffect: marked("!"), IfSideCondition: sided(""),
  IfLoadedLessThan: compare("<"), IfLoadedGreaterThan: compare(">"), IfLoadedEqualTo: compare("="), IfTempEqualTo: compare("="), IfLoadedNotEqualTo: compare("!="),
  // The only masks are the battle's kind, which is loaded as a list of names.
  IfLoadedMask: (n, to) => [["mask", value(n), to]], IfLoadedNotMask: (n, to) => [["!mask", value(n), to]],
  IfMoveEqualTo: shared.move, IfCurrentMoveEffectEqualTo: shared.effect, IfLoadedInTable: shared.in, IfLoadedNotInTable: shared["!in"],
  LoadTurnCount: third.get_turn_count,
  LoadTypeFrom: (what) => load("type", { LOAD_MOVE_TYPE: "move", LOAD_ATTACKER_TYPE_1: "me1", LOAD_ATTACKER_TYPE_2: "me2", LOAD_DEFENDER_TYPE_1: "foe1", LOAD_DEFENDER_TYPE_2: "foe2", LOAD_ATTACKER_PARTNER_TYPE_1: "ally1", LOAD_ATTACKER_PARTNER_TYPE_2: "ally2" }[what] ?? assert.fail(what)),
  FlagBattlerIsType: (at, t) => load("isType", who(at), value(t)), FlagMoveDamageScore: (n) => load("strength", value(n)), CheckIfHighestDamageWithPartner: (n) => load("strengthOfTwo", value(n)),
  LoadBattlerPreviousMove: shared.about("lastMove"), IfSpeedCompareEqualTo: (n, to) => [["speed=", value(n), to]], CountAlivePartyBattlers: shared.about("reserves"),
  LoadCurrentMoveEffect: () => load("effect"), LoadBattlerAbility: shared.about("ability"), LoadAbility: shared.about("trueAbility"), CheckBattlerAbility: (at, a) => load("hasAbility", who(at), value(a)),
  IfMoveEffectivenessEquals: shared.effective, IfPartyMemberStatus: shared.team, LoadCurrentWeather: () => load("weather"),
  IfStatStageLessThan: stage("<"), IfStatStageGreaterThan: stage(">"), IfStatStageEqualTo: stage("="), IfStatStageNotEqualTo: stage("!="),
  IfCurrentMoveKills: (n, to) => [["kills", value(n), to]], IfMoveKnown: shared.knows, IfMoveNotKnown: shared["!knows"], IfMoveEffectKnown: shared.knowsEffect, IfMoveEffectNotKnown: shared["!knowsEffect"],
  IfBattlerUnderEffect: (at, m, to) => [["mark", who(at), m.replace("CHECK_", ""), to]],
  Escape: shared.end, Dummy3E: () => [], Dummy3F: () => [],
  LoadHeldItem: shared.about("item"), LoadHeldItemEffect: shared.about("holds"), IfHeldItemEqualTo: third.if_holds_item, LoadGender: shared.about("gender"), LoadIsFirstTurnInBattle: shared.about("fresh"),
  LoadStockpileCount: shared.about("stockpile"), LoadBattleType: () => load("battle"), LoadRecycleItem: shared.about("spentItem"),
  LoadPowerOfLoadedMove: () => load("powerOf"), LoadEffectOfLoadedMove: () => load("effectOf"), LoadProtectChain: shared.about("guards"),
  IfLevel: third.if_level_cond, IfTargetIsNotTaunted: third.if_target_not_taunted, IfTargetIsPartner: third.if_target_is_ally, IfActivatedFlashFire: third.if_flash_fired,
  IfAttackerHasNoDamagingMoves: (to) => [["harmless", to]],
  IfFieldConditionsMask: (m, to) => [["field", m.replace("FIELD_CONDITION_", ""), to]], LoadSpikesLayers: (at, m) => load("layers", who(at), sideMark(m)),
  IfAnyPartyMemberIsWounded: (at, to) => [["teamHurt", who(at), to]], IfAnyPartyMemberUsedPP: (at, to) => [["teamTired", who(at), to]], LoadCurrentMovePP: () => load("pp"),
  LoadFlingPower: shared.about("fling"), IfCanUseLastResort: (at, to) => [["lastResort", who(at), to]], LoadDefenderLastUsedMoveClass: () => load("lastClass"),
  LoadBattlerSpeedRank: shared.about("speedRank"), LoadBattlerTurnCount: shared.about("turnsOut"),
  IfPartyMemberDealsMoreDamage: (n, to) => [["teamHitsHarder", value(n), to]], IfBattlerDealsMoreDamage: (at, n, to) => [["hitsHarder", who(at), value(n), to]], IfHasSuperEffectiveMove: (to) => [["superEffective", to]],
  SumPositiveStatStages: shared.about("raised"), DiffStatStages: (at, s) => load("stageGap", who(at), stat(s)), IfBattlerFainted: (at, to) => [["down", who(at), to]],
};

function compile(text, words, first) {
  // Leave the games' bugs in: these branches fix them.
  const lines = text.replace(/#ifdef BUGFIX([\s\S]*?)#else([\s\S]*?)#endif/g, "$2").replace(/#ifdef BUGFIX[\s\S]*?#endif/g, "").replace(/\/\*[\s\S]*?\*\//g, "").split("\n");
  const ops = [], labels = {}, tables = {}, flags = [];
  let open = [], table;
  for (const raw of lines) {
    const line = raw.replace(/(@|\/\/).*/, "").trim();
    if (!line || line.startsWith("#")) continue;
    const label = line.match(/^(\w+)::?$/)?.[1];
    if (label) {
      if (ops.length || label !== first) open.push(label);
      labels[label] = ops.length;
      table = undefined;
      continue;
    }
    const entry = line.match(/^(\.4byte|\.2byte|\.byte|TableEntry|LabelDistance)\s+(.+)$/);
    if (entry) {
      const what = entry[2].split(",")[0].trim();
      if (entry[1] === ".4byte" || entry[1] === "LabelDistance") flags.push(what);
      else if (what === "-1" || what === "TABLE_END") table = undefined;
      else {
        // A list with no end of its own runs on into the next one.
        for (const name of open) tables[name] ??= [];
        table ??= open;
        for (const name of open) tables[name].push(value(what));
      }
      if (what === "-1" || what === "TABLE_END") {
        for (const name of open) tables[name] ??= [];
        open = [];
      }
      continue;
    }
    if (line.startsWith(".")) continue;
    open = [];
    const [, name, rest] = line.match(/^(\S+)\s*(.*)$/);
    const read = words[name] ?? assert.fail("command " + name);
    ops.push(...read(...(rest ? rest.split(",").map((s) => s.trim()) : [])));
  }
  const starts = flags.map((name) => labels[name] ?? assert.fail(name));
  for (const op of ops) {
    if (["load", "score", "end"].includes(op[0])) continue;
    const to = labels[op.at(-1)];
    assert(to !== undefined && to < ops.length, "jump " + op);
    op[op.length - 1] = to;
    if (["in", "!in"].includes(op[0])) assert(tables[op[1]], "table " + op[1]);
  }
  const used = new Set(ops.filter((op) => ["in", "!in"].includes(op[0])).map((op) => op[1]));
  return { starts, ops, tables: Object.fromEntries(Object.entries(tables).filter(([name]) => used.has(name))) };
}

// What the scripts look up about moves, items and species.
const classes = { PHYSICAL: "physical", SPECIAL: "special", STATUS: "status" };
const cMoves = (text) => Object.fromEntries([...text.matchAll(/\[MOVE_(\w+)\] =\s*\{\s*\.effect = EFFECT_(\w+),\s*\.power = (\d+),\s*\.type = TYPE_(\w+)/g)].filter((m) => m[1] !== "NONE").map(([, name, effect, power, type]) => [moveID(name), [effect, Number(power), type.toLowerCase()]]));
const pair = (list) => list.map((a) => searchKey(a.trim().replace("ABILITY_", ""))).filter((a) => a !== "none");
const cSpecies = (text) => Object.fromEntries([...text.matchAll(/\[SPECIES_(\w+)\] =\s*\{([\s\S]*?)\n    \}/g)].flatMap(([, name, body]) => {
  const found = body.match(/\.abilities = \{(.*?)\}/);
  return found ? [[searchKey(name), pair(found[1].split(","))]] : [];
}));
const cItems = (text) => Object.fromEntries([...text.matchAll(/\[ITEM_(\w+)\] =\s*\{([\s\S]*?)\n    \}/g)].flatMap(([, name, body]) => {
  const effect = body.match(/\.holdEffect = HOLD_EFFECT_(\w+)/)?.[1];
  return effect && effect !== "NONE" ? [[searchKey(name), [effect]]] : [];
}));
const jsonItems = (text) => Object.fromEntries(JSON.parse(text).items.filter((i) => !/_NONE$/.test(i.holdEffect)).map((i) => [searchKey(i.itemId.replace("ITEM_", "")), [i.holdEffect.replace("HOLD_EFFECT_", "")]]));

const itemName = (text) => ({ ITEM_X_DEFEND: "X Defense", ITEM_X_SPECIAL: "X Sp. Atk", ITEM_GUARD_SPEC: "Guard Spec." })[text] ?? text.replace("ITEM_", "").toLowerCase().replace(/(^|_)(\w)/g, (_, gap, c) => (gap ? " " : "") + c.toUpperCase());
const gear = (list) => list.map((i) => i.trim()).filter((i) => i && i !== "ITEM_NONE").map(itemName);
const thirdFlags = ["CHECK_BAD_MOVE", "TRY_TO_FAINT", "CHECK_VIABILITY", "SETUP_FIRST_TURN", "RISKY", "PREFER_POWER_EXTREMES", "PREFER_BATON_PASS", "DOUBLE_BATTLE", "HP_AWARE", "TRY_SUNNY_DAY_START"];
const bits = (text, names, prefix) => (/^(0x)?[\dA-Fa-f]+$/.test(text) ? Number(text) : text.split("|").reduce((n, f) => {
  const at = names.indexOf(f.trim().replace(prefix, ""));
  assert(at >= 0, "flag " + f);
  return n | (1 << at);
}, 0));
const key = (name) => searchKey(name.replace(/^SPECIES_/, ""));
async function gen3(code, repo, file) {
  const parties = new Map([...(await fetched(code + "-parties.h", repo, "src/data/trainer_parties.h")).matchAll(/((?:s|g)(?:Trainer)?Party_\w+)\[\]\s*=\s*\{([\s\S]*?)\n\};/g)].map(([, name, body]) => [name, [...body.matchAll(/\.(?:lvl|level) = (\d+),\s*\.species = (\w+)/g)].map(([, level, species]) => [key(species), Number(level)])]));
  const text = await fetched(file, repo, code === "rs" ? "src/data/trainers_en.h" : "src/data/trainers.h");
  return [...text.matchAll(/\[TRAINER_(\w+)\] =\s*\{([\s\S]*?)\n    \}/g)].flatMap(([, who, body]) => {
    const party = parties.get(body.match(/\b((?:s|g)(?:Trainer)?Party_\w+)/)?.[1]);
    if (!party) return [];
    // FireRed's rematches at the Pokémon League go by class.
    return [{ who: who + " " + (body.match(/_\("(.*?)"\)/)?.[1] ?? ""), party, flags: bits(body.match(/\.aiFlags = (.*?),\n/)[1], thirdFlags, "AI_SCRIPT_"), items: gear(body.match(/\.items = \{(.*?)\}/)?.[1].split(",") ?? []) }];
  });
}
const gen4 = (list) => list.map(({ name, party, ai_flags, unkC, items }) => ({
  who: name.replace("{TRNAME}", ""),
  party: party.map((m) => [key(m.species), m.level]),
  flags: Array.isArray(ai_flags) ? bits(ai_flags.join("|") || "0", ["BASIC", "EVAL_ATTACK", "EXPERT", "SETUP_FIRST_TURN", "RISKY", "PRIORITIZE_EXTREMES", "BATON_PASS", "TAG_STRATEGY", "CHECK_HP", "WEATHER", "HARRASSMENT"], "AI_FLAG_") : (ai_flags ?? unkC),
  items: gear(items),
}));
async function platinum() {
  const file = `${cache}/tree-pokeplatinum.json`;
  if (!existsSync(file)) await writeFile(file, await (await fetch("https://api.github.com/repos/pret/pokeplatinum/git/trees/main?recursive=1")).text());
  const paths = JSON.parse(await readFile(file, "utf8")).tree.map((t) => t.path).filter((p) => /^res\/trainers\/data\/.*\.json$/.test(p));
  const wanted = paths.filter((p) => !/\/(youngster|lass|camper|picnicker|bug_catcher|fisherman|hiker|swimmer|tuber|sailor|ace_trainer|grunt|galactic_grunt)/.test(p));
  const out = [];
  for (let i = 0; i < wanted.length; i += 24) out.push(...(await Promise.all(wanted.slice(i, i + 24).map(async (p) => JSON.parse(await fetched("pt-" + p.split("/").at(-1), "pokeplatinum", p, "main"))))));
  return gen4(out.filter((t) => t.party?.length));
}

const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x)) && b.every((x) => a.includes(x));
const missing = [];
// The flags and items for each fight: one trainer, or two with the size of the first one's party.
function look(known, step, party) {
  const mine = party.map(([name, level]) => key(name) + level);
  const fits = known.filter((t) => same(mine, t.party.map(([name, level]) => name + level)));
  const named = fits.filter((t) => searchKey(t.who).includes(searchKey(step.split(/[ ·]/)[0])));
  if (!fits.length && step.includes(" & "))
    for (const a of known)
      for (const b of known) {
        const both = [...a.party, ...b.party];
        if (a.party.length && b.party.length && both.length === party.length && party.every(([name, level], i) => both[i][0] === key(name) && both[i][1] === level)) return [a.flags | b.flags, a.items, a.party.length, b.items];
      }
  const rows = (named.length ? named : fits).map((t) => [t.flags, t.items]);
  return new Set(rows.map((r) => JSON.stringify(r))).size === 1 ? rows[0] : undefined;
}
async function fights(game, known) {
  const trainers = JSON.parse(await readFile(`data/games/${game}/trainers.json`, "utf8"));
  const out = {};
  for (const [step, fight] of Object.entries(trainers)) {
    const rows = Object.entries(fight).map(([choice, party]) => [choice, look(known, step, party)]);
    for (const [choice, row] of rows) if (!row) missing.push([game, step, choice].join(" · "));
    const found = rows.filter(([, row]) => row);
    if (!found.length) continue;
    // One answer for every party of a fight is enough when they agree.
    out[step] = new Set(found.map(([, row]) => JSON.stringify(row))).size === 1 ? found[0][1] : Object.fromEntries(found);
  }
  return out;
}
await mkdir("data/ai", { recursive: true });
async function write(name, script, facts, games) {
  const trainers = {};
  for (const [game, known] of games) trainers[game] = await fights(game, known);
  for (const op of script.ops) if (["move", "!move"].includes(op[0])) assert(facts.moves[op[1]], "move " + op[1]);
  const effects = new Set(Object.values(facts.moves).map((m) => m[0]));
  for (const op of script.ops) if (["effect", "!effect"].includes(op[0])) if (!effects.has(op[1])) console.log(name, "no move has effect", op[1]);
  for (const [table, list] of Object.entries(script.tables)) for (const x of list) if (/^[A-Z]/.test(x) && !effects.has(x) && !Object.values(facts.items).some((i) => i[0] === x)) console.log(name, "nothing has", x, "from", table);
  const held = new Set(Object.values(facts.items).map((i) => i[0]));
  script.ops.forEach(([sign, n], i) => {
    if (sign !== "=" && sign !== "!=" && sign !== "in" && sign !== "!in") return;
    // Whatever was loaded last says what kind of name this is.
    const from = script.ops.slice(0, i).findLast((op) => op[0] === "load")?.[1];
    const names = [n].flatMap((x) => (sign.endsWith("in") ? script.tables[x] : [x])).filter((x) => typeof x === "string");
    if (from === "holds") for (const x of names) if (!held.has(x)) console.log(name, "nothing held has effect", x);
  });
  const lines = (list) => "[\n" + list.map((x) => JSON.stringify(x)).join(",\n") + "\n]";
  const rows = (all) => "{\n" + Object.entries(all).map(([k, v]) => JSON.stringify(k) + ":" + JSON.stringify(v)).join(",\n") + "\n}";
  await writeFile(`data/ai/${name}.json`, `{"starts":${JSON.stringify(script.starts)},\n"ops":${lines(script.ops)},\n"tables":${rows(script.tables)},\n"moves":${rows(facts.moves)},\n"items":${rows(facts.items)},\n"abilities":${rows(facts.abilities)},\n"trainers":${rows(trainers)}}\n`);
  console.log(name, script.ops.length, "steps", Object.keys(facts.moves).length, "moves", Object.keys(facts.items).length, "items", Object.keys(facts.abilities).length, "species", Object.entries(trainers).map(([g, t]) => g + " " + Object.keys(t).length).join(", "));
}

const emMoves = cMoves(await fetched("mv.h", "pokeemerald", "src/data/battle_moves.h"));
const emItems = cItems(await fetched("em-items.h", "pokeemerald", "src/data/items.h"));
const emSpecies = cSpecies(await fetched("em-sp.h", "pokeemerald", "src/data/pokemon/species_info.h"));
const ruby = await gen3("rs", "pokeruby", "rs-tr-en.h");
// Ruby and Emerald share their moves, items and species.
await write("ruby", compile(await fetched("rs-ai.s", "pokeruby", "data/battle_ai_scripts.s"), third, "BattleAIs"), { moves: emMoves, items: emItems, abilities: emSpecies }, [["ruby", ruby], ["sapphire", ruby]]);
await write("emerald", compile(await fetched("em-ai.s", "pokeemerald", "data/battle_ai_scripts.s"), third, "gBattleAI_ScriptsTable"), { moves: emMoves, items: emItems, abilities: emSpecies }, [["emerald", await gen3("em", "pokeemerald", "em-tr.h")]]);
const fire = await gen3("fr", "pokefirered", "fr-tr.h");
await write("firered", compile(await fetched("fr-ai.s", "pokefirered", "data/battle_ai_scripts.s"), third, "gBattleAI_ScriptsTable"),
  { moves: cMoves(await fetched("fr-mv.h", "pokefirered", "src/data/battle_moves.h")), items: jsonItems(await fetched("fr-items.json", "pokefirered", "src/data/items.json")), abilities: cSpecies(await fetched("fr-sp.h", "pokefirered", "src/data/pokemon/species_info.h")) },
  [["firered", fire], ["leafgreen", fire]]);
// HeartGold and SoulSilver's script is Platinum's, word for word. Diamond and Pearl's differs only
// in how it treats Speed-lowering attacks, in a part that none of their trainers use.
const [head, ...rows] = (await fetched("hg-items.csv", "pokeheartgold", "files/itemtool/itemdata/item_data.csv")).trim().split("\n").map((l) => l.split(","));
const column = (row, name) => row[head.indexOf(name)];
// The two disassemblies spell a few effects differently, but number them alike.
const spelled = (await fetched("pt-effects.txt", "pokeplatinum", "generated/move_battle_effects.txt", "main")).trim().split("\n").map((l) => l.replace("BATTLE_EFFECT_", ""));
const numbered = new Map([...(await fetched("hg-effects.h", "pokeheartgold", "include/constants/move_effects.h")).matchAll(/#define MOVE_EFFECT_(\w+)\s+(\d+)/g)].map(([, name, n]) => [name, spelled[n]]));
const holdNames = { FLINCH_CHANCE: "SOMETIMES_FLINCH", SPEED_DOWN: "PRIORITY_DOWN" };
const latest = {
  moves: Object.fromEntries(JSON.parse(await fetched("hg-waza.json", "pokeheartgold", "files/poketool/waza/waza_tbl.json")).moves.filter((m) => m.label !== "MOVE_NONE" && m.name).map((m) => [moveID(m.label.replace("MOVE_", "")), [numbered.get(m.effect.type.replace("MOVE_EFFECT_", "")) ?? assert.fail(m.effect.type), m.power, typeName(m.type), classes[m.class.replace("CATEGORY_", "")]]])),
  items: Object.fromEntries(rows.filter((r) => column(r, "holdEffect") !== "HOLD_EFFECT_NONE" || Number(column(r, "flingPower"))).map((r) => [searchKey(r[0].replace("ITEM_", "")), [((h) => holdNames[h] ?? h)(column(r, "holdEffect").replace("HOLD_EFFECT_", "")), Number(column(r, "flingPower"))]])),
  abilities: Object.fromEntries(JSON.parse(await fetched("hg-personal.json", "pokeheartgold", "files/poketool/personal/personal.json")).baseStats.map((s) => [searchKey(s.species), pair(s.abilities)])),
};
const diamond = gen4(JSON.parse(await fetched("dp-tr.json", "pokediamond", "files/poketool/trainer/trdata.json")).trdata);
const gold = gen4(JSON.parse(await fetched("hg-tr.json", "pokeheartgold", "files/poketool/trainer/trainers.json")).trainers);
await write("platinum", compile(await fetched("pt-script.s", "pokeplatinum", "src/battle/trainer_ai/script.s", "main"), fourth, "FlagTable"), latest,
  [["diamond", diamond], ["pearl", diamond], ["platinum", await platinum()], ["heartgold", gold], ["soulsilver", gold]]);
console.log(missing.length + " fights without a trainer:\n" + missing.join("\n"));
