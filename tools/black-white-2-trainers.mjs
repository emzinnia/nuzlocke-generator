// Rebuild with node tools/black-white-2-trainers.mjs <pokebw2 checkout>.
// fuddlesworth/pokebw2 0d9be105b563c48dbff260a1e8d2e127f91ae35b
// src/pml/pml_trainer_tool.c, TrainerUtil_LoadParty and TrainerUtil_SetupPkm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import dex from "../data/core/pokemon.json" with { type: "json" };
import { unovaStats, writeTrainerStats } from "./unova-trainers.mjs";

// res/field/scripts/<zone>.s gives the trainer IDs. Leaders and the League
// switch to another trainer in Challenge Mode, even for identical rosters.
// For Hugh and the Memory Link rematches the first ID is the Snivy variant,
// followed by Tepig and Oshawott. Multi Battles use both opponents' IDs.
const battles = {
  "Hugh · Aspertia City": ["aspertia_city", 161],
  "Hugh · Floccesy Ranch": ["floccesy_ranch_2", 166],
  Cheren: ["aspertia_city_gym", 156, 764],
  Roxie: ["virbank_city_gym_2", 157, 765],
  "Colress · Route 4": ["route_4", 358],
  Burgh: ["castelia_city_gym_2", 154, 766],
  Elesa: ["nimbasa_city_gym", 153, 767],
  Clay: ["driftveil_city_gym", 158, 768],
  Skyla: ["mistralton_city_gym", 155, 769],
  "Hugh · Undella Town": ["undella_town", 378],
  "Zinzolin & Grunt · Lacunosa Town": ["lacunosa_town", [704, 705]],
  Drayden: ["opelucid_city_gym", 159, 770],
  "Zinzolin · Opelucid City": ["opelucid_city", 584],
  "Shadow Triad · Opelucid City": ["opelucid_city", 583],
  "Zinzolin & Grunt · Plasma Frigate": ["plasma_frigate_5", [347, 797]],
  Marlon: ["humilau_city_gym", 160, 771],
  "Zinzolin · Plasma Frigate": ["plasma_frigate_13", 497],
  "Shadow Triad · Plasma Frigate": ["plasma_frigate_6", 348],
  "Shadow Triad · Plasma Frigate 2": ["plasma_frigate_6", 499],
  "Shadow Triad · Plasma Frigate 3": ["plasma_frigate_6", 498],
  Ghetsis: ["giant_chasm_6", 345],
  "Colress · Plasma Frigate": ["plasma_frigate_4", 344],
  "Hugh · Victory Road": ["victory_road_16", 684],
  Shauntal: ["pokemon_league_5", 38, 772],
  Marshal: ["pokemon_league_7", 39, 774],
  Grimsley: ["pokemon_league_6", 40, 773],
  Caitlin: ["pokemon_league_8", 41, 775],
  Iris: ["pokemon_league_9", 341, 776],
  Alder: ["floccesy_town_2", 582],
  "Hugh · Undella Town 2": ["undella_town", 693],
  "Bianca · Route 1 rematch": ["route_1", 706],
  Cilan: ["striaton_city_2", 496],
  Chili: ["striaton_city_2", 494],
  Cress: ["striaton_city_2", 495],
  "Cheren · Route 5 rematch": ["route_5", 709],
  "Hugh · Driftveil City rematch": ["driftveil_city_6", 696],
  "Shadow Triad · Icirrus City": ["icirrus_city", 687],
  "Shadow Triad · Icirrus City 2": ["icirrus_city", 688],
  "Shadow Triad · Icirrus City 3": ["icirrus_city", 689],
  "Shauntal · Pokémon League rematch": ["pokemon_league_5", 143, 777],
  "Marshal · Pokémon League rematch": ["pokemon_league_7", 144, 779],
  "Grimsley · Pokémon League rematch": ["pokemon_league_6", 145, 778],
  "Caitlin · Pokémon League rematch": ["pokemon_league_8", 146, 780],
  "Iris · Pokémon League rematch": ["pokemon_league_9", 536, 781],
  "Colress · Plasma Frigate rematch": ["plasma_frigate_4", 813],
  "N · N’s Castle 2": ["ns_castle_5", 782],
  "N · N’s Castle 3": ["ns_castle_5", 783],
  "N · N’s Castle 4": ["ns_castle_5", 784],
  "N · N’s Castle 5": ["ns_castle_5", 785],
  Cynthia: ["undella_town_3", 456],
};

function constants(root, name) {
  // The first entry sets the counter to zero and the rest are sequential.
  const rows = readFileSync(join(root, "generated", name + ".txt"), "utf8")
    .replace(/#.*$/gm, "").split("\n").map((line) => line.trim()).filter(Boolean);
  return rows.map((line, i) => {
    const [key, value] = line.split(/\s*=\s*/);
    assert.equal(Number(value ?? i), i, line);
    return key;
  });
}

function source(root) {
  const read = (path) => JSON.parse(readFileSync(join(root, "res", path + ".json"), "utf8"));
  const trainers = constants(root, "trainers");
  const classes = constants(root, "trainer_classes");
  const species = constants(root, "species");
  function load(id) {
    const file = trainers[id].replace(/^TRAINER_/, "").toLowerCase();
    const data = read("trainers/data/" + file);
    const trainerClass = classes.indexOf(data.class);
    assert(trainerClass >= 0, data.class);
    return data.party.map((mon) => {
      const number = species.indexOf(mon.species);
      assert(dex[number - 1], mon.species);
      const { level, difficulty } = mon;
      assert(Number.isInteger(difficulty) && difficulty >= 0 && difficulty <= 255, file);
      return { name: dex[number - 1], level, stats: unovaStats(id, trainerClass, number, level, difficulty) };
    });
  }

  return (game, step, key, party) => {
    const base = step.replace(" · Challenge Mode", "");
    const hard = base !== step;
    const battle = base === "N · N’s Castle" ? ["ns_castle_5", game === "black-2" ? 5 : 6] : battles[base];
    assert(battle, step);
    const [zone, normal, challenge = normal] = battle;
    const ids = hard ? challenge : normal;
    const offset = { 0: 0, Snivy: 0, Tepig: 1, Oshawott: 2 }[key];
    assert.notEqual(offset, undefined, key);
    const left = (Array.isArray(ids) ? ids : [ids + offset]).flatMap(load);
    assert.equal(left.length, party.length, step);
    // adjustPkmLvForChallengeKeys adds the zone's level boost after stats
    // and personality are set. Match by species and battle level, in guide order.
    const boost = hard ? read("field/zones/" + zone).easy_level : 0;
    return party.map(([name, level]) => {
      const i = left.findIndex((m) => m.name === name && m.level + boost === level);
      assert(i >= 0, `${game}: ${step} ${key}, ${name} Lv. ${level}`);
      const [mon] = left.splice(i, 1);
      return hard ? [...mon.stats, mon.level] : mon.stats;
    });
  };
}

if (import.meta.main) {
  if (!process.argv[2]) throw Error("Give the path to the pokebw2 checkout.");
  const stats = source(process.argv[2]);
  for (const game of ["black-2", "white-2"])
    writeTrainerStats(game, (step, key, party) => stats(game, step, key, party));
}
