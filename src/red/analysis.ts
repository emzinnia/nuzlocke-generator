import { tint } from "../utils/type-color.ts";
import { scoutControls } from "../battle/scout.ts";
import { allies, planFor, type Ally } from "../battle/team.ts";
import { beaten, speed as speedOf, type Plan, type Race } from "../battle/plan.ts";
import { battleRules, typeList } from "../battle/generations.ts";
import { hackOf } from "../games.ts";
import {
  coverage,
  hitRange,
  strongestHit,
  moveInfo,
  multiplier,
  opponentTeam,
  type Combatant,
} from "./battle.ts";
import { defaultVariant, isGuided, journeyFor, variants } from "../journey.ts";
import type { Game } from "../games.ts";
import type { Run } from "../run.ts";
import { artFor } from "../appearance.ts";
import "./analysis.css";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, label = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = label;
  return node;
}
// "Gardevoir-Mega" reads as "Mega Gardevoir".
const formeName = (m: Combatant) =>
  m.forme ? m.forme.replace(/^(.+)-(Mega|Primal|Ultra)(?:-([XY]))?$/, (_, name, kind, end) => [kind, name, end].filter(Boolean).join(" ")) : m.species;
const title = (m: Combatant) =>
  [m.name !== m.species ? m.name : null, formeName(m), "Lv. " + m.level].filter(Boolean).join(" · ");
const times = (n: number) => (n === 1 ? "one hit" : n + " hits");
// What happens at worst when these two meet, in a sentence.
export function describeRace(race: Race, mine: string, foe: string) {
  if (beaten(race))
    return `${mine} wins in ${times(race.turns!)} with ${race.move}, losing ${race.cost ? "at most " + race.cost + "%" : "no health"}.`;
  if (race.survives === 1) return `${foe} can KO ${mine} in one hit with ${race.answer}.`;
  if (race.result === "risky") return `${mine} usually wins with ${race.move}, but not with bad rolls.`;
  return race.move
    ? `${mine} needs ${times(race.turns!)} and can fall in ${times(race.survives!)}.`
    : `${mine} has no rated attack.`;
}
const factorText = (n?: number) => (n === undefined ? "—" : n + "×");

