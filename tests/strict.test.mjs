import { test } from "node:test";
import { moveTypeIn } from "../src/hacks.ts";
import assert from "node:assert/strict";
import { command, newRun } from "../src/api.ts";
import { changedRun, conflicts, createRun, validChange } from "../src/library.ts";
import { derived, displayMember, fixedGender, schemaFor, strictIssue } from "../src/game-schema.ts";
import { games } from "../src/games.ts";
import { journeyFor, splitForm } from "../src/journey.ts";
import { moveID } from "../src/move-catalog.ts";
import { decodeSave, encodeSave } from "../src/save.ts";

const strict = (game) => schemaFor({ game, strict: true });
function runWith(game, species, details = {}) {
  const member = { id: "m", species, name: species, level: 50, slot: 1, details, versions: {} };
  return { id: "r", game, strict: true, members: [member], boxes: [], activity: [] };
}
const issue = (game, species, field, value, details) =>
  strictIssue(runWith(game, species, details), { id: "e", runId: "r", member: "m", field, value, base: "" });
const learns = (game, species, move, details) => !issue(game, species, "move1", move, details);

test("every game has a complete schema that fits its own guide", () => {
  const counts = { red: 151, crystal: 251, emerald: 386, colosseum: 386, platinum: 493, white: 649, y: 721 };
  Object.assign(counts, { moon: 802, "ultra-moon": 807, "lets-go-eevee": 153, sword: 664, "legends-arceus": 242 });
  for (const game of Object.keys(games)) {
    const schema = strict(game);
    if (counts[game]) assert.equal(schema.species.length, counts[game], game);
    assert.equal(new Set(schema.fields).size, schema.fields.length);
    const { gen } = games[game];
    for (const [name, list] of Object.entries(schema.learnsets)) {
      assert.ok(list.length, game + " " + name);
      assert.equal(new Set(list.map(moveID)).size, list.length, game + " " + name);
      for (const move of list) assert.ok(moveTypeIn(game, move, gen), game + " " + move);
    }
    if (schema.abilities)
      for (const name of schema.species) assert.ok(schema.abilities[name]?.length, game + " " + name);
    // Anything the guide lets a player catch must be allowed, where it was caught.
    const { encounters } = journeyFor(game);
    for (const [area, methods] of Object.entries(encounters)) {
      if (area !== "Starter") assert.ok(schema.locations.includes(area), game + " " + area);
      for (const [method, found] of Object.entries(methods)) {
        assert.ok(schema.methods.includes(method), game + " " + method);
        for (const key of Object.keys(found)) {
          const { species, form } = splitForm(key);
          assert.ok(schema.species.includes(species), game + " " + key);
          if (form) assert.equal(issue(game, species, "form", form), undefined, game + " " + key);
        }
      }
    }
  }
});

test("fixed genders use the game's roster and leave Pokémon with male and female forms open", () => {
  const black = strict("black");
  for (const [species, gender] of [
    ["Vullaby", "Female"], ["Mandibuzz", "Female"], ["Rufflet", "Male"], ["Braviary", "Male"],
    ["Nidoran♀", "Female"], ["Nidoran♂", "Male"], ["Magnemite", "Genderless"], ["Ditto", "Genderless"],
  ]) assert.equal(fixedGender(black, species), gender, species);
  for (const [game, species] of [
    ["black", "Oshawott"], ["black", "Pikachu"], ["x", "Meowstic"], ["sword", "Indeedee"],
    ["scarlet", "Oinkologne"], ["legends-arceus", "Basculegion"],
  ]) {
    assert.ok(strict(game).species.includes(species));
    assert.equal(fixedGender(strict(game), species), undefined, species);
  }
  assert.equal(fixedGender(strict("x"), "Flabébé"), "Female");
  assert.equal(fixedGender(strict("crystal"), "Magnemite"), "Genderless");
  assert.equal(fixedGender(strict("crystal"), "Vullaby"), undefined);
  assert.equal(fixedGender(strict("red"), "Nidoran♀"), undefined);
  assert.equal(fixedGender(undefined, "Vullaby"), undefined);
  assert.equal(fixedGender(black, "constructor"), undefined);
});

