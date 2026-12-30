import { fullName, type DefinitionDex, type DexMove, type DexSpecies } from "../definition-dex.ts";
import { check, collection, el, field, group, heading, hint, number, pick, rows, text, tokens } from "./fields.ts";
import { pokemon } from "./route.ts";

function baseStats(mon: DexSpecies) {
  const grid = group();
  const fields = [["hp", "HP"], ["atk", "Attack"], ["def", "Defense"], ["spa", "Sp. Atk"],
    ["spd", "Sp. Def"], ["spe", "Speed"]] as const;
  function draw() {
    grid.hidden = !mon.baseStats;
    grid.replaceChildren(...fields.map(([key, label]) =>
      number(label, mon.baseStats?.[key], n => mon.baseStats![key] = n, 1, 255)));
  }
  grid.classList.add("maker-stats");
  const box = el("section");
  box.append(check("Set all six base stats", !!mon.baseStats, on => {
    if (!on) delete mon.baseStats;
    else mon.baseStats = { hp: NaN, atk: NaN, def: NaN, spa: NaN, spd: NaN, spe: NaN };
    draw();
  }), grid);
  draw();
  return box;
}

function species(mon: DexSpecies) {
  const node = el("section");
  node.append(group(
    text("Species", mon.name, s => mon.name = s, "Pikachu", "species", 32),
    text("Form", mon.form, s => {
      if (s) mon.form = s;
      else delete mon.form;
    }, "Optional", "", 28),
    number("Dex no.", mon.number, n => {
      if (Number.isNaN(n)) delete mon.number;
      else mon.number = n;
    }, 1, 99999, "Auto")),
    hint("New species need types and base stats. Leave fields blank to inherit the original values."),
    text("Types", mon.types?.join(", "), s => {
      if (s) mon.types = tokens(s);
      else delete mon.types;
    }, "Water, Ice", "types"),
    baseStats(mon)
  );
  for (const key of ["abilities", "moves"] as const) {
    const name = key === "abilities" ? "Abilities" : "Learnable moves";
    const control = text(name, mon[key]?.join(", "), s => {
      if (s) mon[key] = tokens(s);
      else delete mon[key];
    }, "Separate names with commas", key === "moves" ? "moves" : "");
    const clear = check(key === "moves" ? "Only use level moves" : "No inherited abilities",
      mon[key]?.length === 0, on => {
        if (on) mon[key] = [];
        else delete mon[key];
        const box = control.querySelector("input")!;
        box.disabled = on;
        box.value = "";
      });
    control.querySelector("input")!.disabled = mon[key]?.length === 0;
    node.append(control, clear);
  }
  const level = mon.levelMoves ?? [];
  const evo = mon.evolutions ?? [];
  for (const [title, existing, list, block, update] of [
    ["Level moves", mon.levelMoves, level, rows("Level move", level, () => ({
      level: level.at(-1)?.level ?? 1, move: "",
    }), row => group(number("At level", row.level, n => row.level = n, 0),
      text("Move name", row.move, s => row.move = s, "Tackle", "moves", 32)), { sortable: true, limit: 512 }),
    () => { mon.levelMoves = level; }],
    ["Evolutions", mon.evolutions, evo, rows<typeof evo[number]>("Evolution", evo, () => ({ species: "" }),
      row => group(pokemon(row), text("Requirement", row.method, s => {
        if (s) row.method = s;
        else delete row.method;
      }, "Level 16", "", 100)), { limit: 32 }), () => { mon.evolutions = evo; }],
  ] as const) {
    const specify = check("Replace inherited list", !!existing, on => {
      if (on) update();
      else if (list === level) delete mon.levelMoves;
      else delete mon.evolutions;
      block.hidden = !on;
    });
    block.hidden = !existing;
    node.append(heading(title), specify, block);
  }
  return node;
}

export function pokedex(dex: DefinitionDex) {
  const node = el("section");
  node.append(pick("Strict mode roster", dex.mode, [["extend", "Extend the base game"], ["only", "Listed species and forms only"]],
    s => dex.mode = s as DefinitionDex["mode"]),
    collection<DexSpecies>("Entry", dex.species ??= [], [["Pokémon", () => ({ name: "" })]],
      row => fullName(row) || "New Pokémon", species,
      { limit: 2400, empty: "Add a species, change an existing one or give a Pokémon a new form." }));
  return node;
}

export function moves(dex: DefinitionDex) {
  const node = el("section");
  node.append(collection<DexMove>("Move", dex.moves ??= [],
    [["Move", () => ({ name: "", type: "Normal", category: "Physical", power: 40, accuracy: 100, pp: 20 })]],
    row => row.name || "New move", row => {
      const box = el("section");
      const power = number("Power", row.power, n => row.power = n, 0, 999);
      const field = power.querySelector("input")!;
      field.disabled = row.category === "Status";
      box.append(group(text("Name", row.name, s => row.name = s, "Ice Beam", "moves", 32),
        text("Type", row.type, s => row.type = s, "Ice", "types", 20)),
        pick("Category", row.category, ["Physical", "Special", "Status"], s => {
          row.category = s as DexMove["category"];
          field.disabled = s === "Status";
          if (field.disabled) {
            row.power = 0;
            field.value = "0";
          }
        }), group(power, number("Accuracy", row.accuracy, n => row.accuracy = n, 0),
          number("PP", row.pp, n => row.pp = n, 1, 64)), hint("Use 0 accuracy for moves that always hit."));
      return box;
    }, { limit: 1500, empty: "Add new moves here, then include them in your Pokémon’s learnsets." }),
    heading("Held items"),
    text("Extra items", dex.items?.join(", "), s => {
      if (s) dex.items = tokens(s);
      else delete dex.items;
    }, "Separate names with commas"));
  return node;
}

export function types(dex: DefinitionDex) {
  const node = el("section");
  node.append(heading("Type colors"),
    rows("Type", dex.types ??= [], () => ({ name: "", color: "#337d83" }), row => {
      const color = el("input");
      color.type = "color";
      color.value = row.color;
      color.oninput = () => row.color = color.value;
      return group(text("Type name", row.name, s => row.name = s, "Prism", "", 20), field("Color", color));
    }, { limit: 20 }), heading("Type matchups"), hint("Adjust each direction separately. A new type starts neutral."),
    rows("Matchup", dex.matchups ??= [], () => ({ attack: "", defense: "", factor: 2 }),
      row => group(text("Attack", row.attack, s => row.attack = s, "Fire", "types", 20),
        text("Defense", row.defense, s => row.defense = s, "Grass", "types", 20),
        pick("Multiplier", String(row.factor), [["0", "×0"], ["0.5", "×½"], ["1", "×1"], ["2", "×2"]],
          s => row.factor = Number(s))), { limit: 1600 }));
  return node;
}