function tag(type: string) {
  const node = el("span", type, "type-tag");
  tint(node, type);
  return node;
}
function icon(mon: Combatant, large = false) {
  const image = new Image();
  image.alt = "";
  const art = artFor(mon.species, mon.details);
  function fallback() {
    image.onerror = null;
    image.className = "pixel";
    image.src = art.icon;
  }
  if (large && art.illustration) {
    image.onerror = fallback;
    image.src = art.illustration;
  } else fallback();
  return image;
}
function identity(mon?: Combatant) {
  const side = el("div", "", "fighter");
  if (!mon) {
    tint(side);
    const message = el("div");
    message.append(el("strong", "Empty party"), el("small", "Add a Pokémon to compare."));
    side.append(message);
    return side;
  }
  tint(side, mon.types[0]);
  const label = el("div");
  const pills = el("div", "", "typing");
  pills.append(...mon.types.map(tag));
  label.append(
    el(
      "small",
      (mon.name && mon.name !== mon.species ? mon.species + " · " : "") + "Lv. " + mon.level,
    ),
    el("strong", mon.name && mon.name !== mon.species ? mon.name : formeName(mon)),
    pills,
  );
  const extras = [mon.details?.ability, mon.details?.item].filter(Boolean);
  if (extras.length) label.append(el("small", extras.join(" · "), "extras"));
  side.append(label, icon(mon, true));
  return side;
}
function speed(a: Combatant, b: Combatant) {
  const delta = (speedOf(a) ?? NaN) - (speedOf(b) ?? NaN);
  if (!Number.isFinite(delta)) return "Unknown";
  return delta === 0 ? "Tie" : delta > 0 ? "Faster" : "Slower";
}
function statBars(left: Combatant | undefined, right: Combatant) {
  const stats = el("div", "", "duel-stats");
  for (const [i, key] of right.statNames.entries()) {
    const line = el("div");
    const a = left?.stats[i],
      b = right.stats[i];
    const max = Math.max(1, Number(a?.value) || 0, Number(b.value) || 0);
    function bar(stat?: typeof b) {
      const track = el("div", "", "stat-track");
      const fill = el("div");
      fill.style.width = Math.max(0, ((Number(stat?.value) || 0) / max) * 100) + "%";
      track.append(fill);
      return track;
    }
    function number(stat?: typeof b) {
      return el(
        "span",
        stat ? (stat.estimate ? "≈" : "") + stat.value : "—",
        Number(stat?.value) === max ? "higher" : "",
      );
    }
    line.append(number(a), bar(a), el("small", key), bar(b), number(b));
    stats.append(line);
  }
  return stats;
}
type Hit = ReturnType<typeof hitRange>;
function range(hit: Hit) {
  if (!hit) return "—";
  if (hit.min >= hit.hp) return "100%";
  const low = Math.floor((hit.min * 100) / hit.hp),
    high = Math.min(100, Math.floor((hit.max * 100) / hit.hp));
  if (low === 0 && hit.min > 0) return high <= 1 ? "<1%" : "<1–" + high + "%";
  return (low === high ? String(low) : low + "–" + high) + "%";
}
function moves(mon: Combatant, other?: Combatant) {
  const list = el("div", "", "move-list");
  const heading = el("h4", mon.species + " moves");
  if (mon.estimatedMoves) heading.append(el("small", "estimated"));
  list.append(heading);
  if (!mon.moves.length) list.append(el("small", "No moves recorded"));
  for (const name of mon.moves) {
    const move = moveInfo(name, mon.rules);
    const row = el("div", "", "move-row");
    const label = el("div");
    const top = el("div", name, "move-name");
    label.append(top);
    row.append(label);
    if (move) {
      const damaging = move.power > 1;
      const stab = damaging && mon.types.includes(move.type);
      const factor =
        damaging && other ? multiplier(move.type, other.types, mon.rules.gen) : undefined;
      top.prepend(tag(move.type));
      const details = [
        move.kind,
        damaging ? move.power + " BP" : null,
        move.accuracy ? move.accuracy + "%" : null,
        move.pp ? move.pp + " PP" : null,
        stab ? "STAB" : null,
      ];
      label.append(el("small", details.filter(Boolean).join(" · ")));
      if (factor !== undefined && other) {
        const hit = hitRange(mon, other, name);
        const result = el("div", "", "move-impact");
        result.append(el("strong", range(hit)), el("small", factorText(factor)));
        if (hit) {
          result.dataset.tooltip =
            hit.min + "–" + hit.max + " HP per hit · " + other.species + " has " + hit.hp + " HP";
          result.tabIndex = 0;
        }
        result.dataset.advantage = String(factor > 1 || (!!hit && hit.max >= hit.hp));
        row.append(result);
      }
    } else label.append(el("small", "Move unavailable in this generation"));
    list.append(row);
  }
  return list;
}
function defenses(mon: Combatant) {
  const side = el("div");
  const types = typeList(mon.rules.gen);
  side.append(el("h4", mon.species));
  if (!mon.types.length || !mon.types.every((t) => types.includes(t))) {
    side.append(el("small", "Unknown typing"));
    return side;
  }
  for (const n of [4, 2, 0.5, 0.25, 0, 1]) {
    const against = types.filter((t) => multiplier(t, mon.types, mon.rules.gen) === n);
    if (!against.length) continue;
    const line = el("div", "", "defenses");
    line.append(el("strong", factorText(n)), ...against.map(tag));
    side.append(line);
  }
  return side;
}
function outlook(left: Combatant, right: Combatant) {
  const line = el("div", "", "outlook");
  const diff = (speedOf(left) ?? NaN) - (speedOf(right) ?? NaN);
  if (Number.isFinite(diff))
    line.append(
      el(
        "strong",
        diff === 0
          ? "Speed tie"
          : (diff > 0 ? left.name || left.species : right.species) +
              " is faster by " +
              Math.abs(diff) +
              ".",
      ),
    );
  const incoming = strongestHit(right, left);
  const outgoing = strongestHit(left, right);
  const ohko = right.moves.find((name) => moveInfo(name, right.rules)?.kind === "OHKO");
  if (incoming && incoming.max >= incoming.hp)
    line.append(
      el(
        "span",
        incoming.name + " can KO " + (left.name || left.species) + " from full HP.",
        "risk",
      ),
    );
  else if (right.moves.includes("Bide"))
    line.append(el("span", "Bide can return double the damage taken.", "risk"));
  else if (ohko) line.append(el("span", "Watch for " + ohko + ", a one-hit KO move.", "risk"));
  else if (outgoing && outgoing.max >= outgoing.hp)
    line.append(el("span", outgoing.name + " can KO " + right.species + " from full HP.", "edge"));
  else if (incoming)
    line.append(el("span", incoming.name + " can take " + range(incoming) + " of your HP."));
  return line;
}
function duel(left: Combatant | undefined, right: Combatant, open: boolean) {
  const pair = el("div", "", "pair");
  pair.append(identity(left), el("b", "VS"), identity(right));
  const profiles = el("div", "", "profiles");
  if (left) profiles.append(moves(left, right));
  profiles.append(moves(right, left));
  const defense = el("details");
  defense.open = open;
  const sides = el("div", "", "profiles");
  if (left) sides.append(defenses(left));
  sides.append(defenses(right));
  defense.append(el("summary", "Defensive type matchups"), sides);
  return [pair, ...(left ? [outlook(left, right)] : []), statBars(left, right), profiles, defense];
}
const results = ["safe", "wins", "risky", "loses"];
function options(party: Ally[], foe: Combatant, races: Race[], choose: (id: string) => void) {
  const block = el("div", "", "bench");
  block.append(el("h3", "Against " + foe.species));
  const head = el("div", "", "switch-row");
  head.append(...["Strongest hit", "Deal", "Take", "Speed"].map((t) => el("small", t)));
  block.append(head);
  const rows = party.map((mon, i) => ({
    mon,
    race: races[i],
    out: strongestHit(mon, foe),
    incoming: strongestHit(foe, mon),
  }));
  // Safest first.
  rows.sort(
    (a, b) =>
      results.indexOf(a.race.result) - results.indexOf(b.race.result) ||
      (a.race.cost ?? 0) - (b.race.cost ?? 0) ||
      (b.out?.max ?? -1) - (a.out?.max ?? -1),
  );
  for (const { mon, race, out, incoming } of rows) {
    const row = el("button", "", "switch-row");
    row.dataset.id = mon.id;
    const label = el("span", mon.name || mon.species);
    label.append(el("small", out?.name ?? "No rated hit"));
    const dealt = el("span", range(out));
    const taken = el("span", range(incoming));
    if (out && out.max >= out.hp) dealt.className = "edge";
    if (incoming && incoming.max >= incoming.hp) taken.className = "risk";
    row.append(label, dealt, taken, el("span", speed(mon, foe)));
    row.dataset.result = race.result;
    row.dataset.tooltip = describeRace(race, mon.name || mon.species, foe.species);
    row.onclick = () => choose(mon.id);
    block.append(row);
  }
  return block;
}
const names = (list: string[]) =>
  list.length < 3 ? list.join(" and ") : list.slice(0, -1).join(", ") + " and " + list.at(-1);
