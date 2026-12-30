import type { AreaStep, FightStep, GameDefinition, Opponent, Starter } from "../game-definition.ts";
import { games, hackOf, type Game } from "../games.ts";
import natures from "../../data/core/natures.json" with { type: "json" };
import { check, collection, el, field, group, heading, hint, levels, number, pick, rows, text, tokens } from "./fields.ts";

export function basics(def: GameDefinition) {
  const node = el("section");
  const options: [string, string][] = (Object.keys(games) as Game[])
    .filter((id) => !hackOf(id)).map((id) => [id, games[id].name]);
  let follow = !def.id;
  const slug = text("Game ID", def.id, s => { def.id = s; follow = false; }, "coral-bay", "", 64);
  const title = text("Game name", def.name, s => {
    def.name = s;
    if (follow) {
      def.id = s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      slug.querySelector("input")!.value = def.id;
    }
  }, "Coral Bay", "", 48);
  const note = el("textarea");
  note.rows = 2;
  note.maxLength = 480;
  note.value = def.notes ?? "";
  note.placeholder = "Describe the game or any limits to its coverage.";
  note.oninput = () => {
    if (note.value.trim()) def.notes = note.value.trim().replace(/\s*\n\s*/g, " ");
    else delete def.notes;
  };
  node.append(
    group(title, text("Version", def.version, s => def.version = s, "1.0", "", 32)),
    group(pick("Based on", def.base, options, s => def.base = s as Game), slug),
    group(...(["region", "mode", "by"] as const).map((key, i) => text(["Region", "Mode", "Author"][i], def[key], s => {
      if (s) def[key] = s;
      else delete def[key];
    }, "Optional", "", 64))),
    field("Public notes", note),
    heading("Starters"),
    hint("For a guided run, add a starter and a route stop. For a Pokédex alone, leave both empty."),
    rows<Starter>("Starter", def.starters, () => ({ species: "", level: 5 }), (row) => group(
      pokemon(row), number("Level", row.level, n => row.level = n),
    ), { limit: 64, sortable: true })
  );
  return node;
}

export const pokemon = (mon: { species: string }) =>
  text("Pokémon", mon.species, s => mon.species = s, "Species or form", "species", 32);
export const areaNames = (def: GameDefinition) => def.steps.flatMap(s => "encounters" in s && s.area ? [s.area] : []);

function encounterPage(def: GameDefinition, step: AreaStep) {
  const node = el("div");
  let linked = step.area;
  const name = text("Area name", step.area, s => {
    // Carry the renamed area to its trainers and map pins.
    const before = linked;
    if (before && s && !areaNames(def).includes(s)) {
      for (const other of def.steps) if ("trainer" in other && other.area === before) other.area = s;
      for (const map of def.maps ?? []) for (const pin of map.places) if (pin.area === before) pin.area = s;
      linked = s;
    }
    step.area = s;
  }, "Route 1", "", 80);
  const totals = hint("");
  totals.setAttribute("role", "status");
  function sum() {
    const groups = new Map<string, { sum: number; total: number; entered: number }>();
    for (const { method, rate } of step.encounters) {
      const row = groups.get(method) ?? { sum: 0, total: 0, entered: 0 };
      row.total++;
      if (rate !== undefined) {
        row.sum += rate;
        row.entered++;
      }
      groups.set(method, row);
    }
    const rated = [...groups].filter(([, row]) => row.entered);
    totals.textContent = rated.map(([key, row]) => key + " " + Number(row.sum.toFixed(2)) + "% / 100%" +
      (row.entered !== row.total ? " · missing rates" : "")).join(" · ");
    totals.classList.toggle("maker-warning", rated.some(([, row]) => row.entered !== row.total || Math.abs(row.sum - 100) >= .01));
    totals.hidden = !rated.length;
  }
  node.append(group(name, check("Optional stop", step.optional, on => step.optional = on)),
    heading("Wild Pokémon and gifts"),
    hint("Use levels like 2–5 or 2, 4, 6. For each method, fill in rates totalling 100% or leave them all blank."),
    totals, rows<AreaStep["encounters"][number]>("Encounter", step.encounters, () => ({
      method: step.encounters.at(-1)?.method || "Grass", species: "", levels: [5],
    }), row => {
      const traded = text("Asked for in trade", row.give?.join(", "), s => {
        if (s) row.give = tokens(s);
        else delete row.give;
      }, "Any, or separate names with commas");
      traded.hidden = row.method !== "Trade" && !row.give;
      const method = text("Method", row.method, s => {
        row.method = s;
        traded.hidden = s !== "Trade" && !row.give;
      }, "Grass", "methods", 60);
      const line = el("div");
      line.append(group(pokemon(row), method), group(
        text("Levels", row.levels.join(", "), s => row.levels = levels(s), "2–5"),
        number("Rate (%)", row.rate, n => {
          if (Number.isNaN(n)) delete row.rate;
          else row.rate = n;
        }, 0, 100, "Unknown", "any"),
      ), traded);
      return line;
    }, { limit: 512, changed: sum }));
  node.addEventListener("input", sum);
  sum();
  return node;
}

