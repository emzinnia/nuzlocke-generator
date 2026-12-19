import {
  combatant,
  coverage,
  moveInfo,
  multiplier,
  opponentTeam,
  statNames,
  types,
  type Combatant,
} from "./battle.ts";
import type { Member } from "../run.ts";
import { artFor } from "../appearance.ts";
import "./analysis.css";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, label = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = label;
  return node;
}
function icon(mon: Combatant) {
  const image = new Image();
  image.src = artFor(mon.species, mon.details).icon;
  image.alt = "";
  return image;
}
const title = (m: Combatant) =>
  [m.name !== m.species ? m.name : null, m.species, "Lv. " + m.level].filter(Boolean).join(" · ");
const factorText = (n?: number) => (n === undefined ? "—" : n + "×");
function effectiveness(n?: number) {
  const value = el("strong", factorText(n));
  if (n !== undefined) value.className = n > 1 ? "effective" : n < 1 ? "resisted" : "";
  return value;
}
function profile(mon: Combatant, other?: Combatant) {
  const section = el("div", "", "move-list");
  section.append(el("h4", mon.species + " · Moves" + (mon.estimatedMoves ? " (estimated)" : "")));
  if (!mon.moves.length) section.append(el("small", "No moves recorded"));
  for (const name of mon.moves) {
    const info = moveInfo(name);
    const row = el("div");
    const label = el("div");
    label.append(el("span", name));
    if (info) {
      const damage = info.power > 1;
      const stab = damage && mon.types.includes(info.type);
      label.append(
        el("small", [info.type, info.kind, stab ? "STAB" : null].filter(Boolean).join(" · ")),
      );
      const detail = el("div");
      if (damage && other) detail.append(effectiveness(multiplier(info.type, other.types)));
      detail.append(
        el(
          "small",
          [damage ? info.power + " BP" : null, info.accuracy + "%", info.pp + " PP"]
            .filter(Boolean)
            .join(" · "),
        ),
      );
      row.append(label, detail);
    } else {
      label.append(el("small", "No Red move data"));
      row.append(label);
    }
    section.append(row);
  }
  if (mon.types.length && mon.types.every((t) => types.includes(t))) {
    section.append(el("h4", mon.species + " · Defense"));
    for (const n of [4, 2, 0.5, 0.25, 0, 1]) {
      const against = types.filter((t) => multiplier(t, mon.types) === n);
      if (!against.length) continue;
      const line = el("div", "", "defenses");
      line.append(effectiveness(n), el("span", against.join(", ")));
      section.append(line);
    }
  }
  return section;
}
function pair(left: Combatant | undefined, right: Combatant) {
  const body = el("div", "", "duel");
  const heads = el("div", "", "pair");
  for (const mon of [left, right]) {
    const heading = el("div");
    if (mon) {
      heading.append(
        icon(mon),
        el("strong", mon.name || mon.species),
        el(
          "small",
          (mon.name && mon.name !== mon.species ? mon.species + " · " : "") + "Lv. " + mon.level,
        ),
        el("small", mon.types.join(" / ") || "Unknown type"),
      );
    } else heading.append(el("small", "Add a Pokémon to your party to compare."));
    heads.append(heading);
  }
  heads.firstChild!.after(el("b", "VS"));
  body.append(heads);
  const stats = el("div", "", "duel-stats");
  for (const [i, key] of statNames.entries()) {
    const line = el("div");
    function cell(mon?: Combatant) {
      const stat = mon?.stats[i];
      return el("span", stat ? (stat.estimate ? "≈" : "") + stat.value : "—");
    }
    const a = cell(left),
      b = cell(right);
    const delta = Number(left?.stats[i].value) - Number(right.stats[i].value);
    if (delta > 0) a.className = "higher";
    if (delta < 0) b.className = "higher";
    line.append(a, el("small", key), b);
    stats.append(line);
  }
  body.append(stats);
  if (left?.stats.some((s) => s.estimate))
    body.append(el("small", "≈ Estimated at this level without training."));
  const profiles = el("div", "", "profiles");
  if (left) profiles.append(profile(left, right));
  profiles.append(profile(right, left));
  body.append(profiles);
  return body;
}
export function analysisPanel(root: HTMLElement) {
  let selected = "",
    target = 0,
    last = "",
    incoming = false;
  return (members: Member[], step: string, starter: string) => {
    const party = members.map((m) => ({ ...combatant(m), id: m.id }));
    const team = opponentTeam(step, starter);
    if (!team.length) {
      root.replaceChildren();
      return;
    }
    if (last !== step + starter) target = 0;
    last = step + starter;
    if (!party.some((m) => m.id === selected)) selected = party[0]?.id ?? "";
    const heading = el("h3", "Your party vs. " + step);
    const controls = el("div", "", "coverage-mode");
    const grid = el("div", "", "team-grid");
    const detail = el("div");
    grid.style.setProperty("--count", String(team.length));
    root.replaceChildren(heading);
    if (party.length)
      root.append(controls, el("small", "Best move multiplier per pair. Select a matchup."));
    root.append(grid, detail);
    const cells: HTMLButtonElement[] = [];
    const sprites: HTMLButtonElement[] = [];
    function compare() {
      const index = party.findIndex((m) => m.id === selected);
      for (const [i, cell] of cells.entries())
        cell.ariaPressed = String(i === index * team.length + target);
      for (const [i, sprite] of sprites.entries())
        sprite.classList.toggle(
          "chosen",
          i === target || (i === team.length + index && index >= 0),
        );
      detail.replaceChildren(pair(party[index], team[target]));
    }
    function pick(mon: Combatant, choose: () => void) {
      const button = el("button");
      button.ariaLabel = title(mon);
      button.dataset.tooltip = "";
      button.onclick = () => {
        choose();
        compare();
      };
      button.append(icon(mon));
      sprites.push(button);
      grid.append(button);
    }
    function draw() {
      cells.length = sprites.length = 0;
      grid.replaceChildren(el("span", "VS"));
      team.forEach((m, j) => pick(m, () => (target = j)));
      for (const a of party) {
        pick(a, () => (selected = a.id));
        team.forEach((b, j) => {
          const from = incoming ? b : a,
            to = incoming ? a : b;
          const best = coverage(from, to);
          const cell = el("button", "", "match-cell");
          cell.append(effectiveness(best?.factor));
          cell.ariaLabel =
            title(from) +
            " vs. " +
            title(to) +
            " · " +
            (best ? best.name + " " + factorText(best.factor) : "No rated attack");
          cell.dataset.tooltip = "";
          cell.onclick = () => {
            selected = a.id;
            target = j;
            compare();
          };
          cells.push(cell);
          grid.append(cell);
        });
      }
      compare();
    }
    for (const [i, label] of ["Your attacks", "Their attacks"].entries()) {
      const button = el("button", label);
      button.ariaPressed = String(incoming === !!i);
      button.onclick = () => {
        incoming = !!i;
        for (const child of controls.children) child.ariaPressed = String(child === button);
        draw();
      };
      controls.append(button);
    }
    draw();
  };
}