const called = (m: Combatant) => m.name || m.species;
// How ready the party is, who to watch, and who could come off the bench.
export function verdict(plan: Plan, party: Combatant[], foes: Combatant[], bench: Combatant[]) {
  const box = el("div", "", "verdict");
  if (!party.length) return box;
  const all = plan.covered === foes.length;
  const head = el("strong", all ? "Your party can beat every opponent" : `Your party can beat ${plan.covered} of ${foes.length}`);
  box.dataset.ready = String(all);
  box.append(head);
  const deadly = plan.opponents.filter((o) => o.oneShots.length).sort((a, b) => b.oneShots.length - a.oneShots.length);
  const [fatal] = deadly;
  const others = deadly.length < 2 ? "" : deadly.length === 2 ? " Another opponent has a one-hit KO too." : ` ${deadly.length - 1} others have one-hit KOs too.`;
  if (fatal)
    box.append(
      el(
        "p",
        fatal.oneShots.length === party.length && party.length > 1
          ? `Their ${formeName(foes[fatal.opponent])} can KO anyone in your party in one hit.${others}`
          : `Their ${formeName(foes[fatal.opponent])} can KO ${names(fatal.oneShots.map((i) => called(party[i])))} in one hit.${others}`,
        "risk",
      ),
    );
  for (const { bench: index, covers } of plan.bench.slice(0, 2)) {
    const mon = bench[index];
    box.append(
      el("p", `${called(mon)} from your boxes beats ${names(covers.map((c) => foes[c.opponent].species))} at Lv. ${mon.level}.`, "edge"),
    );
  }
  return box;
}
// The same plan beside the fight in the timeline: a verdict, then the best answer to each opponent.
export function fightNotes(run: Run, step: string, choice: string, summary: HTMLElement, rows: HTMLElement[]) {
  const rules = battleRules(run.game);
  const party = allies(run, rules);
  const foes = opponentTeam(step, choice, run.game);
  if (!party.length || foes.length !== rows.length) return;
  const { bench, plan } = planFor(run, party, foes, rules);
  summary.replaceChildren(...verdict(plan, party, foes, bench).childNodes);
  summary.dataset.ready = String(plan.covered === foes.length);
  for (const [i, { best }] of plan.opponents.entries()) {
    const mine = best && party[best.member];
    const note = el("small", "", "answer");
    if (!best || !mine) continue;
    note.dataset.result = best.result;
    note.textContent = beaten(best)
      ? `${called(mine)} · ${best.turns === 1 ? "1 hit" : best.turns + " hits"}, −${best.cost}%`
      : best.result === "risky"
        ? `${called(mine)} · risky`
        : "No safe answer";
    note.dataset.tooltip = describeRace(best, called(mine), formeName(foes[i]));
    rows[i].querySelector("span")!.append(note);
  }
}
export function analysisPanel(
  dialog: HTMLDialogElement,
  trainerSprite: (step: string) => HTMLImageElement | undefined,
) {
  const opponent = dialog.querySelector<HTMLSelectElement>("#analysis-opponent")!;
  const starter = dialog.querySelector<HTMLSelectElement>("#analysis-starter")!;
  const content = dialog.querySelector<HTMLElement>(".analysis-content")!;
  const portrait = dialog.querySelector<HTMLElement>(".trainer-face")!;
  let selected = "",
    target = 0,
    view: "result" | "deal" | "take" = "result";
  let party: Ally[] = [];
  let plan: Plan;
  let fixedStarter: string | undefined;
  let run: Run;
  let listed: Game | undefined;
  function listFights() {
    if (listed === run.game) return;
    listed = run.game;
    const { steps, fights } = journeyFor(run.game);
    opponent.replaceChildren(...steps.filter((s) => fights[s]).map((s) => new Option(s, s)));
  }
  // Offer the parties this fight can have, keeping the current choice where it still applies.
  function listVariants(step: string) {
    const options = variants(journeyFor(run.game), step);
    const previous = starter.value;
    starter.replaceChildren(...options.map((name) => new Option("With " + name, name)));
    if (options.length)
      starter.value = options.includes(previous)
        ? previous
        : defaultVariant(journeyFor(run.game), step)!;
    return options;
  }
  const scout = scoutControls(dialog, () => {
    target = 0;
    if (dialog.open) render();
  });
  dialog.querySelector<HTMLButtonElement>("#close-analysis")!.onclick = () => dialog.close();
  dialog.addEventListener("click", (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      dialog.close();
  });
  opponent.onchange = starter.onchange = () => {
    target = 0;
    render();
    content.scrollTop = 0;
  };

  function render() {
    const step = opponent.value;
    const guided = isGuided(run) && scout.story;
    const choices = guided ? listVariants(step) : [];
    const known = !!fixedStarter && choices.includes(fixedStarter);
    const face = guided ? trainerSprite(step) : undefined;
    opponent.hidden = !guided;
    portrait.hidden = !face;
    starter.hidden = !choices.length || known;
    portrait.replaceChildren(...(face ? [face] : []));
    party = allies(run, scout.rules);
    const team = guided
      ? opponentTeam(step, known ? fixedStarter! : starter.value, run.game)
      : scout.team();
    const planned = planFor(run, party, team, scout.rules);
    plan = planned.plan;
    if (target >= team.length) target = 0;
    if (!party.some((m) => m.id === selected)) selected = party[0]?.id ?? "";
    const board = el("div", "", "coverage-board");
    const controls = el("div", "", "coverage-mode");
    const grid = el("div", "", "team-grid");
    grid.style.setProperty("--count", String(team.length));
    const detail = el("div", "", "duel");
    const hint = el("small");
    if (party.length) board.append(verdict(plan, party, team, planned.bench), controls);
    board.append(grid);
    if (party.length) board.append(hint);
    const hack = scout.rules.hack && hackOf(scout.rules.hack);
    const note = el(
      "small",
      (run.game.startsWith("legends-") ||
      run.game.startsWith("lets-go-") ||
      ["xd", "colosseum"].includes(run.game)
        ? "Standard generation approximation. "
        : "") +
        "Worst case for you: your lowest damage against their highest, from full HP, without critical hits, boosts, status or weather. " +
            (hack
              ? "Damage comes from the Radical Red Showdown calculator. Opponents’ levels assume you’re at the level cap."
              : "Trainers’ IVs are assumed perfect from Gen III.") +
            " ≈ marks estimated stats.",
      "assumptions",
    );
    content.classList.toggle("scouting", !party.length);
    content.replaceChildren(board, detail);
    if (party.length) content.append(note);
    const cells: HTMLButtonElement[] = [];
    const sprites: HTMLButtonElement[] = [];
    let active = -1;
    function compare() {
      const index = party.findIndex((m) => m.id === selected);
      for (const [i, cell] of cells.entries())
        cell.ariaPressed = String(i === index * team.length + target);
      for (const [i, sprite] of sprites.entries())
        sprite.ariaPressed = String(i === target || (i === team.length + index && index >= 0));
      const open = detail.querySelector("details")?.open ?? false;
      detail.replaceChildren(...duel(party[index], team[target], open));
      if (active !== target && party.length) {
        active = target;
        content.querySelector(".bench")?.remove();
        content.insertBefore(
          options(party, team[target], plan.races.map((row) => row[target]), (id) => {
            selected = id;
            compare();
          }),
          note,
        );
      }
      for (const button of content.querySelectorAll<HTMLButtonElement>(".bench button"))
        button.ariaPressed = String(button.dataset.id === selected);
    }
    function pick(mon: Combatant, choose: () => void, ally = false) {
      const button = el("button", "", ally ? "ally" : "foe");
      button.ariaLabel = title(mon);
      button.dataset.tooltip = "";
      button.onclick = () => {
        choose();
        compare();
      };
      button.append(icon(mon));
      if (ally || team.length < 4) button.append(el("span", mon.name || mon.species));
      sprites.push(button);
      grid.append(button);
    }
    function draw() {
      cells.length = sprites.length = 0;
      const incoming = view === "take";
      grid.dataset.incoming = String(incoming);
      hint.textContent =
        view === "result"
          ? "Hits to win at worst · ~ depends on rolls · ✕ KO’d in one hit"
          : "Highest type multiplier per pair. Select a matchup.";
      grid.replaceChildren(el("small", party.length ? "Your party" : "Opponent"));
      team.forEach((m, j) => pick(m, () => (target = j)));
      for (const [i, a] of party.entries()) {
        pick(a, () => (selected = a.id), true);
        team.forEach((b, j) => {
          const from = incoming ? b : a,
            to = incoming ? a : b;
          const cell = el("button", "", "match-cell");
          if (view === "result") {
            const race = plan.races[i][j];
            cell.textContent = beaten(race) ? String(race.turns) : race.result === "risky" ? "~" : race.survives === 1 ? "✕" : "–";
            cell.dataset.result = race.survives === 1 && !beaten(race) ? "fatal" : race.result;
            cell.ariaLabel = title(a) + " vs. " + title(b) + " · " + describeRace(race, a.name || a.species, b.species);
          } else {
            const best = coverage(from, to);
            cell.textContent = factorText(best?.factor);
            cell.dataset.factor = String(best?.factor);
            cell.ariaLabel =
              title(from) +
              " vs. " +
              title(to) +
              " · " +
              (best ? best.name + " " + factorText(best.factor) : "No rated attack");
          }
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
    for (const [key, label] of [
      ["result", "Matchups"],
      ["deal", "Your attacks"],
      ["take", "Their attacks"],
    ] as const) {
      const button = el("button", label);
      button.ariaPressed = String(view === key);
      button.onclick = () => {
        view = key;
        for (const child of controls.children) child.ariaPressed = String(child === button);
        draw();
      };
      controls.append(button);
    }
    draw();
  }
  function update(next: Run, knownStarter?: string) {
    run = next;
    if (isGuided(run)) listFights();
    scout.update(run, !dialog.open);
    fixedStarter = knownStarter;
    render();
  }
  function show(next: Run, step: string, knownStarter?: string, preview?: string) {
    run = next;
    if (isGuided(run)) {
      listFights();
      opponent.value = step;
      const options = listVariants(step);
      starter.value = options.find((name) => name === preview) ??
        defaultVariant(journeyFor(run.game), step) ??
        "";
    }
    target = 0;
    view = "result";
    selected = "";
    update(next, knownStarter);
    dialog.showModal();
    content.scrollTop = 0;
  }
  return { show, update };
}