function teammate(mon: Opponent) {
  const node = el("div");
  const extra = el("details");
  extra.append(el("summary", "Ability, item, nature and stats"),
    group(...(["ability", "item"] as const).map((key, i) => text(i ? "Item" : "Ability", mon[key], s => {
      if (s) mon[key] = s;
      else delete mon[key];
    }, "Optional", "", 32))),
    pick("Nature", mon.nature ?? "", [["", "Unspecified"], ...natures], s => {
      if (s) mon.nature = s;
      else delete mon.nature;
    }),
    hint("HP, Attack, Defense, Speed, Special Attack and Special Defense"),
    group(...(["ivs", "evs"] as const).map(key => text(key === "ivs" ? "IVs" : "EVs", mon[key]?.join(", "), s => {
      if (s) mon[key] = tokens(s).map(Number);
      else delete mon[key];
    }, key === "ivs" ? "31, 31, 31, 31, 31, 31" : "0, 0, 0, 0, 0, 0")))
  );
  node.append(group(pokemon(mon), number("Level", mon.level, n => mon.level = n)),
    text("Moves", mon.moves?.join(", "), s => {
      if (s) mon.moves = tokens(s);
      else delete mon.moves;
    }, "Up to four moves, separated by commas"), extra);
  return node;
}

function trainerPage(def: GameDefinition, step: FightStep) {
  const node = el("div");
  const cap = number("Level cap", step.cap ?? undefined, n => {
    if (Number.isNaN(n)) delete step.cap;
    else step.cap = n;
  }, 1, 100, "Auto");
  cap.querySelector("input")!.disabled = step.cap === null;
  node.append(
    group(text("Trainer", step.trainer, s => step.trainer = s, "Leader or rival", "", 60),
      pick("Location", step.area ?? "", [["", "Unspecified"], ...areaNames(def)], s => {
        if (s) step.area = s;
        else delete step.area;
      })),
    group(text("Badge", step.badge, s => {
      if (s) step.badge = s;
      else delete step.badge;
    }, "Optional", "", 40), cap),
    group(check("No cap", step.cap === null, on => {
      const control = cap.querySelector("input")!;
      control.disabled = on;
      if (on) step.cap = null;
      else if (control.value) step.cap = control.valueAsNumber;
      else delete step.cap;
    }), check("Double battle", step.double, on => step.double = on),
    check("Optional stop", step.optional, on => step.optional = on)),
    hint("Auto uses the highest level on this team."), heading("Team"),
    rows<Opponent>("Opponent", step.team, () => ({ species: "", level: 5 }), teammate, { limit: 6, sortable: true }));
  return node;
}

export function route(def: GameDefinition) {
  return collection<GameDefinition["steps"][number]>("Route stop", def.steps,
    [["Area", () => ({ area: "", encounters: [{ species: "", method: "Grass", levels: [5] }] })],
      ["Trainer", () => ({ trainer: "", team: [{ species: "", level: 10 }] })]],
    step => "trainer" in step ? "Battle · " + (step.trainer || "New trainer") : step.area || "New area",
    step => "trainer" in step ? trainerPage(def, step) : encounterPage(def, step),
    { move: true, limit: 768, empty: "Add an encounter area or a trainer battle. Use the arrows to arrange your walkthrough." });
}