test("edits with a fixed gender check both field versions and only apply to the new species", () => {
  const empty = createRun(newRun({ game: "black", strict: true, guided: true }));
  const run = changedRun(empty, command(empty, { action: "add", species: "Pikachu" }));
  const member = run.members[0].id;
  const edit = command(run, { action: "set", member, field: "species", value: "Vullaby" });
  assert.ok(validChange(edit));
  assert.ok(!conflicts(run, edit));
  for (const [field, value] of [["species", "Rufflet"], ["gender", "Male"]]) {
    const newer = changedRun(run, command(run, { action: "set", member, field, value }));
    assert.ok(conflicts(newer, edit));
  }
  const withValues = values => ({ ...edit, members: [{ ...edit.members[0], values }] });
  assert.ok(conflicts(run, withValues({ species: "Vullaby", gender: "Male" })));
  assert.ok(!validChange(withValues({ species: "Vullaby", level: 55 })));
  assert.ok(!validChange({ ...edit, boxes: [] }));
});

test("Strict mode can show an older catch's fixed gender without rewriting its save", () => {
  const run = runWith("black", "Vullaby");
  const member = run.members[0];
  delete member.details;
  assert.equal(displayMember(run, member).details.gender, "Female");
  assert.equal(member.details, undefined);
  assert.equal(displayMember({ ...run, strict: false }, member).details, undefined);
  member.details = { gender: "Custom" };
  assert.equal(displayMember(run, member).details.gender, "Custom");
});

test("learnsets follow the version, form, earlier stages, tutors, eggs and gifts", () => {
  const can = [
    ["red", "Raichu", "Thunder Shock"],
    ["crystal", "Dratini", "Extreme Speed"], // Dragon's Den gift
    ["gold", "Pikachu", "Hidden Power Fire"],
    ["emerald", "Snorlax", "Rock Slide"], // Battle Frontier tutor
    ["emerald", "Shedinja", "Swords Dance"], // Kept from Ninjask
    ["firered", "Charizard", "Blast Burn"],
    ["xd", "Cyndaquil", "Blast Burn"], // Mt. Battle gift
    ["colosseum", "Bayleef", "Shadow Rush"],
    ["xd", "Lugia", "Shadow Blast"],
    ["platinum", "Rotom", "Overheat", { form: "Heat" }],
    ["platinum", "Smeargle", "Spore"],
    ["omega-ruby", "Pikachu", "Meteor Mash"], // Cosplay Pikachu
    ["moon", "Marowak", "Flame Charge", { form: "Alolan" }],
    ["lets-go-pikachu", "Pikachu", "Zippy Zap"],
    ["legends-arceus", "Voltorb", "Energy Ball"], // Hisui only has its own Voltorb
    ["sword", "Obstagoon", "Obstruct"],
    ["sword", "Sirfetch'd", "Brave Bird"],
    ["scarlet", "Pikachu", "Volt Tackle"],
    ["x", "Meowstic", "Stored Power", { gender: "Female" }],
  ];
  for (const [game, species, move, details] of can)
    assert.ok(learns(game, species, move, details), `${game} ${species} ${move}`);
  const cannot = [
    ["red", "Pikachu", "Surf"],
    ["ruby", "Snorlax", "Rock Slide"],
    ["gold", "Dratini", "Extreme Speed"],
    ["colosseum", "Pidgey", "Shadow Rush"],
    ["ruby", "Bayleef", "Shadow Rush"],
    ["platinum", "Rotom", "Overheat"],
    ["platinum", "Smeargle", "Chatter"],
    ["moon", "Marowak", "Will-O-Wisp"],
    ["x", "Pikachu", "Meteor Mash"],
    ["sword", "Persian", "Metal Claw", { form: "Alolan" }],
    ["emerald", "Torchic", "Roost"],
  ];
  for (const [game, species, move, details] of cannot)
    assert.ok(!learns(game, species, move, details), `${game} ${species} ${move}`);
  assert.match(issue("lets-go-pikachu", "Pikachu", "move1", "Roost"), /in Let’s Go, Pikachu!$/);
});

