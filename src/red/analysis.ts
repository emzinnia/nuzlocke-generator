import { tint } from "../utils/type-color.ts";
import { scoutControls } from "../battle/scout.ts";
import { allies, type Ally } from "../battle/team.ts";
import { lead, speed } from "../battle/plan.ts";
import { boostFactor, facing, fieldOptions, isStatus, statuses, type BoostStat, type FieldState, type Side, type Tweak } from "../battle/conditions.ts";
import { isDouble } from "../battle/doubles.ts";
import { modernStats, typeList } from "../battle/generations.ts";
import { engineFor } from "../battle/engine.ts";
import { games, hackOf, type Game } from "../games.ts";
import { hitRange, koChance, moveInfo, multiplier, opponentTeam, strongestHit, unlistedIVs, type Combatant } from "./battle.ts";
import { defaultVariant, isGuided, journeyFor, variants } from "../journey.ts";
import { moveChoices, moveID } from "../move-catalog.ts";
import { fieldSprite, typeSymbol } from "../profile-sprites.ts";
import { autocomplete, type Suggestion } from "../ui/autocomplete.ts";
import type { DetailKey } from "../profile.ts";
import type { Run } from "../run.ts";
import { artFor } from "../appearance.ts";
import natures from "../../data/core/natures.json" with { type: "json" };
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
const called = (m: Combatant) => m.name || formeName(m);
const title = (m: Combatant) =>
  [m.name !== m.species ? m.name : null, formeName(m), "Lv. " + m.level].filter(Boolean).join(" · ");
const factorText = (n?: number) => (n === undefined ? "—" : n + "×");

