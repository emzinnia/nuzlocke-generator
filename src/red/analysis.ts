import { tint } from "../utils/type-color.ts";
import { scoutControls } from "../battle/scout.ts";
import { allies, type Ally } from "../battle/team.ts";
import { lead, speed } from "../battle/plan.ts";
import { across, playTurn, supported, type Out, type Who } from "../battle/turn.ts";
import { boostFactor, boostStats, facing, fieldOptions, isStatus, statuses, type BoostStat, type FieldState, type Side, type Tweak } from "../battle/conditions.ts";
import { isDouble } from "../battle/doubles.ts";
import { inSun, signed, staged, stagesOf, type Stages } from "../battle/stages.ts";
import { modernStats, typeList } from "../battle/generations.ts";
import { engineFor } from "../battle/engine.ts";
import { games, hackOf, gameName } from "../games.ts";
import { canPreviewCrit, hitRange, koChance, moveInfo, multiplier, opponentTeam, standing, strongestHit, unlistedIVs, type Combatant } from "./battle.ts";
import type { Tracker } from "../tracking/controller.ts";
import { defaultVariant, isGuided, journeyFor, usesLinkedStarter, variants } from "../journey.ts";
import { moveChoices, moveID } from "../move-catalog.ts";
import { fieldSprite, typeSymbol } from "../profile-sprites.ts";
import { autocomplete, type Suggestion } from "../ui/autocomplete.ts";
import { stats as summaryStats, type DetailKey } from "../profile.ts";
import { showHiddenStats, statsVisibility } from "../hidden-stats.ts";
import type { Run } from "../run.ts";
import { releases } from "../releases.ts";
import { called, el, factorText, formeName, hitPicker, hitText, icon, range, tag, title, type Hit } from "../battle/parts.ts";
import { planner } from "../battle/planner.ts";
import { strategyView } from "../battle/strategy-view.ts";
import { showOptimalStrategy, strategyVisibility } from "../strategy-setting.ts";
import natures from "../../data/core/natures.json" with { type: "json" };
import "./analysis.css";