test("fields and limits follow each generation", () => {
  const has = (game, field) => strict(game).fields.includes(field);
  assert.deepEqual(["red", "gold", "ruby"].map((g) => has(g, "ability")), [false, false, true]);
  assert.deepEqual(["red", "gold", "lets-go-eevee", "legends-arceus", "legends-za"].map((g) => has(g, "item")), [false, true, false, false, true]);
  assert.deepEqual(["gold", "colosseum", "legends-za", "violet"].map((g) => has(g, "egg")), [true, false, false, true]);
  assert.deepEqual(["sword", "scarlet", "legends-za"].map((g) => has(g, "teraType")), [false, true, false]);
  assert.deepEqual(["scarlet", "legends-arceus", "legends-za"].map((g) => has(g, "alpha")), [false, true, true]);
  assert.equal(issue("emerald", "Gengar", "ability", "Levitate"), undefined);
  assert.ok(issue("moon", "Gengar", "ability", "Levitate"));
  assert.ok(issue("emerald", "Gengar", "ability", "Cursed Body"));
  assert.ok(issue("platinum", "Pikachu", "ability", "Lightning Rod")); // Hidden abilities began in Gen V
  assert.ok(issue("ruby", "Pikachu", "item", "Life Orb"));
  assert.ok(issue("emerald", "Pikachu", "item", "Mint Berry"));
  assert.equal(issue("gold", "Pikachu", "item", "Mint Berry"), undefined);
  assert.equal(issue("ultra-sun", "Pikachu", "item", "Firium Z"), undefined);
  assert.equal(issue("colosseum", "Pikachu", "item", "Light Ball"), undefined);
  assert.ok(issue("sword", "Pikachu", "item", "Venusaurite"));
  assert.equal(issue("legends-za", "Pikachu", "item", "Venusaurite"), undefined);
  assert.equal(issue("scarlet", "Pikachu", "item", "Booster Energy"), undefined);
  assert.ok(issue("shining-pearl", "Pikachu", "item", "Assault Vest"));
  assert.equal(issue("shining-pearl", "Pikachu", "item", "Life Orb"), undefined);
  assert.ok(issue("emerald", "Pikachu", "ball", "Dusk Ball"));
  assert.equal(issue("legends-arceus", "Pikachu", "ball", "Gigaton Ball"), undefined);
  assert.ok(issue("legends-arceus", "Pikachu", "Atk EV", "11"));
  assert.ok(issue("lets-go-eevee", "Pikachu", "Atk EV", "201"));
  assert.equal(issue("emerald", "Pikachu", "Atk EV", "255"), undefined);
  assert.ok(issue("emerald", "Charizard", "form", "Mega"));
  assert.equal(issue("x", "Charizard", "form", "Mega-X"), undefined);
});

test("Gen II derives its shared Special values and saves stay readable", () => {
  const details = { "Atk IV": "15", "Def IV": "12", "Spe IV": "3", "SpA IV": "0", "SpA EV": "9", "SpD IV": "7" };
  const run = runWith("crystal", "Eevee", details);
  assert.equal(derived(strict("crystal"), "HP IV", details), "10");
  assert.ok(issue("crystal", "Eevee", "SpD IV", "3"));
  const shown = displayMember(run, run.members[0]).details;
  assert.deepEqual([shown["HP IV"], shown["SpD IV"], shown["SpD EV"]], ["10", "0", "9"]);
  const save = (game) => ({
    title: "T", game, strict: true, activity: [], boxes: [{ id: "0", name: "Box 1" }],
    members: [{ id: "m", species: "Eevee", name: "Eevee", level: 5, slot: 1 }],
  });
  for (const [game, version] of [["red", 12], ["crystal", 14], ["legends-za", 14]]) {
    const bytes = encodeSave(save(game));
    assert.equal(bytes[4], version);
    assert.deepEqual([decodeSave(bytes).game, decodeSave(bytes).strict], [game, true]);
  }
});