function tag(type: string) {
  const node = el("span", type, "type-tag");
  tint(node, type);
  return node;
}
function icon(mon: Combatant) {
  const image = new Image();
  image.alt = "";
  image.className = "sprite";
  image.src = artFor(mon.species, mon.details).icon;
  return image;
}
type Hit = ReturnType<typeof hitRange>;
function range(hit: Hit) {
  if (!hit) return "—";
  const low = Math.floor((hit.min * 1000) / hit.hp) / 10,
    high = Math.floor((hit.max * 1000) / hit.hp) / 10;
  return (low === high ? String(low) : low + "–" + high) + "%";
}
// Whole numbers, for the small cells of the grid.
const brief = (hit: Hit) => {
  if (!hit) return "—";
  const [low, high] = [hit.min, hit.max].map((n) => Math.min(999, Math.floor((n * 100) / hit.hp)));
  return low === high ? String(low) : low + "–" + high;
};
function defenses(mon: Combatant) {
  const side = el("div");
  const types = typeList(mon.rules.gen);
  side.append(el("h4", formeName(mon)));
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

const sideNames = {
  stealthRock: ["Stealth Rock", "Rock"],
  spikes: ["Spikes", "Ground"],
  reflect: ["Reflect", "Fighting"],
  lightScreen: ["Light Screen", "Electric"],
  auroraVeil: ["Aurora Veil", "Ice"],
  tailwind: ["Tailwind", "Flying"],
  helpingHand: ["Helping Hand", "Normal"],
} as const;
const weathers: Record<string, string> = { Sun: "Fire", Rain: "Water", Sand: "Rock", Hail: "Ice", Snow: "Ice" };
const terrains: Record<string, string> = { Electric: "Electric", Grassy: "Grass", Misty: "Fairy", Psychic: "Psychic" };
// A switch for one condition, marked with the type it goes with.
function chip(label: string, type: string, on: boolean, toggle: () => void) {
  const button = el("button", "", "condition");
  button.type = "button";
  button.ariaPressed = String(on);
  tint(button, type);
  const mark = el("i");
  const symbol = typeSymbol(type);
  if (symbol) {
    const image = new Image();
    image.alt = "";
    image.src = symbol;
    mark.append(image);
  }
  button.append(mark, label);
  button.onclick = toggle;
  return button;
}
type Who = "party" | "opponents";
// Drops what no longer says anything, so an untouched fight has nothing to reset.
function tidy<T extends object>(value: T): T {
  for (const key of Object.keys(value) as (keyof T)[]) {
    const v = value[key] as unknown;
    if (v === undefined || v === false || v === 0 || (v && typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)) delete value[key];
  }
  return value;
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
    target = 0;
  let party: Ally[] = [],
    foes: Combatant[] = [];
  // The same teams as recorded, to show what a condition changed.
  let basis: Record<Who, Combatant[]> = { party: [], opponents: [] };
  let field: FieldState = {};
  let tweaks: Record<Who, Record<string, Tweak>> = { party: {}, opponents: {} };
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
  // A new opponent starts from a clear field. What was tried on the party stays.
  const usual = (): FieldState => (isGuided(run) && scout.story && isDouble(run.game, opponent.value) ? { double: true } : {});
  function newFight() {
    target = 0;
    field = usual();
    tweaks.opponents = {};
  }
  // Another opponent is a new fight, and other rules may lack what was being tried. Another level
  // changes neither.
  let facingNow = "",
    rulesNow = "";
  function settle() {
    const next = [run.id, scout.opponent, scout.story && opponent.value].join(),
      rules = [run.id, scout.rules.engine, scout.rules.gen].join();
    if (rules !== rulesNow) tweaks.party = {};
    if (next !== facingNow || rules !== rulesNow) newFight();
    facingNow = next;
    rulesNow = rules;
  }
  const scout = scoutControls(dialog, () => {
    if (!run) return;
    settle();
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
    newFight();
    render();
    content.scrollTop = 0;
  };

  const index = () => party.findIndex((m) => m.id === selected);
  const mon = (who: Who): Combatant | undefined => (who === "party" ? party[index()] : foes[target]);
  const recorded = (who: Who) => basis[who][who === "party" ? index() : target];
  const key = (who: Who) => (who === "party" ? selected : String(target));
  function change(who: Who, next: (tweak: Tweak) => Tweak) {
    tweaks[who][key(who)] = tidy(next(structuredClone(tweaks[who][key(who)] ?? {})));
    tidy(tweaks[who]);
    render();
  }
  function setDetail(who: Who, name: DetailKey, value: string) {
    const was = recorded(who)?.details?.[name] ?? "";
    change(who, (t) => {
      const details = { ...t.details };
      if (value === was) delete details[name];
      else details[name] = value;
      return { ...t, details };
    });
  }

  // The controls stay in place while the fight changes around them, so typing is never cut off.
  const strip = el("div", "", "teams");
  const mine = el("div", "", "team"),
    theirs = el("div", "", "team");
  mine.role = theirs.role = "group";
  mine.ariaLabel = "Your party";
  theirs.ariaLabel = "Opponents";
  strip.append(mine, theirs);
  const pair = el("div", "", "pair");
  const order = el("p", "", "turn-order");
  const conditions = el("div", "", "conditions");
  conditions.role = "group";
  conditions.ariaLabel = "Field";
  const corners = el("div", "", "corners");
  const board = el("section", "", "board");
  const defense = el("details", "", "type-defense");
  const defenseSides = el("div", "", "corners");
  defense.append(el("summary", "Type matchups"), defenseSides);
  const note = el("small", "", "assumptions");
  content.append(strip, pair, order, conditions, corners, board, defense, note);

  function corner(who: Who) {
    const box = el("section", "", "corner");
    box.dataset.side = who;
    const moves = el("div", "", "move-list");
    const heading = el("h4");
    moves.append(heading);
    const rows = Array.from({ length: 4 }, (_, i) => {
      const row = el("div", "", "move-row");
      const type = el("span", "", "move-type");
      const input = el("input");
      input.name = "move";
      input.maxLength = 60;
      input.placeholder = "Add a move";
      input.ariaLabel = (who === "party" ? "Your move " : "Their move ") + (i + 1);
      const info = el("small", "", "move-facts");
      const impact = el("div", "", "move-impact");
      const track = el("div", "", "damage-track");
      row.append(type, input, impact, info, track);
      moves.append(row);
      const commit = () => {
        const now = mon(who)?.moves ?? [];
        const value = input.value.trim();
        if (!mon(who) || value === (now[i] ?? "")) return;
        const list = [...now];
        if (value) list[Math.min(i, list.length)] = value;
        else list.splice(i, 1);
        const original = recorded(who)?.moves ?? [];
        change(who, (t) => ({ ...t, moves: list.join() === original.join() ? undefined : list }));
      };
      input.onblur = commit;
      input.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing && !e.defaultPrevented) input.blur();
      };
      return { row, type, input, info, impact, track };
    });

    const setup = el("div", "", "setup");
    const labeled = (text: string, control: HTMLElement, className = "") => {
      const label = el("label", text, className);
      label.append(control);
      setup.append(label);
      return label;
    };
    const health = el("input");
    health.type = "range";
    health.min = "1";
    health.max = "100";
    const healthLabel = labeled("HP", health, "health");
    const healthText = el("output");
    healthLabel.append(healthText);
    health.oninput = () => change(who, (t) => ({ ...t, hp: health.valueAsNumber === 100 ? undefined : health.valueAsNumber }));
    const text = (name: "item" | "ability", label: string) => {
      const input = el("input");
      input.name = name;
      input.maxLength = 60;
      input.placeholder = "None";
      const image = new Image();
      image.alt = "";
      image.className = "sprite";
      const holder = labeled(label, input, "with-icon");
      holder.append(image);
      input.onblur = () => {
        const value = input.value.trim();
        if (mon(who) && value !== (mon(who)!.details?.[name] ?? "")) setDetail(who, name, value);
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.isComposing && !e.defaultPrevented) input.blur();
      });
      return { holder, input, image };
    };
    const item = text("item", "Held item"),
      ability = text("ability", "Ability");
    const select = (label: string, options: [string, string][], pick: (value: string) => void) => {
      const control = el("select");
      control.append(...options.map(([value, name]) => new Option(name, value)));
      control.onchange = () => pick(control.value);
      return { holder: labeled(label, control), control };
    };
    const nature = select("Nature", [["", "Neutral"], ...natures.filter((n) => n !== "None").map((n): [string, string] => [n, n])], (value) => setDetail(who, "nature", value));
    const status = select("Status", [["", "Healthy"], ...Object.entries(statuses)], (value) => change(who, (t) => ({ ...t, status: isStatus(value) ? value : undefined })));
    const tera = select("Tera", [["", "Not active"], ...typeList(9).map((n): [string, string] => [n, n]), ["Stellar", "Stellar"]], (value) => change(who, (t) => ({ ...t, tera: value || undefined })));

    const stats = el("table", "", "stat-table");
    const head = el("tr");
    head.append(...["Stat", "", "Stage", "IV", "EV"].map((name) => el("th", name)));
    const statRows = modernStats.map((name) => {
      const line = el("tr");
      const label = el("th", name);
      label.scope = "row";
      const value = el("td", "", "stat-value");
      const stage = el("select");
      stage.ariaLabel = name + " stage";
      for (let n = 6; n >= -6; n--) stage.add(new Option(n > 0 ? "+" + n : n ? "−" + -n : "0", String(n)));
      stage.onchange = () => change(who, (t) => ({ ...t, boosts: tidy({ ...t.boosts, [name]: Number(stage.value) }) }));
      const number = (kind: "IV" | "EV", max: number) => {
        const input = el("input");
        input.type = "number";
        input.min = "0";
        input.max = String(max);
        input.ariaLabel = `${name} ${kind}`;
        input.onchange = () => {
          const typed = input.value === "" ? "" : String(Math.max(0, Math.min(max, Math.round(input.valueAsNumber || 0))));
          setDetail(who, `${name} ${kind}`, typed || (recorded(who)?.details?.[`${name} ${kind}`] ?? ""));
        };
        return input;
      };
      const iv = number("IV", 31),
        ev = number("EV", 252);
      const cells = [stage, iv, ev].map((control, i) => {
        const cell = el("td");
        // HP has no stages.
        if (i || name !== "HP") cell.append(control);
        return cell;
      });
      line.append(label, value, ...cells);
      return { name, line, label, value, stage, iv, ev };
    });
    stats.append(head, ...statRows.map((r) => r.line));
    const source = el("small", "", "iv-source");
    const sideChips = el("div", "", "side-conditions");
    sideChips.role = "group";
    sideChips.ariaLabel = who === "party" ? "Your side" : "Their side";
    box.append(sideChips, moves, setup, stats, source);

    let ready = false;
    // Suggestion lists belong to the dialog, so they wait until the controls are in it.
    function connect() {
      if (ready) return;
      ready = true;
      const gen = () => engineFor(scout.rules.engine).Generations.get(scout.rules.gen);
      for (const { input } of rows)
        autocomplete(
          input,
          () => {
            const known = new Set(Array.from(gen().moves, (m) => String(m.id)));
            return scout.rules.engine === "standard"
              ? moveChoices(scout.rules.gen, scout.rules.za).filter((m) => scout.rules.gen === 1 || known.has(moveID(m.value)))
              : Array.from(gen().moves, (m) => ({ value: String(m.name), hint: String(m.type) }));
          },
          false,
          undefined,
          "Move",
        );
      autocomplete(item.input, () => Array.from(gen().items, (i): Suggestion => ({ value: String(i.name), icon: fieldSprite("item", String(i.name)) })), false, undefined, "Item");
      autocomplete(ability.input, () => Array.from(gen().abilities, (a) => String(a.name)), false, undefined, "Ability");
    }
    // A control someone is typing in keeps what they typed.
    const set = (control: HTMLInputElement | HTMLSelectElement, value: string) => {
      if (document.activeElement !== control || control instanceof HTMLSelectElement) control.value = value;
    };
    function paint() {
      const self = mon(who);
      const other = mon(who === "party" ? "opponents" : "party");
      box.hidden = !self;
      if (!self) return;
      connect();
      const { rules } = self;
      const can = fieldOptions(rules);
      const tweak = tweaks[who][key(who)] ?? {};
      const at = facing(field, who);
      const before = recorded(who);
      const otherBefore = recorded(who === "party" ? "opponents" : "party");
      heading.replaceChildren(called(self) + " attacks");
      if (self.estimatedMoves) heading.append(el("small", "Level-up moves"));
      for (const [i, { row, type, input, info, impact, track }] of rows.entries()) {
        const name = self.moves[i];
        // One empty slot is enough to add to.
        row.hidden = i > self.moves.length;
        set(input, name ?? "");
        const move = name ? moveInfo(name, rules) : undefined;
        type.replaceChildren(...(move ? [tag(move.type)] : []));
        const damaging = !!move && move.kind !== "Status";
        const factor = damaging && other && move.power > 1 ? multiplier(move.type, other.types, rules.gen) : undefined;
        info.textContent = !name
          ? ""
          : move
            ? [move.kind, move.power > 1 ? move.power + " BP" : null, move.accuracy && move.accuracy < 100 ? move.accuracy + "% accurate" : null, factor !== undefined && factor !== 1 ? factorText(factor) : null].filter(Boolean).join(" · ")
            : "Not in this generation";
        const hit = name && other ? hitRange(self, other, name, at) : undefined;
        const ko = hit && other ? koChance(self, other, name, at) : undefined;
        const old = hit && before && otherBefore && before.moves.includes(name) ? hitRange(before, otherBefore, name, facing(usual(), who)) : undefined;
        impact.replaceChildren();
        track.replaceChildren();
        track.hidden = !hit;
        delete impact.dataset.tooltip;
        if (hit) {
          impact.append(el("strong", range(hit)));
          if (old && range(old) !== range(hit)) impact.append(el("small", "was " + range(old), "was"));
          info.append(el("b", ko ? ko.text.replace(/ damage$/, "") : hit.max ? "10+ hits" : "No damage"));
          impact.dataset.tooltip = `${hit.min}–${hit.max} of ${hit.hp} HP`;
          impact.tabIndex = 0;
          tint(track, move?.type);
          const left = other!.standing?.hp ?? 100;
          const share = (n: number) => Math.min(left, (n * 100) / hit.hp);
          // The defender's health: what surely goes, what may, and what's left.
          const sure = el("i", "", "sure"),
            maybe = el("i", "", "maybe"),
            rest = el("i", "", "rest");
          sure.style.width = share(hit.min) + "%";
          maybe.style.width = share(hit.max) - share(hit.min) + "%";
          rest.style.width = left - share(hit.max) + "%";
          track.append(rest, maybe, sure);
        } else if (damaging && other) impact.append(el("small", "Not rated"));
      }

      set(health, String(tweak.hp ?? 100));
      const full = Number(self.stats[0].value) || 0;
      healthText.textContent = `${Math.max(1, Math.round((full * (tweak.hp ?? 100)) / 100))}/${full}`;
      health.style.setProperty("--fill", (tweak.hp ?? 100) + "%");
      healthLabel.dataset.changed = String(tweak.hp !== undefined);
      for (const [name, { holder, input, image }, on] of [["item", item, can.items], ["ability", ability, can.abilities]] as const) {
        holder.hidden = !on;
        const value = self.details?.[name] ?? "";
        set(input, value);
        const src = fieldSprite(name, value);
        image.hidden = !src;
        if (src) image.src = src;
        holder.dataset.changed = String(tweak.details?.[name] !== undefined);
      }
      nature.holder.hidden = !can.abilities;
      nature.control.value = self.details?.nature ?? "";
      nature.holder.dataset.changed = String(tweak.details?.nature !== undefined);
      status.control.value = tweak.status ?? "";
      status.holder.dataset.changed = String(!!tweak.status);
      tera.holder.hidden = !can.tera || rules.za;
      tera.control.value = tweak.tera ?? "";
      tera.holder.dataset.changed = String(!!tweak.tera);

      const trained = rules.gen > 1;
      stats.dataset.trained = String(trained);
      for (const [i, { name, line, label, value, stage, iv, ev }] of statRows.entries()) {
        const stat = self.stats[i];
        line.hidden = !stat;
        if (!stat) continue;
        label.textContent = self.statNames[i];
        const n = tweak.boosts?.[name as BoostStat] ?? 0;
        value.replaceChildren((stat.estimate ? "≈" : "") + stat.value);
        const now = name === "Spe" ? speed(self, field, field[who]) : Math.floor(Number(stat.value) * boostFactor(n));
        if (name !== "HP" && now !== undefined && Number.isFinite(now) && now !== Number(stat.value)) value.append(el("b", " → " + now));
        stage.value = String(n);
        stage.dataset.changed = String(!!n);
        for (const [control, kind] of [[iv, "IV"], [ev, "EV"]] as const) {
          const used = self.model?.[kind === "IV" ? "ivs" : "evs"][modelKeys[name]];
          set(control, stat.estimate ? String(used ?? "") : "");
          control.placeholder = "—";
          control.dataset.changed = String(tweak.details?.[`${name} ${kind}`] !== undefined);
        }
      }
      const hack = rules.hack && hackOf(rules.hack);
      const read = self.stats.some((s) => !s.estimate);
      source.textContent =
        rules.gen === 1
          ? who === "opponents" && scout.story ? "Stats from the game." : read ? "Uses the stats you recorded." : "Stats estimated from species and level."
          : who === "opponents" && scout.story
            ? !unlistedIVs(before ?? self) || rules.gen === 2
              ? hack ? "IVs and EVs from " + games[rules.hack!].name + "." : "IVs from the game." + (rules.gen > 2 && !self.details?.nature ? " Natures aren’t known." : "")
              : (run.game === "platinum" ? "The game rolls these IVs at random." : "This game’s trainer IVs aren’t published.") + " These are the highest they could be, so try others."
            : read ? "Uses the stats you recorded where there are any." : "IVs you haven’t recorded count as average.";

      const mySide: Side = field[who] ?? {};
      const update = (next: Side) => {
        field = tidy({ ...field, [who]: tidy({ ...mySide, ...next }) });
        render();
      };
      const chips = can.side.filter((name) => name !== "helpingHand" || field.double).map((name) => chip(sideNames[name][0], sideNames[name][1], !!mySide[name], () => update({ [name]: !mySide[name] })));
      if (can.spikes) {
        const layers = mySide.spikes ?? 0;
        chips.splice(can.side.includes("stealthRock") ? 1 : 0, 0, chip("Spikes" + (layers > 1 ? " ×" + layers : ""), "Ground", !!layers, () => update({ spikes: (layers + 1) % (can.spikes + 1) })));
      }
      keepFocus(sideChips, [el("small", who === "party" ? "Your side" : "Their side"), ...chips]);
    }
    corners.append(box);
    return paint;
  }
  // Chips are redrawn after each press. Leave the keyboard where it was.
  function keepFocus(parent: HTMLElement, children: HTMLElement[]) {
    const at = [...parent.children].indexOf(document.activeElement!);
    parent.replaceChildren(...children);
    if (at >= 0) (parent.children[at] as HTMLElement | undefined)?.focus({ preventScroll: true });
  }
  const paintCorners = [corner("party"), corner("opponents")];

  function fighter(self?: Combatant) {
    const side = el("div", "", "fighter");
    tint(side, self?.types[0]);
    const label = el("div");
    side.append(label);
    if (!self) {
      label.append(el("strong", "Empty party"), el("small", "Add a Pokémon to compare."));
      return side;
    }
    const pills = el("div", "", "typing");
    pills.append(...self.types.map(tag));
    const nick = !!self.name && self.name !== self.species;
    label.append(el("small", (nick ? formeName(self) + " · " : "") + "Lv. " + self.level), el("strong", called(self)), pills);
    const { ability, item } = self.details ?? {};
    if (ability || item) {
      const extras = el("div", "", "extras");
      if (item) {
        const src = fieldSprite("item", item);
        const held = el("span", item);
        if (src) {
          const image = new Image();
          image.alt = "";
          image.className = "sprite";
          image.src = src;
          held.prepend(image);
        }
        extras.append(held);
      }
      if (ability) extras.append(el("span", ability));
      label.append(extras);
    }
    side.append(icon(self));
    if (self.standing?.status) side.dataset.status = self.standing.status;
    return side;
  }
  function paintTeams() {
    const pick = (self: Combatant, on: boolean, choose: () => void, className: string) => {
      const button = el("button", "", className);
      button.type = "button";
      button.ariaLabel = title(self);
      button.dataset.tooltip = "";
      button.ariaPressed = String(on);
      button.append(icon(self));
      button.onclick = () => {
        choose();
        render();
      };
      return button;
    };
    keepFocus(mine, party.map((m) => pick(m, m.id === selected, () => (selected = m.id), "ally")));
    keepFocus(theirs, foes.map((m, i) => pick(m, i === target, () => (target = i), "foe")));
  }
  function paintField() {
    const can = fieldOptions(scout.rules);
    const flip = (next: Partial<FieldState>) => () => {
      field = tidy({ ...field, ...next });
      render();
    };
    const chips = [
      ...(can.double ? [chip("Double battle", "Fighting", !!field.double, flip({ double: !field.double }))] : []),
      ...can.weather.filter((w) => weathers[w]).map((w) => chip(w, weathers[w], field.weather === w, flip({ weather: field.weather === w ? undefined : w }))),
      ...can.terrain.map((t) => chip(t + " Terrain", terrains[t], field.terrain === t, flip({ terrain: field.terrain === t ? undefined : t }))),
      ...(can.gravity ? [chip("Gravity", "Psychic", !!field.gravity, flip({ gravity: !field.gravity }))] : []),
      ...(can.trickRoom ? [chip("Trick Room", "Ghost", !!field.trickRoom, flip({ trickRoom: !field.trickRoom }))] : []),
      chip("Critical hits", "Normal", !!field.crit, flip({ crit: !field.crit })),
    ];
    const reset = el("button", "Reset", "reset");
    reset.type = "button";
    reset.disabled = JSON.stringify(field) === JSON.stringify(usual()) && !Object.keys(tweaks.party).length && !Object.keys(tweaks.opponents).length;
    reset.onclick = () => {
      field = usual();
      tweaks = { party: {}, opponents: {} };
      render();
    };
    keepFocus(conditions, [...chips, reset]);
  }
  function paintBoard() {
    board.hidden = !party.length;
    if (!party.length) return;
    const grid = el("div", "", "team-grid");
    grid.style.setProperty("--count", String(foes.length));
    grid.append(el("small", ""));
    for (const foe of foes) {
      const head = el("div", "", "head");
      head.append(icon(foe), el("span", formeName(foe)));
      grid.append(head);
    }
    for (const ally of party) {
      const head = el("div", "", "head row");
      head.append(icon(ally), el("span", called(ally)));
      grid.append(head);
      foes.forEach((foe, j) => {
        const out = strongestHit(ally, foe, facing(field, "party")),
          back = strongestHit(foe, ally, facing(field, "opponents"));
        const cell = el("button", "", "match-cell");
        cell.type = "button";
        const part = (hit: Hit, className: string) => {
          const node = el("span", brief(hit), className);
          node.style.setProperty("--share", String(Math.min(1, hit ? hit.max / hit.hp : 0)));
          return node;
        };
        cell.append(part(out, "deal"), part(back, "take"));
        cell.ariaPressed = String(ally.id === selected && j === target);
        cell.ariaLabel = `${title(ally)} vs. ${title(foe)} · deals ${out ? range(out) + " with " + out.name : "nothing rated"} · takes ${back ? range(back) + " from " + back.name : "nothing rated"}`;
        cell.dataset.tooltip = "";
        cell.onclick = () => {
          selected = ally.id;
          target = j;
          render();
        };
        grid.append(cell);
      });
    }
    const held = [...board.querySelectorAll(".match-cell")].indexOf(document.activeElement!);
    const legend = el("small", "", "legend");
    legend.append("Strongest hit, % of HP. ", el("b", "Dealt", "deal"), " / ", el("b", "taken", "take"));
    const top = el("div", "", "board-head");
    top.append(el("h3", "Every matchup"), legend);
    board.replaceChildren(top, grid);
    if (held >= 0) board.querySelectorAll<HTMLElement>(".match-cell")[held]?.focus({ preventScroll: true });
  }
  function paintOrder() {
    const a = mon("party"),
      b = mon("opponents");
    const ahead = a && b ? lead(a, b, field) : undefined;
    order.hidden = ahead === undefined;
    if (ahead === undefined) return;
    const [x, y] = [speed(a!, field, field.party), speed(b!, field, field.opponents)];
    const [first, fast, slow] = ahead >= 0 ? [a!, x, y] : [b!, y, x];
    order.replaceChildren(el("strong", ahead === 0 ? "Speed tie" : called(first) + " moves first"), ` ${fast} Speed ${ahead === 0 ? "each" : "to " + slow}`);
  }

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
    const enemy = (changes?: Record<string, Tweak>) =>
      guided ? opponentTeam(step, known ? fixedStarter! : starter.value, run.game, changes) : scout.team(changes);
    party = allies(run, scout.rules, tweaks.party);
    foes = enemy(tweaks.opponents);
    basis = { party: allies(run, scout.rules), opponents: enemy() };
    if (target >= foes.length) target = 0;
    if (!party.some((m) => m.id === selected)) selected = party[0]?.id ?? "";
    content.classList.toggle("scouting", !party.length);
    paintTeams();
    const a = mon("party"),
      b = mon("opponents")!;
    pair.replaceChildren(fighter(a), el("b", "VS"), fighter(b));
    paintOrder();
    paintField();
    for (const paint of paintCorners) paint();
    paintBoard();
    defenseSides.replaceChildren(...(a ? [defenses(a)] : []), defenses(b));
    const hack = scout.rules.hack && hackOf(scout.rules.hack);
    note.textContent =
      (run.game.startsWith("legends-") || run.game.startsWith("lets-go-") || ["xd", "colosseum"].includes(run.game) ? "Standard generation approximation. " : "") +
      (hack ? "Damage comes from the Radical Red Showdown calculator. Opponents’ levels assume you’re at the level cap. " : "") +
      "≈ marks estimated stats. Nothing you try here changes your Nuzlocke.";
  }
  function update(next: Run, knownStarter?: string) {
    run = next;
    if (isGuided(run)) listFights();
    scout.update(run, !dialog.open);
    settle();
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
    selected = "";
    update(next, knownStarter);
    dialog.showModal();
    content.scrollTop = 0;
  }
  return { show, update };
}
const modelKeys = { HP: "hp", Atk: "atk", Def: "def", Spe: "spe", SpA: "spa", SpD: "spd" } as const;