// Whole numbers, for the small cells of the grid.
const brief = (hit: Hit) => {
  if (!hit) return "—";
  const [low, high] = [hit.min, hit.max].map((n) => Math.min(999, Math.floor((n * 100) / hit.hp)));
  return low === high ? String(low) : low + "–" + high;
};
function defenses(mon: Combatant) {
  const side = el("div");
  const types = typeList(mon.rules.gen, mon.rules.hack);
  side.append(el("h4", formeName(mon)));
  if (!mon.types.length || !mon.types.every((t) => types.includes(t))) {
    side.append(el("small", "Unknown typing"));
    return side;
  }
  for (const n of [4, 2, 0.5, 0.25, 0, 1]) {
    const against = types.filter((t) => multiplier(t, mon.types, mon.rules.gen, mon.rules.hack) === n);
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
  tracker?: Tracker,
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
  // Copy only on request. Later readings never move the sliders under the
  // player, and closing the dialog restores their previous manual settings.
  let copied: Record<string, { hp: number }> = {};
  let copiedTeam = "";
  // The other one out on each side of a double battle, and what each Pokémon does this turn. Both
  // go by key, so they stay with a Pokémon as others swap in and out.
  let partner: Record<Who, string> = { party: "", opponents: "" };
  type Plan = { move?: string | null; target?: string };
  let orders: Record<Who, Record<string, Plan>> = { party: {}, opponents: {} };
  let fixedStarter: string | undefined;
  let run: Run;
  let listed: ReturnType<typeof journeyFor> | undefined;

  function listFights() {
    const journey = journeyFor(run);
    if (listed === journey) return;
    listed = journey;
    const { steps, fights } = journey;
    opponent.replaceChildren(...steps.filter((s) => fights[s]).map((s) => new Option(s, s)));
  }
  // Offer the parties this fight can have, keeping the current choice where it still applies.
  function listVariants(step: string) {
    const options = variants(journeyFor(run), step);
    const linked = usesLinkedStarter(run, step);
    starter.ariaLabel = linked ? "Memory Link starter" : "Analysis starter";
    const previous = starter.value;
    starter.replaceChildren(...options.map((name) => new Option((linked ? "Memory Link · " : "With ") + name, name)));
    if (options.length)
      starter.value = options.includes(previous)
        ? previous
        : options.find((name) => name === fixedStarter) ?? defaultVariant(journeyFor(run), step)!;
    return options;
  }
  // A new opponent starts from a clear field. What was tried on the party stays.
  const usual = (): FieldState => (isGuided(run) && scout.story && isDouble(run, opponent.value) ? { double: true } : {});
  function newFight() {
    target = 0;
    partner.opponents = "";
    field = usual();
    tweaks.opponents = {};
    orders = { party: {}, opponents: {} };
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
  dialog.addEventListener("close", () => {
    copied = {};
    plans.stop();
    strategy.stop();
  });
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
  const team = (who: Who): Combatant[] => (who === "party" ? party : foes);
  const keys = (who: Who) => (who === "party" ? party.map((m) => m.id) : foes.map((_, i) => String(i)));
  // Look at a Pokémon. In a double battle it takes the place of the one in view, unless it's out already.
  function choose(who: Who, next: string) {
    if (next === partner[who]) partner[who] = key(who);
    if (who === "party") selected = next;
    else target = Number(next);
  }
  // Who's out, in the order of their team, so looking at the other one moves nothing.
  const outKeys = (who: Who) => keys(who).filter((k) => k === key(who) || (field.double && k === partner[who]));
  const out = (): Out => ({
    party: outKeys("party").map((k) => party[keys("party").indexOf(k)]),
    opponents: outKeys("opponents").map((k) => foes[Number(k)]),
  });
  // The attack between the two in view, with their partners' help.
  const attack = (who: Who) => {
    const slot = (side: Who) => ({ side, slot: outKeys(side).indexOf(key(side)) });
    return supported(field, out(), slot(who), slot(across(who)));
  };
  function change(who: Who, next: (tweak: Tweak) => Tweak, id = key(who)) {
    tweaks[who][id] = tidy(next(structuredClone(tweaks[who][id] ?? {})));
    tidy(tweaks[who]);
    render();
  }
  function toggleCrit(who: Who, name: string) {
    const id = moveID(name);
    change(who, t => {
      const crits = new Set(t.crits);
      if (crits.has(id)) crits.delete(id);
      else crits.add(id);
      return { ...t, crits: crits.size ? [...crits] : undefined };
    });
  }
  function setHits(who: Who, name: string, count?: number, id = key(who)) {
    change(who, (t) => {
      const hits = { ...t.hits };
      if (count === undefined) delete hits[moveID(name)];
      else hits[moveID(name)] = count;
      return { ...t, hits };
    }, id);
  }
  function setDetail(who: Who, name: DetailKey, value: string, clear?: DetailKey) {
    const was = recorded(who)?.details?.[name] ?? "";
    change(who, (t) => {
      const details = { ...t.details };
      if (clear) delete details[clear];
      // A typed stat can equal the recorded value even after trying a different nature.
      if (name.endsWith(" Stat") ? !value : value === was) delete details[name];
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
  const conditions = el("div", "", "field");
  const fold = el("button", "Field conditions", "fold");
  fold.type = "button";
  fold.onclick = () => {
    unfolded = !unfolded;
    paintField();
  };
  const active = el("div", "", "conditions");
  const fieldPanel = el("div", "", "field-panel");
  const fieldChips = { all: el("div", "", "conditions"), party: el("div", "", "conditions"), opponents: el("div", "", "conditions") };
  for (const [name, row] of [["Field", fieldChips.all], ["Your side", fieldChips.party], ["Their side", fieldChips.opponents]] as const) {
    row.role = "group";
    row.ariaLabel = name;
  }
  fieldPanel.append(...Object.values(fieldChips));
  const critChips = { party: el("div", "", "conditions"), opponents: el("div", "", "conditions") };
  for (const who of ["party", "opponents"] as const) {
    const row = critChips[who];
    row.role = "group";
    row.ariaLabel = who === "party" ? "Your critical hits" : "Their critical hits";
    fieldPanel.append(row);
  }
  const bar = el("div", "", "field-bar");
  const useHP = el("button", "Use tracked HP", "tracked-hp");
  useHP.type = "button";
  const hpNote = el("small");
  hpNote.role = "status";
  const teamKey = () => JSON.stringify(party.map(m => [m.id, m.level, m.stats[0].value]));
  function paintHP() {
    const data = tracker?.api.analysisHP();
    const count = Object.keys(copied).length;
    const changed = data && party.some((m, i) => m.level !== basis.party[i].level ||
      Number(m.stats[0].value) !== Number(run.members.find(p => p.id === m.id)?.details?.["HP Stat"]));
    const conditions = !changed && data?.conditions;
    useHP.hidden = !data;
    useHP.disabled = !conditions;
    const message = data?.reason ?? (data && changed ? "Restore party levels and max HP to copy." : "");
    const newer = conditions && Object.entries(copied).some(([id, value]) => conditions.party[id]?.hp !== value.hp);
    const text = [count ? "HP snapshot · " + count + " Pokémon" : "", newer ? "New HP available" : message].filter(Boolean).join(" · ");
    if (hpNote.textContent !== text) hpNote.textContent = text;
    hpNote.hidden = !text;
    return conditions;
  }
  useHP.onclick = () => {
    const conditions = paintHP();
    if (!conditions) return;
    copied = conditions.party;
    copiedTeam = teamKey();
    render();
  };
  tracker?.updates.addEventListener("change", () => { if (dialog.open) paintHP(); });
  bar.append(fold, active, useHP, hpNote);
  conditions.append(bar, fieldPanel);
  const turn = el("section", "", "turn");
  const corners = el("div", "", "corners");
  const board = el("section", "", "board");
  const defense = el("details", "", "type-defense");
  const defenseSides = el("div", "", "corners");
  defense.append(el("summary", "Type matchups"), defenseSides);
  const note = el("small", "", "assumptions");
  const disclaimer = el("small", "", "disclaimer");
  const report = el("a", "Submit a bug report");
  report.target = "_blank";
  report.rel = "noreferrer";
  disclaimer.append("The Nuzlocke Generator doesn’t guarantee calculator accuracy. Find an issue? ", report, ".");
  // Starts an issue with the matchup in it. Nicknames stay out, and nothing is sent until they submit.
  function reportLink() {
    const side = (who: Who) => {
      const self = mon(who);
      if (!self) return "Nobody";
      const { ability, item, nature } = self.details ?? {};
      return [`${self.forme ?? self.species} Lv. ${self.level}`, ability, item, nature, self.moves.join(" / "), self.stats.map((s, i) => self.statNames[i] + " " + s.value).join(", "), self.standing && JSON.stringify(self.standing)].filter(Boolean).join(" · ");
    };
    const body = `**What I expected**\n\n\n**What the calculator shows**\n\n\n---\nVersion: ${releases[0].version}\nGame: ${gameName(run)}, Gen ${scout.rules.gen} rules${scout.story && isGuided(run) ? "\nFight: " + opponent.value : ""}\nMine: ${side("party")}\nTheirs: ${side("opponents")}\nField: ${JSON.stringify(field)}`;
    return "https://github.com/emzinnia/nuzlocke-generator/issues/new?" + new URLSearchParams({ title: "Battle analysis: ", body });
  }
  const plans = planner();
  let view: "matchups" | "planner" | "strategy" = "matchups";
  const strategy = strategyView((fight, plan) => {
    if (!plans.openStrategy(run, fight, plan)) return false;
    view = "planner";
    render();
    content.scrollTop = 0;
    views.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
    return true;
  });
  const views = el("div", "", "views");
  views.role = "group";
  views.ariaLabel = "View";
  const viewButtons = ([["Matchups", "matchups"], ["Turn by turn", "planner"], ["Find Optimal Strategy", "strategy"]] as const).map(([label, on]) => {
    const button = el("button", label);
    button.type = "button";
    if (on === "strategy") {
      button.className = "strategy-tab";
      button.hidden = !showOptimalStrategy();
    }
    button.onclick = () => {
      view = on;
      render();
      content.scrollTop = 0;
    };
    views.append(button);
    return { button, on };
  });
  dialog.querySelector("#analysis-title")!.after(views);
  const middle = el("div", "", "middle");
  middle.append(order, conditions, turn, board, defense);
  content.append(strip, pair, middle, corners, plans.root, note, disclaimer);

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
      const hits = el("select", "", "hit-count");
      const crit = el("button", "Crit", "move-crit");
      crit.type = "button";
      const track = el("div", "", "damage-track");
      row.append(type, input, impact, crit, info, track);
      moves.append(row);
      const commit = () => {
        const now = mon(who)?.moves ?? [];
        const value = input.value.trim();
        if (!mon(who) || value === (now[i] ?? "")) return;
        const list = [...now];
        if (value) list[Math.min(i, list.length)] = value;
        else list.splice(i, 1);
        const original = recorded(who)?.moves ?? [];
        change(who, (t) => {
          const kept = list.map(moveID);
          const crits = t.crits?.filter(id => kept.includes(id));
          t.crits = crits?.length ? crits : undefined;
          if (t.hits) for (const id of Object.keys(t.hits)) if (!kept.includes(id)) delete t.hits[id];
          return { ...t, moves: list.join() === original.join() ? undefined : list };
        });
      };
      input.onblur = commit;
      input.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing && !e.defaultPrevented) input.blur();
      };
      return { row, type, input, info, impact, hits, crit, track };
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
    health.oninput = () => {
      if (who === "party") delete copied[selected];
      change(who, (t) => ({ ...t, hp: health.valueAsNumber === 100 ? undefined : health.valueAsNumber }));
    };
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
    head.append(...["Stat", "Value", "IV", "EV"].map((name) => el("th", name)));
    const statRows = modernStats.map((name, index) => {
      const line = el("tr");
      const label = el("th", name);
      label.scope = "row";
      const value = el("td", "", "stat-value");
      const reading = el("span", "", "stat-reading");
      const current = el("b");
      const raw = who === "party" ? el("input") : undefined;
      if (raw) {
        raw.type = "number";
        raw.inputMode = "numeric";
        raw.min = "1";
        raw.max = "999";
        raw.onfocus = () => raw.select();
        raw.oninput = () => {
          if (raw.validity.valid) setDetail(who, `${name} Stat`, raw.value ? String(raw.valueAsNumber) : "");
        };
        raw.onblur = () => {
          const value = mon(who)?.stats[index]?.value;
          raw.value = value === "—" ? "" : value ?? "";
        };
        raw.onkeydown = (e) => {
          if (e.key !== "Enter" || e.isComposing) return;
          e.preventDefault();
          const next = line.nextElementSibling?.querySelector<HTMLInputElement>(":scope:not([hidden]) .stat-reading input");
          if (next) next.focus();
          else raw.blur();
        };
        reading.append(raw);
      }
      value.append(reading, current);
      const number = (kind: "IV" | "EV", max: number) => {
        const input = el("input");
        input.type = "number";
        input.min = "0";
        input.max = String(max);
        input.ariaLabel = `${name} ${kind}`;
        input.onchange = () => {
          const typed = input.value === "" ? "" : String(Math.max(0, Math.min(max, Math.round(input.valueAsNumber || 0))));
          setDetail(who, `${name} ${kind}`, typed || (recorded(who)?.details?.[`${name} ${kind}`] ?? ""), `${name} Stat`);
        };
        return input;
      };
      const iv = number("IV", 31),
        ev = number("EV", 252);
      const cells = [iv, ev].map((control) => {
        const cell = el("td");
        cell.append(control);
        return cell;
      });
      line.append(label, value, ...cells);
      return { name, line, label, reading, raw, current, iv, ev };
    });
    stats.append(head);
    const source = el("small", "", "iv-source");
    // Stat stages sit by the attacks they change.
    const stages = el("div", "", "stages");
    stages.role = "group";
    stages.ariaLabel = (who === "party" ? "Your" : "Their") + " stat stages";
    const boost = (to: Who, by: Stages) => change(to, (t) => ({ ...t, boosts: tidy(staged(t.boosts, by)) }));
    const steppers = boostStats.map((name) => {
      const holder = el("div", "", "stepper");
      const step = (by: number) => {
        const button = el("button", by > 0 ? "+" : "−");
        button.type = "button";
        button.ariaLabel = (by > 0 ? "Raise " : "Lower ") + name;
        button.onclick = () => boost(who, { [name]: by });
        return button;
      };
      const down = step(-1),
        up = step(1);
      const text = el("output");
      holder.append(down, text, up);
      stages.append(holder);
      return { name, holder, down, up, text };
    });
    box.append(stages, moves, setup, stats, source);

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
      const at = other ? attack(who) : facing(field, who);
      const sunny = inSun(at.weather, self.model?.item, [self.model?.ability, other?.model?.ability, ...(at.abilities?.field ?? [])]);
      const before = recorded(who);
      const otherBefore = recorded(who === "party" ? "opponents" : "party");
      heading.replaceChildren(called(self) + " attacks");
      if (self.estimatedMoves) heading.append(el("small", "Level-up moves"));
      for (const [i, { row, type, input, info, impact, hits, crit, track }] of rows.entries()) {
        const name = self.moves[i];
        // One empty slot is enough to add to.
        row.hidden = i > self.moves.length;
        set(input, name ?? "");
        const move = name ? moveInfo(name, rules) : undefined;
        type.replaceChildren(...(move ? [tag(move.type)] : []));
        crit.hidden = !other || !name || !canPreviewCrit(name, rules, move);
        if (!crit.hidden) {
          const selected = !!self.standing?.crits?.includes(moveID(name));
          crit.ariaLabel = (who === "party" ? "Your " : "Their ") + name + " critical hit";
          crit.ariaPressed = String(!!field.crit || selected);
          crit.disabled = !!field.crit;
          crit.dataset.tooltip = field.crit ? "Critical hits are on for everyone in Field conditions" :
            (selected ? "Show normal damage for " : "Preview critical damage for ") + name;
          crit.onclick = () => toggleCrit(who, name);
        }
        const damaging = !!move && move.kind !== "Status";
        const factor = damaging && other && move.power > 1 ? multiplier(move.type, other.types, rules.gen, rules.hack) : undefined;
        info.textContent = !name
          ? ""
          : move
            ? [move.kind, move.power > 1 ? move.power + " BP" : null, move.accuracy && move.accuracy < 100 ? move.accuracy + "% acc" : null, factor !== undefined && factor !== 1 ? factorText(factor) : null].filter(Boolean).join(" · ")
            : "Not in this generation";
        const hit = name && other ? hitRange(self, other, name, at) : undefined;
        const picker = hitPicker(self, name, (who === "party" ? "Your " : "Their ") + name + " hits", (n) => setHits(who, name, n), { control: hits });
        if (picker) {
          if (!hits.parentNode) impact.after(hits);
        } else {
          hits.remove();
          if (hit?.hits) info.append(" · " + hitText(hit.hits));
        }
        const ko = hit && other ? koChance(self, other, name, at) : undefined;
        const old = hit && before && otherBefore && before.moves.includes(name) ? hitRange(before, otherBefore, name, facing(usual(), who)) : undefined;
        // What a move does to stats can be applied, as often as it would be used.
        const effect = name && move ? stagesOf(name, self, other, sunny) : {};
        for (const [target, by] of [[who, effect.self], [across(who), effect.foe]] as const) {
          if (!by) continue;
          const words = Object.entries(by).map(([stat, n]) => signed(n) + " " + (rules.gen === 1 && stat === "SpA" ? "Spc" : stat)).join(" ");
          const use = el("button", words + (target === who ? "" : " to foe"), "use");
          use.type = "button";
          use.ariaLabel = `Use ${name}: ${use.textContent}`;
          const now = tweaks[target][key(target)]?.boosts;
          use.disabled = JSON.stringify(tidy(staged(now, by))) === JSON.stringify(tidy({ ...now }));
          use.onclick = () => {
            boost(target, by);
            row.querySelector<HTMLElement>(target === who ? ".use" : ".use:last-of-type")?.focus({ preventScroll: true });
          };
          info.append(use);
        }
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

      for (const { name, holder, down, up, text } of steppers) {
        const n = tweak.boosts?.[name] ?? 0;
        holder.hidden = !(can.boosts as readonly string[]).includes(name);
        text.replaceChildren(rules.gen === 1 && name === "SpA" ? "Spc" : name, el("b", signed(n) || "0"));
        holder.dataset.changed = String(!!n);
        down.disabled = n <= -6;
        up.disabled = n >= 6;
      }
      const hp = self.standing?.hp ?? 100;
      set(health, String(hp));
      const full = Number(self.stats[0].value) || 0;
      healthText.textContent = `${Math.max(1, Math.round((full * hp) / 100))}/${full}`;
      health.ariaValueText = healthText.textContent + " HP";
      health.style.setProperty("--fill", hp + "%");
      healthLabel.dataset.changed = String(hp !== 100);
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
      const showTraining = trained && showHiddenStats();
      if (stats.dataset.trained !== String(showTraining)) {
        stats.dataset.trained = String(showTraining);
        // Match the summary screen without changing the calculator's stat order.
        const order = trained ? summaryStats : modernStats;
        stats.append(...order.map((name) => statRows[modernStats.indexOf(name)].line));
      }
      for (const [i, { name, line, label, reading, raw, current, iv, ev }] of statRows.entries()) {
        const stat = self.stats[i];
        line.hidden = !stat;
        if (!stat) continue;
        label.textContent = self.statNames[i];
        const n = tweak.boosts?.[name as BoostStat] ?? 0;
        if (raw) {
          raw.ariaLabel = `Your ${self.statNames[i]} stat`;
          set(raw, stat.value === "—" ? "" : stat.value);
          raw.placeholder = "—";
          raw.dataset.changed = String(tweak.details?.[`${name} Stat`] !== undefined);
          reading.dataset.estimate = String(stat.estimate);
        } else reading.textContent = (stat.estimate ? "≈" : "") + stat.value;
        const now = name === "Spe" ? speed(self, field, field[who]) : Math.floor(Number(stat.value) * boostFactor(n));
        current.textContent = name !== "HP" && now !== undefined && Number.isFinite(now) && now !== Number(stat.value) ? " → " + now : "";
        for (const [control, kind] of [[iv, "IV"], [ev, "EV"]] as const) {
          const used = self.model?.[kind === "IV" ? "ivs" : "evs"][modelKeys[name]];
          set(control, !showTraining || self.details?.[`${name} Stat`] ? "" : String(used ?? ""));
          control.placeholder = "—";
          control.dataset.changed = String(tweak.details?.[`${name} ${kind}`] !== undefined);
        }
      }
      const hack = typeof rules.hack === "string" ? hackOf(rules.hack) : undefined;
      source.hidden = who === "opponents" && trained && !showTraining;
      if (who === "party")
        source.textContent = "Enter summary stats and max HP. Clear a value to restore it." + (trained ? "" : " Other stats are estimated from species and level.");
      else if (!trained) source.textContent = scout.story ? "Stats from the game." : "Stats estimated from species and level.";
      else if (!scout.story) source.textContent = "IVs you haven’t recorded count as average.";
      else if (unlistedIVs(before ?? self))
        source.textContent = (run.game === "platinum" ? "The game rolls these IVs at random." : "This game’s trainer IVs aren’t published.") + " These are the highest they could be, so try others.";
      else if (hack && typeof rules.hack === "string") source.textContent = "IVs and EVs from " + games[rules.hack].name + ".";
      else if (typeof rules.hack === "object") source.textContent = "IVs and EVs from the game file.";
      else if (before?.details?.nature)
        source.textContent = "IVs and nature from the game." +
          (self.statLevel ? ` Stats use Lv. ${self.statLevel} before the boost.` : "");
      else source.textContent = "IVs from the game." + (rules.gen > 2 ? " Natures aren’t known." : "");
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

  function fighter(who: Who) {
    const self = mon(who);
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
    const beside = team(who)[keys(who).indexOf(partner[who])];
    if (field.double && beside) {
      const swap = el("button", "", "partner");
      swap.type = "button";
      swap.ariaLabel = "Look at " + called(beside);
      swap.dataset.tooltip = "";
      swap.append(icon(beside));
      swap.onclick = () => {
        choose(who, partner[who]);
        render();
        pair.querySelectorAll<HTMLElement>(".partner")[pair.querySelectorAll(".partner").length > 1 && who === "opponents" ? 1 : 0]?.focus({ preventScroll: true });
      };
      side.append(swap);
    }
    if (self.standing?.status) side.dataset.status = self.standing.status;
    return side;
  }
  function paintTeams() {
    const pick = (who: Who, self: Combatant, id: string, className: string) => {
      const button = el("button", "", className);
      button.type = "button";
      button.ariaLabel = title(self);
      button.dataset.tooltip = "";
      button.ariaPressed = String(id === key(who));
      button.dataset.out = String(outKeys(who).includes(id));
      button.append(icon(self));
      button.onclick = () => {
        choose(who, id);
        render();
      };
      return button;
    };
    keepFocus(mine, party.map((m) => pick("party", m, m.id, "ally")));
    keepFocus(theirs, foes.map((m, i) => pick("opponents", m, String(i), "foe")));
  }
  // The field stays folded until it's wanted. Whatever is on shows either way, since it changes
  // every number.
  let unfolded = false;
  function paintField() {
    const can = fieldOptions(scout.rules);
    const flip = (next: Partial<FieldState>) => () => {
      field = tidy({ ...field, ...next });
      render();
    };
    const general = [
      ...(can.double ? [chip("Double battle", "Fighting", !!field.double, flip({ double: !field.double }))] : []),
      ...can.weather.filter((w) => weathers[w]).map((w) => chip(w, weathers[w], field.weather === w, flip({ weather: field.weather === w ? undefined : w }))),
      ...can.terrain.map((t) => chip(t + " Terrain", terrains[t], field.terrain === t, flip({ terrain: field.terrain === t ? undefined : t }))),
      ...(can.gravity ? [chip("Gravity", "Psychic", !!field.gravity, flip({ gravity: !field.gravity }))] : []),
      ...(can.trickRoom ? [chip("Trick Room", "Ghost", !!field.trickRoom, flip({ trickRoom: !field.trickRoom }))] : []),
      chip("Critical hits", "Normal", !!field.crit, flip({ crit: !field.crit })),
    ];
    const sided = (who: Who) => {
      const now: Side = field[who] ?? {};
      const update = (next: Side) => flip({ [who]: tidy({ ...now, ...next }) });
      const chips = can.side
        .filter((name) => name !== "helpingHand" || field.double)
        .map((name) => chip(sideNames[name][0], sideNames[name][1], !!now[name], update({ [name]: !now[name] })));
      if (can.spikes) {
        const layers = now.spikes ?? 0;
        chips.splice(can.side.includes("stealthRock") ? 1 : 0, 0, chip("Spikes" + (layers > 1 ? " ×" + layers : ""), "Ground", !!layers, update({ spikes: (layers + 1) % (can.spikes + 1) })));
      }
      return chips;
    };
    const rows: [HTMLElement, string, HTMLElement[]][] = [
      [fieldChips.all, "Everyone", general],
      [fieldChips.party, "Your side", sided("party")],
      [fieldChips.opponents, "Their side", sided("opponents")],
    ];
    // Keep the field-wide switch, and let either fighter preview specific
    // moves. The fight planner has its own outcome controls for each turn.
    for (const who of ["party", "opponents"] as const) {
      const self = mon(who);
      const moves = view === "matchups" && self && mon(across(who)) && !field.crit
        ? [...new Set(self.moves)].flatMap(name => {
          const move = moveInfo(name, self.rules);
          if (!move || !canPreviewCrit(name, self.rules, move)) return [];
          return [chip(name, move.type, !!self.standing?.crits?.includes(moveID(name)), () => toggleCrit(who, name))];
        }) : [];
      critChips[who].hidden = !moves.length;
      if (moves.length) rows.push([critChips[who], who === "party" ? "Your crits" : "Their crits", moves]);
    }
    const on = rows.flatMap(([, label, chips]) =>
      chips.filter((c) => c.ariaPressed === "true").map((c) => {
        const copy = c.cloneNode(true) as HTMLButtonElement;
        if (label !== "Everyone") copy.append(el("small", label.toLowerCase()));
        copy.onclick = () => {
          // Spikes take several presses to go. Here one is enough.
          if (copy.textContent!.startsWith("Spikes")) {
            const who = label === "Your side" ? "party" : "opponents";
            flip({ [who]: tidy({ ...field[who], spikes: 0 }) })();
          } else c.click();
        };
        return copy;
      }),
    );
    for (const [row, label, chips] of rows) keepFocus(row, [el("small", label), ...chips]);
    fieldPanel.hidden = !unfolded;
    fold.ariaExpanded = String(unfolded);
    const reset = el("button", "Reset", "reset");
    reset.type = "button";
    reset.disabled = !Object.keys(copied).length && JSON.stringify(field) === JSON.stringify(usual()) && ![tweaks, orders].some((o) => Object.keys(o.party).length || Object.keys(o.opponents).length);
    reset.onclick = () => {
      copied = {};
      field = usual();
      tweaks = { party: {}, opponents: {} };
      orders = { party: {}, opponents: {} };
      render();
    };
    keepFocus(active, unfolded ? [reset] : [...on, reset]);
    paintHP();
  }
  // Everyone out, what each one does, and what it adds up to.
  function paintTurn() {
    turn.hidden = !field.double || !party.length;
    if (turn.hidden) return;
    const sides = out();
    const ids = { party: outKeys("party"), opponents: outKeys("opponents") };
    const slotted = (who: Who) =>
      ids[who].map((k) => {
        const { move, target: aim } = orders[who][k] ?? {};
        return { move, target: aim === undefined ? undefined : Math.max(0, ids[across(who)].indexOf(aim)) };
      });
    const { steps, tolls } = playTurn(sides, { party: slotted("party"), opponents: slotted("opponents") }, field);
    const give = (who: Who, k: string, next: Plan) => {
      orders[who][k] = { ...orders[who][k], ...next };
      render();
    };
    const active = (document.activeElement as HTMLElement | null)?.dataset.control;
    const list = el("ol", "", "turn-moves");
    for (const step of steps) {
      const { side, slot } = step;
      const self = sides[side][slot],
        id = ids[side][slot],
        foes = sides[across(side)];
      const row = el("li");
      row.dataset.side = side;
      const select = el("select");
      select.ariaLabel = called(self) + "’s move";
      select.dataset.control = [side, id, "move"].join();
      select.append(...self.moves.map((name) => new Option(name, name)), new Option("Doesn’t attack", ""));
      // A move no longer known still shows what the numbers use.
      if (step.move && !self.moves.includes(step.move)) select.prepend(new Option(step.move, step.move));
      select.value = step.move ?? "";
      select.onchange = () => give(side, id, { move: select.value || null });
      const choice = el("div", "", "turn-choice");
      choice.append(select);
      const move = step.move;
      if (move) {
        const hits = hitPicker(self, move, `${called(self)}’s ${move} hits`, (n) => {
          // Keep the chosen move even if fewer hits make another one stronger.
          orders[side][id] = { ...orders[side][id], move };
          setHits(side, move, n, id);
        });
        if (hits) {
          hits.dataset.control = [side, id, "hits"].join();
          choice.append(hits);
        }
      }
      const aim = el("div", "", "aim");
      if (step.move === null) aim.textContent = "";
      else if (step.reach !== "one") aim.append(el("small", step.reach === "foes" ? "Hits both foes" : "Hits everyone else"));
      else
        for (const [i, foe] of foes.entries()) {
          const button = el("button");
          button.type = "button";
          button.ariaLabel = `${called(self)} targets ${called(foe)}`;
          button.dataset.tooltip = "";
          button.dataset.control = [side, id, "at", i].join();
          button.ariaPressed = String(step.target === i);
          button.append(icon(foe));
          button.onclick = () => give(side, id, { target: ids[across(side)][i] });
          aim.append(button);
        }
      const result = el("small", "", "turn-result");
      if (step.stopped) result.textContent = "Faints before moving";
      else if (step.move && !step.hits.length) result.textContent = "No damage to rate";
      else
        result.textContent = step.hits
          .map((hit) => `${range(hit)} to ${called(sides[hit.side][hit.slot])}`)
          .join(", ") + (step.drawn ? " (draws the move in)" : "");
      const name = el("span", called(self), "turn-name");
      if (step.speed !== null) name.append(el("small", step.speed + " Speed"));
      row.append(icon(self), name, choice, aim, result);
      list.append(row);
    }
    const totals = el("div", "", "turn-totals");
    for (const side of ["party", "opponents"] as const) {
      const group = el("div");
      group.role = "group";
      group.ariaLabel = side === "party" ? "Your side after this turn" : "Their side after this turn";
      for (const [slot, toll] of tolls[side].entries()) {
        const self = sides[side][slot];
        const card = el("div", "", "toll");
        const share = (n: number) => (Math.min(toll.left, n) * 100) / toll.hp;
        const track = el("div", "", "damage-track");
        for (const [name, width] of [["rest", share(toll.left) - share(toll.max)], ["maybe", share(toll.max) - share(toll.min)], ["sure", share(toll.min)]] as const) {
          const part = el("i", "", name);
          part.style.width = width + "%";
          track.append(part);
        }
        const percent = toll.chance * 100;
        const odds = percent >= 100 ? "Faints" : percent > 0 ? `${percent < 0.1 ? "<0.1" : Math.min(99.9, Math.round(percent * 10) / 10)}% to faint` : "Survives";
        const top = el("div", "", "toll-head");
        top.append(el("strong", called(self)), el("b", odds));
        card.dataset.risk = percent >= 100 ? "sure" : percent > 0 ? "some" : "none";
        const takes = el("small", toll.max ? "Takes " + range(toll) : "Takes no damage");
        card.append(icon(self), top, track, takes);
        group.append(card);
      }
      totals.append(group);
    }
    const head = el("div", "", "board-head");
    head.append(el("h3", "This turn"), el("small", "In order, if every move lands", "legend"));
    turn.replaceChildren(head, list, totals);
    if (active) turn.querySelector<HTMLElement>(`[data-control="${CSS.escape(active)}"]`)?.focus({ preventScroll: true });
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
          choose("party", ally.id);
          choose("opponents", String(j));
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
    // In a double battle, the turn below lists everyone in order.
    order.hidden = ahead === undefined || !!field.double;
    if (ahead === undefined) return;
    const [x, y] = [speed(a!, field, field.party), speed(b!, field, field.opponents)];
    const [first, fast, slow] = ahead >= 0 ? [a!, x, y] : [b!, y, x];
    order.replaceChildren(el("strong", ahead === 0 ? "Speed tie" : called(first) + " moves first"), ` ${fast} Speed ${ahead === 0 ? "each" : "to " + slow}`);
  }

  function render() {
    const step = opponent.value;
    const guided = isGuided(run) && scout.story;
    const choices = guided ? listVariants(step) : [];
    const linked = guided && usesLinkedStarter(run, step);
    const known = !!fixedStarter && choices.includes(fixedStarter) && !linked;
    dialog.classList.toggle("memory-link", linked);
    const face = guided ? trainerSprite(step) : undefined;
    opponent.hidden = !guided;
    portrait.hidden = !face;
    starter.hidden = !choices.length || known;
    portrait.replaceChildren(...(face ? [face] : []));
    const enemy = (changes?: Record<string, Tweak>) =>
      guided ? opponentTeam(step, known ? fixedStarter! : starter.value, run, changes) : scout.team(changes);
    party = allies(run, scout.rules, tweaks.party);
    if (Object.keys(copied).length) {
      if (copiedTeam !== teamKey()) copied = {};
      else party = party.map(m => copied[m.id] ? { ...standing(m, { ...m.standing, ...copied[m.id] }), id: m.id } : m);
    }
    foes = enemy(tweaks.opponents);
    basis = { party: allies(run, scout.rules), opponents: enemy() };
    if (target >= foes.length) target = 0;
    if (!party.some((m) => m.id === selected)) selected = party[0]?.id ?? "";
    for (const who of ["party", "opponents"] as const) {
      const all = keys(who);
      if (!all.includes(partner[who]) || partner[who] === key(who)) partner[who] = all.find((k) => k !== key(who)) ?? "";
    }
    content.classList.toggle("scouting", !party.length);
    const fight = guided ? step : "scout:" + scout.opponent;
    const trainer = guided && !run.customGame ? { game: run.game, step, choice: known ? fixedStarter! : starter.value } : undefined;
    content.classList.toggle("planning", view !== "matchups");
    for (const { button, on } of viewButtons) button.ariaPressed = String(on === view);
    plans.root.hidden = view !== "planner";
    if (view === "planner") plans.show({ party, opponents: foes }, field, run, fight, trainer);
    else plans.stop();
    if (view === "strategy") {
      if (!strategy.root.parentNode) plans.root.after(strategy.root);
      strategy.show({ party, opponents: foes }, field, run, fight, trainer);
    } else {
      strategy.stop();
      strategy.root.remove();
    }
    paintTeams();
    const a = mon("party"),
      b = mon("opponents")!;
    pair.replaceChildren(fighter("party"), el("b", "VS"), fighter("opponents"));
    paintOrder();
    paintField();
    paintTurn();
    for (const paint of paintCorners) paint();
    report.href = reportLink();
    paintBoard();
    defenseSides.replaceChildren(...(a ? [defenses(a)] : []), defenses(b));
    const hack = typeof scout.rules.hack === "string" ? hackOf(scout.rules.hack) : undefined;
    note.textContent =
      (run.customGame?.definition ? "Estimates use the base game’s battle mechanics. " : "") +
      (run.game.startsWith("legends-") || run.game.startsWith("lets-go-") || ["xd", "colosseum"].includes(run.game) ? "Standard generation approximation. " : "") +
      (hack?.engine === "radical-red" ? "Damage comes from the Radical Red Showdown calculator. Opponents’ levels assume you’re at the level cap. " : hack ? hack.notes + " " : "") +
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
        options.find((name) => name === knownStarter) ??
        defaultVariant(journeyFor(run), step) ??
        "";
    }
    selected = "";
    plans.forget();
    strategy.forget();
    update(next, knownStarter);
    dialog.showModal();
    content.scrollTop = 0;
  }
  strategyVisibility.addEventListener("change", () => {
    viewButtons[2].button.hidden = !showOptimalStrategy();
    if (!showOptimalStrategy()) {
      if (view === "strategy") view = "matchups";
      strategy.forget();
    }
    if (dialog.open) render();
  });
  statsVisibility.addEventListener("change", () => {
    if (dialog.open) render();
  });
  return { show, update };
}
const modelKeys = { HP: "hp", Atk: "atk", Def: "def", Spe: "spe", SpA: "spa", SpD: "spd" } as const;
