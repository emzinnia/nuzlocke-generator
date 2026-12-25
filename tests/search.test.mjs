import { test } from "node:test";
import assert from "node:assert/strict";
import { newRun } from "../src/api.ts";
import { search } from "../src/api-data.ts";
import { rosterCsv } from "../src/csv.ts";
import { createRun } from "../src/library.ts";
import { searchRoster } from "../src/search.ts";

const versions = { name: "", level: "", slot: "", species: "" };
const mon = (id, species, name, level, slot, details, box) => ({ id, species, name, level, slot, versions, ...(details && { details }), ...(box && { box }) });
const run = {
  ...createRun(newRun({ game: "scarlet", title: "S" })),
  boxes: [{ id: "0", name: "Boxed", version: "" }, { id: "dead", name: "Dead", version: "" }],
  members: [
    mon("a", "Gyarados", "Bruce", 36, 1, { move1: "Ice Beam", move2: "Waterfall", item: "Mystic Water", nature: "Adamant", shiny: "1", gender: "Male", metLevel: "5" }),
    mon("b", "Farfetch'd", "Leek", 20, 2, { ability: "Keen Eye", gender: "Female", met: "Route 24", notes: "Loves the ice cave" }),
    mon("c", "Ho-Oh", "Ho-Oh", 45, 0),
    mon("d", "Flabébé", ":)", 10, 0, { type2: "Water" }, "dead"),
    mon("e", "Raichu", "Volt", 34, 3, { form: "Alolan", teraType: "Ice" }),
  ],
};
const find = (query) => searchRoster(run, query).join("");

test("roster search matches names, species and fields", () => {
  for (const [query, ids] of [
    ["", "abcde"], ["  ", "abcde"], ["br", "a"], ["GYA", "a"], ["rados", ""], ["farfetchd", "b"], ["farfetch’d", "b"], ["ho-oh", "c"], ["oh", "c"],
    ["flabebe", "d"], ['":)"', "d"], ["*oh", "c"], ["r?ichu", "e"], ["*rad*", "a"],
    ["type:water", "ad"], ["type:psychic", "e"], ["type: water", "ad"], ["type=flying", "abc"], ['move:"ice beam"', "a"], ["move:beam", "a"],
    ["gender:m", "a"], ["gender:male", "a"], ["sex:f", "b"], ["item:*", "a"], ["tera:ice", "e"], ["form:alolan", "e"], ["notes:ice", "b"], ["met:24", "b"],
    ["shiny:yes", "a"], ["shiny:no", "bcde"], ["shiny!=yes", "bcde"], ["box:party", "abe"], ["box:dead", "d"], ["status!=x", "abcde"], ["game:scarlet", "abcde"],
    ["level:20", "b"], ["level!=20", "acde"], ["lv>34", "ac"], ["lvl>=34", "ace"], ["level<20", "d"], ["level<=20", "bd"], ["level:20..36", "abe"], ["level!=20..36", "cd"], ["metlevel:5", "a"], ["metlevel<5", ""],
    ["type:water !box:dead", "a"], ["type:water AND box:dead", "d"], ["type:water -shiny:yes", "d"], ["NOT type:water", "bce"],
    ["type:water | tera:ice", "ade"], ["type:water OR tera:ice level<35", "ade"], ["(type:water | tera:ice) level<35", "de"], ["!(type:water | tera:ice)", "bc"], ["!!bruce", "a"],
  ]) assert.equal(find(query), ids, query);
});

test("roster search explains mistakes", () => {
  for (const [query, message] of [
    ["typoe:dark", /Try type\./], ["zzz:1", /no “zzz” field\.$/], ["type:", /Add a value after type:/], ["level:high", /Use a number for level/], ["nature>3", /isn’t a number/],
    ["shiny:maybe", /shiny:yes/], ['"ice', /Close the quote/], ["(a", /Close the parenthesis/], ["a)", /“\)”/], ["|", /isn’t expected/], ["a |", /Finish/], ["!", /Finish/], ["()", /isn’t expected/], ["x".repeat(201), /under 200/],
  ]) assert.throws(() => search(run, query), (e) => e.status === 422 && message.test(e.message), query);
  assert.throws(() => search(run), { status: 422 });
});

test("no search can stall or crash", () => {
  const slow = { ...run, members: [mon("a", "Mew", "Mew", 5, 1, { notes: "a".repeat(2000) })] };
  const start = performance.now();
  for (const q of ["notes:" + "*a".repeat(95) + "b", "notes:" + "?*".repeat(95) + "b"]) assert.deepEqual(searchRoster(slow, q), []);
  assert(performance.now() - start < 1000);
  let seed = 7;
  const next = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const bits = ["(", ")", "|", "!", "-", '"', ":", ">=", "type", "level", "a", "*", " ", "OR ", "NOT ", "5..9", "é", "."];
  for (let i = 0; i < 5000; i++) {
    const q = Array.from({ length: next(14) }, () => bits[next(bits.length)]).join("");
    try { search(run, q); } catch (e) { assert.equal(e.status, 422, `${q}: ${e.stack}`); }
  }
});

test("CSV has the party and boxes, quotes text and disarms formulas", () => {
  const odd = structuredClone(run);
  odd.members[1].name = '=HYPERLINK("x")';
  odd.members[0].details.notes = 'One, "two"\nthree';
  odd.members[4].details.linkedId = "red/pidgey";
  const csv = rosterCsv(odd);
  const [head] = csv.split("\r\n");
  assert.match(head, /^Location,Name,Species,Level,Primary type,Second type,Shiny,/);
  assert(!head.includes("Alpha") && !head.includes("Linked Pokémon"));
  assert.match(csv, /\r\nParty,Bruce,Gyarados,36,Water,Flying,Yes,/);
  assert.match(csv, /"One, ""two""\nthree"/);
  assert(csv.includes(`Party,"'=HYPERLINK(""x"")",Farfetch'd,20`));
  assert.match(csv, /\r\nDead,:\),Flabébé,10,Fairy,Water/);
  assert.equal(rosterCsv({ ...run, members: [] }), "Location,Name,Species,Level,Primary type,Second type\r\n");
});
