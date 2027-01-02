import { moveInfo, hitRange, moveReach, type Combatant } from "../red/battle.ts";
import { moveID } from "../move-catalog.ts";
import { signed } from "./stages.ts";
import { boostStats, statuses, type FieldState } from "./conditions.ts";
import { across, supported, type Out, type Who } from "./turn.ts";
import { effectOf, guards, names, pivots } from "./effects.ts";
import { itemOptions, memberOption, moveOption, picker, resultPicker } from "./picker.ts";
import { resultsOf, triStatuses, type Result } from "./results.ts";
import { hasMinds, loadMinds, mindFor } from "./ai.ts";
import type { Game } from "../games.ts";
import { bench, choices, keyOf, placeOf, playFight, posed, retaliates, tally, type Act, type Fight, type Note, type Odds, type Option as Choice, type Played, type Scene, type Step, type TurnPlan } from "./fight.ts";
import { checkPlans, keepPlans, keptPlans, planLimit, planRoster, type KeptPlan } from "./kept-plans.ts";
import type { FightPlan } from "./fight.ts";
import { longest, lucks } from "./fight-plan.ts";
import { addTurn, branchesOf, cutFrom, endings, fork, lineOf, mostEndings, removeFork, removeTurn, turnAt, wholeWay, type Way } from "./forks.ts";
import type { Run } from "../run.ts";
import { called, el, hitPicker, hitText, icon, range, tag, title } from "./parts.ts";
import { tint } from "../utils/type-color.ts";
import { markNames, sightNames } from "./marks.ts";
import { drawable } from "./calls.ts";
import "./planner.css";

type Teams = Record<Who, Combatant[]>;
const sides = ["party", "opponents"] as const;
const tries = 500;
// A fight from the story, which its game's AI may know how to play.
export type Trainer = { game: Game; step: string; choice?: string };
const damageResults: [Result, string][] = [["low", "Lowest roll"], ["average", "Average roll"], ["high", "Highest roll"], ["crit", "Critical hit"]];
const luckNames = { worst: "Worst", average: "Average", best: "Best" };
const percent = (share: number) => (share > 0 && share < 0.01 ? "<1%" : share < 1 && share > 0.99 ? ">99%" : Math.round(share * 100) + "%");

// The turn-by-turn view of a fight: a list of turns to fill in, and how often the plan works.
export function planner() {
  const root = el("section", "", "planner");
  root.ariaLabel = "Fight planner";
  const bar = el("div", "", "plan-bar"),
    list = el("ol", "", "plan-turns"),
    aside = el("aside", "", "plan-odds");
  aside.ariaLabel = "After the plan";
  const body = el("div", "", "plan-body");
  body.append(list, aside);
  root.append(bar, body);

  let teams: Teams = { party: [], opponents: [] },
    field: FieldState = {},
    where = ["", ""] as [run: string, fight: string],
    plans: KeptPlan[] = [],
    current = 0,
    // Which fork is on show at each split.
    way: Way = [],
    // How each way through goes, by its turns, until the teams or the field change.
    odds = new Map<string, Odds>(),
    counting = 0,
    trainer: Trainer | undefined,
    // Work shared between redraws of the same teams.
    desk = bench();
  const plan = () => plans[current];
  // The opponents' trainer, once this plan asks for one and it has loaded.
  const mind = () => (plan().ai && trainer ? mindFor(trainer.game, trainer.step, trainer.choice) : undefined);
  const line = (through = way) => ({ ...lineOf(plan(), through), ai: !!mind() });
  const oddsFor = (through: Way) => odds.get(JSON.stringify(line(through)));
  const turnIn = (p: KeptPlan, n: number) => {
    const { branch, at } = turnAt(p, way, n);
    return branch.turns[at];
  };
  const blank = (name = "Plan 1"): KeptPlan => ({ name, luck: "average", turns: [{}] });
  // Folding is local to this view. Keep it through edits and appended turns
  // until a different plan, fork or removal changes what the turn numbers mean.
  const folded = new Set<number>();
  function follow(through: Way) {
    way = through;
    folded.clear();
  }
  function update(change: (next: KeptPlan) => Way | void) {
    const next = structuredClone(plan());
    const through = change(next);
    if (through) follow(through);
    if (next.observed && next.observed > next.turns.length) next.observed = next.turns.length || undefined;
    plans[current] = next;
    // A first turn left as it was says nothing yet.
    keepPlans(...where, plans.length === 1 && !next.ai && !next.leads && !next.forks && next.turns.length === 1 && !Object.keys(next.turns[0]).length ? [] : plans);
    paint();
  }
  const button = (label: string, className: string, press: () => void) => {
    const node = el("button", label, className);
    node.type = "button";
    node.onclick = press;
    return node;
  };
  const mon = (side: Who, i: number) => teams[side][i];
  const who = (side: Who, i: number) => (side === "opponents" ? "Their " : "") + called(mon(side, i));

  function paintBar() {
    const tabs = el("div", "", "plan-tabs");
    tabs.role = "group";
    tabs.ariaLabel = "Plans";
    for (const [i, p] of plans.entries()) {
      const tab = button(p.name, "", () => {
        current = i;
        follow([]);
        paint();
      });
      tab.ariaPressed = String(i === current);
      tab.dataset.control = "plan" + i;
      tabs.append(tab);
    }
    const copy = button("Copy plan", "text", () => {
      const used = new Set(plans.map((p) => p.name));
      let n = 1;
      while (used.has("Plan " + n)) n++;
      plans.push({ ...structuredClone(plan()), name: "Plan " + n });
      current = plans.length - 1;
      update(() => way);
    });
    copy.dataset.control = "copy";
    copy.disabled = plans.length >= planLimit;
    const remove = button(plans.length > 1 ? "Delete plan" : "Clear plan", "text", () => {
      plans.splice(current, 1);
      if (!plans.length) plans.push(blank());
      current = Math.min(current, plans.length - 1);
      update(() => []);
    });
    remove.dataset.control = "remove";
    const rolls = el("div", "", "plan-luck");
    rolls.role = "group";
    rolls.ariaLabel = "Rolls";
    rolls.append(el("small", "Your rolls"));
    for (const luck of lucks) {
      const pick = button(luckNames[luck], "", () => update((p) => void (p.luck = luck)));
      pick.ariaPressed = String((plan().luck ?? "average") === luck);
      pick.dataset.control = luck;
      rolls.append(pick);
    }
    bar.replaceChildren(tabs, copy, remove, rolls);
    if (plan().observed) {
      const observed = el("div", "", "plan-history");
      observed.append(`Simulations start after turn ${plan().observed}. `,
        button("Reroll from turn 1", "text", () => update(p => { delete p.observed; })));
      bar.append(observed);
    }
    if ((plan().finishBy ?? 0) > line().turns.length) {
      const extra = el("div", "", "plan-history");
      extra.append(`If still fighting, trials use automatic attacks through turn ${plan().finishBy}. `,
        button("Stop at last planned turn", "text", () => update(p => { delete p.finishBy; })));
      bar.append(extra);
    }
    if (!trainer || !hasMinds(trainer.game)) return;
    const theirs = el("div", "", "plan-luck");
    theirs.role = "group";
    theirs.ariaLabel = "Opponents’ moves";
    theirs.append(el("small", "Their moves"));
    for (const [on, text] of [[false, "Strongest"], [true, "Game AI"]] as const) {
      const pick = button(text, "", () =>
        update((p) => {
          if (on) p.ai = true;
          else delete p.ai;
        }),
      );
      pick.ariaPressed = String(!!plan().ai === on);
      pick.dataset.control = "ai" + on;
      if (on) pick.dataset.tooltip = "Spoiler: shows what this trainer is likely to do";
      theirs.append(pick);
    }
    bar.append(theirs);
  }

  const listed = (side: Who, places: number[], switching = false) =>
    places.map((i) => memberOption(keyOf(teams, side, i), mon(side, i), switching));
  function health(now: number, max: number, before = now) {
    const track = el("div", "", "hp-track");
    const share = (n: number) => (n * 100) / max + "%";
    const left = el("i", "", "left"),
      lost = el("i", "", "lost");
    left.style.width = share(Math.min(now, before));
    lost.style.width = share(Math.max(0, before - now));
    track.dataset.level = now * 5 <= max ? "low" : now * 2 <= max ? "half" : "high";
    track.append(left, lost);
    return track;
  }
  function pills(scene: Scene, side: Who, i: number) {
    const b = scene[side][i];
    const marks = [
      b.status && statuses[b.status],
      ...boostStats.map((s) => b.boosts[s] && signed(b.boosts[s]) + " " + (mon(side, i).rules.gen === 1 && s === "SpA" ? "Spc" : s)),
      ...(["acc", "eva"] as const).map((k) => b.sight?.[k] && `${signed(b.sight[k])} ${sightNames[k]}`),
      ...Object.entries(b.marks ?? {}).map(([name, { left, move }]) => markNames[name] && markNames[name] + (["DISABLE", "ENCORE", "BIND"].includes(name) && move ? `: ${move}` : "") + (left && name !== "CONFUSION" ? ` · ${left} ${left === 1 ? "turn" : "turns"}` : "")),
      b.decoy && "Substitute",
      b.going && b.going.move + (b.going.left ? ` · ${b.going.left} more ${b.going.left === 1 ? "turn" : "turns"}` : ""),
      choices(teams, scene, side, i).caught && "Caught: " + choices(teams, scene, side, i).caught,
      b.rage !== undefined && !b.going && "Rage" + (b.rage ? ` · hit ${b.rage}×` : ""),
      b.ability !== undefined && (b.ability || "No ability"),
      b.seeded && "Leech Seed",
      b.spent && mon(side, i).details?.item && "Item used",
    ].filter(Boolean) as string[];
    const row = el("div", "", "plan-pills");
    for (const mark of marks) {
      const pill = el("small", mark);
      if (mark.startsWith("+")) pill.className = "plan-up";
      if (mark.startsWith("−")) pill.className = "plan-down";
      row.append(pill);
    }
    row.hidden = !marks.length;
    return row;
  }

  // What the game's AI might do, in a few words.
  function wording({ act }: Choice) {
    const target = act.target === undefined ? -1 : placeOf(teams, "party", act.target);
    return act.switch !== undefined ? "Switch to " + called(mon("opponents", Number(act.switch))) : act.item ?? (act.move ?? "Nothing") + (target < 0 ? "" : " at " + called(mon("party", target)));
  }

  // One Pokémon's turn: how it stands, what it does and how that goes.
  function actor(n: number, played: Played, side: Who, i: number) {
    const { before: scene } = played;
    const id = keyOf(teams, side, i),
      foes = across(side);
    const asked = turnIn(plan(), n)[side]?.[id] ?? {};
    const step = played.steps.find((s) => s.side === side && s.mon === i);
    const { hp, max } = scene[side][i];
    const card = el("div", "", "plan-actor");
    card.dataset.side = side;
    const text = el("div", "", "plan-who");
    const identity = el("div", "", "plan-identity");
    identity.append(el("strong", called(mon(side, i))), pills(scene, side, i));
    text.append(icon(mon(side, i)), identity, health(hp, max), el("small", `${hp}/${max} HP`));
    card.append(text);

    const give = (next: Act | undefined) =>
      update((p) => {
        const turn = turnIn(p, n);
        const acts = (turn[side] ??= {});
        if (next && Object.keys(next).length) acts[id] = next;
        else delete acts[id];
        if (!Object.keys(acts).length) delete turn[side];
      });
    const control = (part: string) => [n, side, id, part].join();
    const can = choices(teams, scene, side, i);
    // What each move would do to the one it's aimed at, as things stand.
    const wanted = placeOf(teams, foes, asked.target);
    const slots = scene.out[foes].flatMap((j, slot) => (j === null ? [] : [slot]));
    const slot = Math.max(0, scene.out[foes].indexOf(wanted)),
      aim = slots.includes(slot) ? slot : slots[0];
    const out = Object.fromEntries(sides.map((s) => [s, scene.out[s].map((j) => (j === null ? undefined : posed(mon(s, j), scene[s][j])))])) as unknown as Out;
    const from = { side, slot: scene.out[side].indexOf(i) };
    const { rules } = mon(side, i);
    const damage = (name: string) => {
      const hits = typeof asked.hits === "number" && moveID(asked.calls ?? asked.move ?? "") === moveID(name) ? asked.hits : undefined;
      const power = retaliates(scene, side, moveID(name)) ? 2 : undefined;
      const hit = aim === undefined ? undefined : hitRange(out[side][from.slot], out[foes][aim], name, { ...supported(scene.field, out, from, { side: foes, slot: aim }), hits, power });
      return hit ? range(hit) : "";
    };
    // Everything the game's AI might do here, and the one the plan goes with.
    const options = step?.options ?? [];
    const chosen = options.length ? wording(options[0]) : "";
    const known = asked.move && !can.held && !can.moves.some((m) => moveID(m) === moveID(asked.move!)) ? [asked.move] : [];
    const auto = step?.kind === "move" && asked.move === undefined && !asked.switch && !asked.item ? step.name : null;
    const automatic = chosen ? `${chosen} (Game AI)` : auto ? `${auto} (strongest)` : "Strongest attack";
    const value = can.held ? "" : asked.switch !== undefined ? "s:" + asked.switch : asked.item ? "i:" + asked.item : asked.move === null ? "none" : asked.move ? "m:" + (can.moves.find((m) => moveID(m) === moveID(asked.move!)) ?? asked.move) : "";
    const what = picker(
      `Turn ${n + 1}: what ${who(side, i)} does`,
      control("act"),
      can.held
        ? [["", [["", can.going ? "Keeps using " + can.going : can.moves[0] ? "Finishes " + can.moves[0] : "Has to recharge"]]]]
        : [
            ["", can.caught ? [["", `Can’t move, caught in ${can.caught}`]] : can.going ? [["", "Keeps using " + can.going]] : [["", automatic], ["none", "Does nothing"]]],
            ["Moves", (can.going ? [] : [...can.moves, ...known]).map((m) => moveOption(m, damage(m), rules))],
            [can.trapped ? "Can’t switch: " + can.trapped : "Switch to", listed(side, can.bench, true), !!can.trapped],
            ["Use an item", itemOptions(rules.gen)],
          ],
      value,
      (v) => {
        const target = asked.target !== undefined ? { target: asked.target } : {};
        give(v === "none" ? { move: null } : v.startsWith("m:") ? { move: v.slice(2), ...target } : v.startsWith("s:") ? { switch: v.slice(2) } : v.startsWith("i:") ? { item: v.slice(2) } : target);
      },
    );
    what.disabled = can.held;
    const controls = el("div", "", "plan-controls");
    controls.append(what);
    // What Metronome and the like turn into.
    const draws = step?.kind === "move" && step.name && !can.held ? drawable(step.name, teams, scene, side, i) : [];
    if (draws.length)
      controls.append(picker(`Turn ${n + 1}: what ${step!.name} uses`, control("calls"), [["", [["", !asked.calls && step!.calls ? `Uses ${step!.calls}` : "Uses a random move"]]], ["Uses", draws.map((m): [string, string] => [m, [m, damage(m)].filter(Boolean).join(" · ")])]], draws.find((m) => asked.calls && moveID(m) === moveID(asked.calls)) ?? "", (v) => {
        const { calls: _, hits: _hits, result: _result, ...rest } = asked;
        give(v ? { ...rest, ...(asked.move === undefined && { move: step!.name }), calls: v } : rest);
      }));
    const name = step?.kind === "move" ? (step.calls ?? step.name) : null;
    const chosenMove = !can.held && (name || asked.calls || asked.move);
    if (chosenMove) {
      const setCount = (hits?: Act["hits"]) => {
        const { hits: _, ...rest } = asked;
        give({ ...rest, move: step?.name ?? asked.move, ...(step?.calls && { calls: step.calls }), ...(hits && { hits }) });
      };
      const picker = hitPicker(out[side][from.slot], chosenMove, `Turn ${n + 1}: ${who(side, i)}’s ${chosenMove} hits`, setCount, {
        turn: asked, roll: () => setCount("roll"),
      });
      if (picker) {
        picker.dataset.control = control("hits");
        controls.append(picker);
      }
    }
    if (name) {
      const id = moveID(name),
        effect = effectOf(name, rules.gen),
        info = moveInfo(name, rules),
        damaging = info?.kind === "Physical" || info?.kind === "Special";
      if (slots.length > 1 && !can.held && moveReach(name, rules).reach === "one" && !effect.at) {
        const row = el("div", "", "aim");
        for (const j of slots.map((s) => scene.out[foes][s]!)) {
          const at = keyOf(teams, foes, j);
          const target = button("", "", () => give({ ...asked, target: at }));
          target.ariaLabel = `${who(side, i)} targets ${who(foes, j)}`;
          target.dataset.tooltip = "";
          target.dataset.control = control("at" + at);
          target.ariaPressed = String(step!.target === null ? j === scene.out[foes][aim] : step!.target === j);
          target.append(icon(mon(foes, j)));
          row.append(target);
        }
        controls.append(row);
      }
      // How it goes. Only what could happen to this move is offered.
      const status = scene[side][i].status;
      const unlikely =
        status === "slp" ? "Wakes up" : status === "frz" ? "Thaws out" : guards.includes(id) && scene[side][i].guarded ? "Works again" : info?.kind === "OHKO" ? "Hits (30%)" : step!.extra ? `${step!.extra.text} (${step!.extra.chance}%)` : "";
      const marks = scene[side][i].marks ?? {};
      const stops = marks.CONFUSION ? `Hurts itself (${rules.gen > 6 ? 33 : 50}%)` : status === "par" ? "Can’t move (25%)" : marks.ATTRACT ? "Can’t move (50%)" : "";
      const selected = resultsOf(asked.result);
      // A different AI choice or an earlier edit can change the move. Keep old picks removable.
      const outcomes = damageResults.filter(([r]) => damaging || selected.includes(r))
        .map(([r, label]): [Result, string] => [r, r === "crit" && (step?.hits ?? 0) > 1 ? "All hits critical" : label]);
      if (effect.at !== "self" || selected.includes("miss")) outcomes.push(["miss", "Misses" + (step!.accuracy ? ` (${100 - step!.accuracy}%)` : "")]);
      if (stops || selected.includes("stopped")) outcomes.push(["stopped", stops || "Can’t move"]);
      const choices = step!.extra?.choices;
      if ((unlikely && !choices) || selected.includes("works")) outcomes.push(["works", unlikely || "Effect unavailable"]);
      for (const status of triStatuses) {
        const choice = choices?.find((c) => c.result === status);
        if (choice) outcomes.push([status, `${statuses[status]} (${choice.chance}%)`]);
        else if (selected.includes(status)) outcomes.push([status, statuses[status] + " (unavailable)"]);
      }
      if (outcomes.length) {
        const luck = plan().luck ?? "average";
        const roll = luck === "average" ? "average" : (luck === "best") === (side === "party") ? "high" : "low";
        const fallback = damaging ? `Plan (${roll})` : "Goes as usual";
        controls.append(...resultPicker(n + 1, who(side, i), control, fallback, outcomes, selected, (result) => {
          const { result: _, ...rest } = asked;
          // A forced second turn can supersede a previously planned switch, item or pass.
          const act = can.held && (rest.switch || rest.item || rest.move === null) ? {} : rest;
          give(result ? { ...act, result } : rest);
        }));
      }
      const replacementLabel = `Turn ${n + 1}: who ${name} brings in` + (field.double ? ` (${who(side, i)})` : "");
      if (step?.forcedSwitch) {
        const { side: team, eligible, incoming, mode } = step.forcedSwitch;
        const { to, ...rest } = asked;
        const row = el("div", "", "plan-forced");
        row.append(el("span", name + " brings in"));
        if (mode === "only" && to === undefined) {
          row.append(el("strong", called(mon(team, incoming)) + " (only choice)"));
        } else {
          const fallback = eligible.length === 1 ? "Only " + called(mon(team, incoming)) : `Random · ${eligible.length} possible`;
          row.append(picker(replacementLabel, control("to"), [
            ["", [["", fallback]]],
            ["Choose a Pokémon", listed(team, eligible)],
          ], mode === "chosen" ? keyOf(teams, team, incoming) : "", (value) => give(value ? { ...rest, to: value } : rest)));
          // An earlier edit may have taken a saved choice off the bench.
          if (to !== undefined && mode !== "chosen") {
            row.append(button("Clear unavailable choice", "text", () => {
              give(rest);
              refocus(control(mode === "only" ? "act" : "to"));
            }));
          }
        }
        controls.append(row);
      } else if (pivots.includes(id) && can.bench.length) {
        const key = can.bench.includes(placeOf(teams, side, asked.to)) ? asked.to! : keyOf(teams, side, can.bench[0]);
        controls.append(picker(replacementLabel, control("to"), [["Brings in", listed(side, can.bench)]], key, (to) => give({ ...asked, to })));
      }
    }
    card.append(controls);
    if (options.length) {
      const odds = el("div", "", "plan-pills plan-options");
      odds.role = "group";
      odds.ariaLabel = `What ${who(side, i)} might do`;
      const same = (o: Choice) => o.act.move === asked.move && o.act.switch === asked.switch && o.act.item === asked.item && (o.act.target === asked.target || asked.target === undefined);
      const picked = options.find(same);
      for (const [at, o] of options.slice(0, 6).entries()) {
        const pick = button("", "", () => give(o === picked ? {} : { ...o.act }));
        pick.append(wording(o) + " ", el("b", percent(o.share)));
        pick.ariaPressed = String(o === picked);
        pick.dataset.control = control("might" + at);
        pick.dataset.tooltip = o === picked ? "Leave it to the game’s AI again" : "Plan for this one";
        odds.append(pick);
      }
      // One fork for each, as far as there's room.
      const each = options.filter((o) => o.share >= 0.05).slice(0, mostEndings - endings(plan()).length + 1);
      if (each.length > 1) {
        const all = button("Fork each", "text", () =>
          update((p) => {
            const at = wholeWay(p, way);
            const put = (through: Way, act: Act) => {
              const { branch, at } = turnAt(p, through, n);
              branch.turns[at] = { ...branch.turns[at], [side]: { ...branch.turns[at][side], [id]: { ...act } } };
            };
            put(at, each[0].act);
            for (const { act } of each.slice(1)) put(fork(p, at, n), act);
            return at;
          }),
        );
        all.ariaLabel = `Fork turn ${n + 1} for each thing ${who(side, i)} might do`;
        all.dataset.tooltip = "Add a fork for each of these, to compare them";
        all.dataset.control = control("each");
        odds.append(all);
      }
      controls.append(odds);
    }
    return card;
  }

  const sentence = (note: Note) => {
    const line = el("span", "", "plan-note");
    if (note.side) line.append(el("b", who(note.side, note.mon!)), " " + note.text);
    else line.textContent = note.text;
    return line;
  };
  function told(step: Step) {
    const line = el("li");
    line.dataset.side = step.side;
    const head = el("div", "", "plan-action");
    const impact = el("div", "", "plan-impact");
    const verb = step.kind === "item" ? "gets " + step.name
      : step.name ? "uses " + step.name + (step.calls ? ", which becomes " + step.calls : "") + (step.hits ? " (" + hitText(step.hits) + ")" : "")
      : step.notes.length ? "" : "does nothing";
    // One that's stopped says why in its notes.
    const stopped = step.kind !== "switch" && !step.strikes.length && step.notes.some((n) => n.side === step.side && n.mon === step.mon && /^(faints before|is asleep|is frozen|flinches|can’t|has to|uses |hurts itself|is too in love)/.test(n.text));
    // The first switch note already names the outgoing Pokémon.
    if (step.kind === "switch") head.append(sentence(step.notes[0]));
    else if (verb && !stopped) head.append(el("b", who(step.side, step.mon)), " " + verb);
    for (const s of step.strikes) {
      const hit = el("div", "", "plan-hit");
      hit.append(el("b", who(s.side, s.mon)));
      if (s.max) {
        hit.append(
          el("span", signed(s.after - s.before) + " HP", "plan-loss"),
          health(s.after, s.hp, s.before),
          el("span", `${s.before} → ${s.after} HP`),
          el("small", [range(s), s.crit ? "critical" : null, s.chance > 0 ? `${percent(s.chance)} to KO` : null].filter(Boolean).join(" · ")),
        );
      } else hit.append(el("span", "no effect"));
      impact.append(hit);
    }
    const notes = step.kind === "switch" ? step.notes.slice(1) : step.notes;
    for (const note of notes) {
      const text = sentence(note);
      const swap = step.forcedSwitch;
      if (swap?.mode === "random" && note.text === "is dragged out")
        text.append(el("small", `Preview · 1 in ${swap.eligible.length}`, "plan-sample"));
      impact.append(text);
    }
    line.append(head, impact);
    return line;
  }
  function conditionsOf({ field: f, clocks, coming }: Scene) {
    const left = (key: string) => (clocks[key] ? ` ${clocks[key]}` : "");
    return [
      f.weather && f.weather + left("weather"),
      f.terrain && f.terrain + " Terrain" + left("terrain"),
      f.trickRoom && "Trick Room" + left("trickRoom"),
      f.gravity && "Gravity" + left("gravity"),
      ...coming.map((c) => `${c.name} in ${c.left} (${c.side === "party" ? "on you" : "on them"})`),
      ...sides.flatMap((side) =>
        Object.entries(f[side] ?? {}).flatMap(([part, on]) => (on && names[part] ? [`${names[part]}${typeof on === "number" && on > 1 ? " ×" + on : ""}${left(side + "." + part)} (${side === "party" ? "yours" : "theirs"})`] : [])),
      ),
    ].filter(Boolean) as string[];
  }

  function paintTurn(n: number, played: Played) {
    const card = el("li", "", "plan-turn");
    const head = el("div", "", "plan-head");
    const label = "Turn " + played.turn;
    const heading = el("h3", label);
    head.append(heading);
    const split = button("Fork", "text", () => {
      update((p) => fork(p, way, n));
      list.querySelector(`[data-split="${n}"]`)?.scrollIntoView({ block: "nearest", behavior: motion() });
    });
    split.ariaLabel = "Fork turn " + played.turn;
    split.dataset.tooltip = "Try this turn another way, and carry on from both";
    split.dataset.control = "fork" + n;
    split.disabled = endings(plan()).length >= mostEndings;
    const drop = button("", "close", () => update((p) => removeTurn(p, way, n)));
    drop.ariaLabel = "Remove turn " + played.turn;
    drop.dataset.tooltip = "";
    drop.hidden = line().turns.length < 2 && !plan().forks;
    head.append(split, drop);
    const pair = el("div", "", "plan-actors");
    for (const side of sides) {
      for (const i of played.before.out[side]) if (i !== null) pair.append(actor(n, played, side, i));
    }
    const story = el("ol", "", "plan-story");
    story.ariaLabel = "What happens in turn " + played.turn;
    story.append(...played.steps.filter((s) => s.kind !== "none" || s.notes.length).map(told));
    if (played.end.length) {
      const end = el("li", "", "plan-end");
      end.append(...played.end.map(sentence));
      story.append(end);
    }
    card.append(head);
    const conditions = conditionsOf(played.before);
    if (conditions.length) card.append(el("small", conditions.join(" · "), "plan-conditions"));
    card.append(pair);
    if (story.childElementCount) {
      card.append(story);
      const toggle = button(label, "fold", () => {
        if (folded.has(n)) folded.delete(n);
        else folded.add(n);
        showControls();
      });
      toggle.dataset.control = "fold" + n;
      pair.id = "plan-actors-" + played.turn;
      toggle.setAttribute("aria-controls", pair.id);
      function showControls() {
        pair.hidden = folded.has(n);
        toggle.ariaExpanded = String(!pair.hidden);
        toggle.dataset.tooltip = pair.hidden ? "Show turn controls" : "Hide controls and keep results";
      }
      showControls();
      heading.replaceChildren(toggle);
    }
    // Who came in for the fallen can be someone else.
    for (const side of sides) {
      const came = played.end.filter((x) => x.side === side && x.text === "comes in").map((x) => x.mon!);
      if (!came.length) continue;
      const free = teams[side].flatMap((_, i) => (played.after[side][i].hp > 0 && !played.after.out[side].includes(i) ? [i] : []));
      if (!free.length) continue;
      const row = el("div", "", "plan-next");
      row.append(el("small", side === "party" ? "You send in" : "They send in"));
      came.forEach((i, at) => {
        row.append(picker(`After turn ${played.turn}: who comes in for ${side === "party" ? "you" : "them"}`, [n, side, "next", at].join(), [["", listed(side, [i, ...free].sort((a, b) => a - b))]], keyOf(teams, side, i), (key) =>
          update((p) => {
            const next = came.map((j) => keyOf(teams, side, j));
            next[at] = key;
            const turn = turnIn(p, n);
            turn.next = { ...turn.next, [side]: next };
          }),
        ));
      });
      card.append(row);
    }
    return card;
  }
  // Each split on a way through: the turn it's at, and its forks.
  function splits(through: Way) {
    const list = branchesOf(plan(), through);
    let turn = 0;
    return list.slice(0, -1).map((b, depth) => ({ depth, turn: (turn += b.turns.length), forks: b.forks! }));
  }
  const letter = (i: number) => String.fromCharCode(65 + i);
  const nameOf = (through: Way) => splits(through).map(({ turn, depth }) => turn + 1 + letter(through[depth])).join(" › ");
  // What one side does in a turn, in a few words.
  const ends: Record<Result, string> = { low: "lowest roll", average: "average roll", high: "highest roll", crit: "critical hit", miss: "misses", works: "works", stopped: "can’t move", par: "paralysis", frz: "freeze", brn: "burn" };
  function gist(played: Played | undefined, asked: TurnPlan, side: Who) {
    const does = (played?.steps ?? []).filter((s) => s.side === side && s.kind !== "none").map((s) => {
      const { result } = asked[side]?.[keyOf(teams, side, s.mon)] ?? {};
      const action = s.kind === "switch" ? "switch to " + called(mon(side, s.target!))
        : s.name + (s.calls ? " → " + s.calls : "") + (s.hits ? " · " + hitText(s.hits) : "");
      const swap = s.forcedSwitch;
      const into = swap ? " → " + (swap.mode === "random" ? "Random" : called(mon(swap.side, swap.incoming))) : "";
      const outcome = resultsOf(result).map((r) => r === "works" && s.extra ? s.extra.text : ends[r]).join(" + ");
      return `${called(mon(side, s.mon))}: ${action}${into}${outcome ? ` (${outcome})` : ""}`;
    });
    return does.join(", ") || "Nothing";
  }
  function paintSplit({ depth, turn, forks }: ReturnType<typeof splits>[number]) {
    const row = el("li", "", "plan-split");
    row.role = "group";
    row.dataset.split = String(turn);
    row.ariaLabel = `Forks of turn ${turn + 1}`;
    forks.forEach((_, i) => {
      const through = wholeWay(plan(), [...way.slice(0, depth), i]);
      const turns = line(through).turns.slice(0, turn + 1);
      const played = playFight(teams, field, { ...line(through), turns }, { desk, mind: mind() }).turns[turn];
      const name = turn + 1 + letter(i);
      const card = el("div", "", "plan-fork");
      const pick = button("", "", () => {
        follow(through);
        paint();
      });
      pick.ariaPressed = String(way[depth] === i);
      pick.dataset.control = ["split", turn, i].join();
      pick.append(el("strong", name));
      for (const side of sides) {
        const text = el("span", gist(played, turns[turn], side));
        text.dataset.side = side;
        pick.append(text);
      }
      const drop = button("", "close", () => update((p) => removeFork(p, through, depth)));
      drop.ariaLabel = "Remove fork " + name;
      drop.dataset.tooltip = "";
      card.append(pick, drop);
      row.append(card);
    });
    return row;
  }
  function leadRow(side: Who, out: number[], at: number) {
    const label = (side === "party" ? "Your lead" : "Their lead") + (out.length > 1 ? " " + (at + 1) : "");
    const row = el("div", "", "plan-lead");
    row.role = "radiogroup";
    row.ariaLabel = label;
    const lead = mon(side, out[at]);
    const head = el("div", "", "plan-lead-head");
    const types = el("span", "", "typing");
    types.append(...lead.types.map(tag));
    head.append(el("h3", label), el("span", title(lead)), types);
    const team = el("div", "", "plan-lineup");
    for (const [i, member] of teams[side].entries()) {
      const choice = el("label");
      tint(choice, member.types[0]);
      const radio = el("input");
      radio.type = "radio";
      radio.name = ["lead", side, at].join();
      radio.value = keyOf(teams, side, i);
      radio.checked = i === out[at];
      radio.ariaLabel = title(member);
      radio.dataset.tooltip = "";
      radio.dataset.control = [radio.name, radio.value].join();
      radio.onchange = () => update((p) => {
        const next = out.map((j) => keyOf(teams, side, j));
        // Picking the other one out trades places.
        const twin = next.indexOf(radio.value);
        if (twin >= 0) next[twin] = next[at];
        next[at] = radio.value;
        p.leads = { ...p.leads, [side]: next };
      });
      choice.append(icon(member), el("span", called(member)), radio);
      team.append(choice);
    }
    row.append(head, team);
    return row;
  }
  function paintLeads(fight: Fight) {
    const card = el("li", "", "plan-turn plan-leads");
    const pair = el("div", "", "plan-pair");
    const first = fight.turns[0]?.before.out;
    for (const side of sides) {
      const column = el("div");
      const out = (first?.[side] ?? []).filter((i): i is number => i !== null);
      column.append(...out.map((_, at) => leadRow(side, out, at)));
      pair.append(column);
    }
    card.append(pair);
    if (fight.start.length) {
      const story = el("div", "", "plan-story");
      story.append(...fight.start.map(sentence));
      card.append(story);
    }
    return card;
  }

  // Every way through, side by side.
  function paintWays() {
    const all = endings(plan());
    if (all.length < 2) return [];
    const table = el("table", "", "plan-ways");
    table.ariaLabel = "Every fork";
    const head = table.createTHead().insertRow();
    for (const text of ["Fork", "Won", "Nobody faints"]) {
      const cell = el("th", text);
      cell.scope = "col";
      head.append(cell);
    }
    const rows = table.createTBody();
    for (const through of all) {
      const row = rows.insertRow();
      const here = through.join() === way.join();
      row.dataset.here = String(here);
      const name = nameOf(through),
        turns = line(through).turns.length;
      const pick = button(name, "text", () => {
        follow(through);
        paint();
      });
      pick.ariaPressed = String(here);
      pick.dataset.control = "way" + through.join();
      const cell = el("th");
      cell.scope = "row";
      cell.append(pick, el("small", turns === 1 ? "1 turn" : turns + " turns"));
      const found = oddsFor(through);
      row.append(cell, ...[found?.won, found?.unhurt].map((share) => el("td", share === undefined ? "…" : percent(share))));
    }
    return [table];
  }
  function paintAside(fight: Fight) {
    const active = controlled();
    drawAside(fight);
    refocus(active);
  }
  function drawAside(fight: Fight) {
    const odds = oddsFor(way);
    const last = fight.turns.at(-1)?.after;
    aside.replaceChildren(...paintWays(), el("h3", (way.length ? nameOf(way) + ", after " : "After ") + (fight.turns.length === 1 ? "turn 1" : `${fight.turns.length} turns`)));
    if (!last) return;
    const sums = el("dl");
    const line = (label: string, share?: number) => sums.append(el("dt", label), el("dd", share === undefined ? "…" : percent(share)));
    line("Nobody of yours faints", odds?.unhurt);
    line("You’ve won", odds?.won);
    line("You’ve lost", odds?.lost);
    aside.append(sums);
    for (const side of sides) {
      const group = el("div", "", "plan-team");
      group.role = "group";
      group.ariaLabel = side === "party" ? "Your party after the plan" : "Their team after the plan";
      group.append(el("div", "", "plan-team-head"));
      group.firstElementChild!.append(el("small", side === "party" ? "Your party" : "Opponents"), el("small", "Faints"));
      teams[side].forEach((m, i) => {
        const { hp, max } = last[side][i];
        const row = el("div", "", "plan-mon");
        row.dataset.down = String(hp <= 0);
        const label = el("div");
        label.append(el("span", called(m)), el("small", hp ? `${hp}/${max}` : "Fainted"), health(hp, max));
        row.append(icon(m), label, el("b", odds ? percent(odds[side][i]) : "…"));
        group.append(row);
      });
      aside.append(group);
    }
    aside.append(el("small", `HP is from the plan. Percentages are from playing it ${tries} times with random rolls, misses, critical hits, forced switches and extra effects. A result you set stays as you set it. If a Pokémon in the plan has fainted by its turn, whoever is there ${mind() ? "acts for itself" : "uses its strongest attack"}.${mind() ? " Opponents choose as the game’s trainers do, from what they’ve seen so far. The plan goes with their likeliest choice, and the random plays draw a new one each time." : ""}`, "plan-fine"));
  }
  // Counted in short bursts, so typing and scrolling never wait for it.
  function count(fight: Fight) {
    const mine = ++counting;
    paintAside(fight);
    // The one on show first, then the others to compare it with.
    const all = [way, ...endings(plan())].map((through) => line(through));
    const wanted = new Map(all.map((l) => [JSON.stringify(l), l]).filter(([key]) => !odds.has(key as string)) as [string, ReturnType<typeof line>][]);
    const waiting = [...wanted];
    if (!waiting.length) return;
    let [key, about] = waiting.shift()!,
      run = tally(teams, field, about, tries, 25, mind()),
      found: Odds | undefined;
    const next = () => {
      if (mine !== counting || !root.isConnected || root.hidden) return;
      const until = performance.now() + 12;
      let done: boolean | undefined;
      do {
        const { value, done: over } = run.next();
        done = over;
        if (value) found = value;
      } while (!done && performance.now() < until);
      if (!done) return void setTimeout(next);
      odds.set(key, found!);
      paintAside(fight);
      if (!waiting.length) return;
      [key, about] = waiting.shift()!;
      run = tally(teams, field, about, tries, 25, mind());
      setTimeout(next);
    };
    setTimeout(next, 60);
  }

  const motion = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;
  const controlled = () => (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".planner [data-control]")?.dataset.control;
  function refocus(control?: string) {
    if (control && controlled() !== control) root.querySelector<HTMLElement>(`[data-control="${CSS.escape(control)}"]`)?.focus({ preventScroll: true });
  }
  function paint() {
    const active = controlled();
    root.classList.toggle("empty", !teams.party.length);
    if (!teams.party.length || !teams.opponents.length) {
      counting++;
      bar.replaceChildren();
      aside.replaceChildren();
      list.replaceChildren(el("li", "Add a Pokémon to your party to plan this fight.", "plan-none"));
      return;
    }
    // It loads the first time a plan wants it. Until then the fight goes on without.
    if (plan().ai && trainer && !mind()) {
      const wanted = trainer;
      void loadMinds(trainer.game).then(() => trainer === wanted && mind() && !root.hidden && paint(), () => {});
    }
    way = wholeWay(plan(), way);
    const asked = line().turns;
    const fight = playFight(teams, field, line(), { desk, mind: mind() });
    paintBar();
    const end = el("li", "", "plan-foot");
    if (fight.over) end.append(el("strong", { party: "Every opponent has fainted.", opponents: "Your whole party has fainted.", nobody: "Everyone has fainted." }[fight.over]));
    const unused = asked.length - fight.turns.length;
    if (unused) {
      end.append(button(plan().forks ? "Remove the turns after the end" : unused === 1 ? "Remove 1 turn after the end" : `Remove ${unused} turns after the end`, "text", () => update((p) => cutFrom(p, way, fight.turns.length))));
    }
    if (!fight.over && asked.length < longest) {
      const more = button(`Add turn ${asked.length + 1}${way.length ? " to " + nameOf(way) : ""}`, "primary", () => {
        update((p) => void addTurn(p, way));
        list.querySelector<HTMLElement>(".plan-turn:nth-last-child(2)")?.scrollIntoView({ block: "nearest", behavior: motion() });
      });
      more.dataset.control = "more";
      end.append(more);
    }
    const forks = new Map(splits(way).map((s) => [s.turn, s]));
    list.replaceChildren(paintLeads(fight), ...fight.turns.flatMap((t, n) => [...(forks.has(n) ? [paintSplit(forks.get(n)!)] : []), paintTurn(n, t)]), end);
    refocus(active);
    count(fight);
  }
  return {
    root,
    // A search is read-only until the user picks a plan. Append it to the
    // latest local list, or reopen the same strategy if it is already there.
    openStrategy(run: Run, fight: string, strategy: FightPlan) {
      const known = planRoster(run);
      const saved = keptPlans(run.id, fight, known);
      const [result] = checkPlans([{ name: "Strategy", ...strategy }], known);
      const same = saved.findIndex(p => JSON.stringify({ ...p, name: result.name }) === JSON.stringify(result));
      if (same < 0) {
        if (saved.length >= planLimit) return false;
        let n = 1;
        while (saved.some(p => p.name === "Strategy " + n)) n++;
        saved.push({ ...result, name: "Strategy " + n });
        keepPlans(run.id, fight, saved);
      }
      where = [run.id, fight];
      plans = saved;
      current = same >= 0 ? same : plans.length - 1;
      follow([]);
      return true;
    },
    // Draw the fight between these teams. Each fight has its own plans.
    show(next: Teams, conditions: FieldState, run: Run, fight: string, story?: Trainer) {
      teams = next;
      field = conditions;
      odds = new Map();
      trainer = story;
      desk = bench();
      if (run.id !== where[0] || fight !== where[1]) {
        where = [run.id, fight];
        // Someone boxed for now stays in the plan, and is passed over until they're back.
        plans = keptPlans(run.id, fight, planRoster(run));
        if (!plans.length) plans = [blank()];
        current = 0;
        follow([]);
      }
      paint();
    },
    // Read what's kept again the next time it's shown.
    forget: () => void (where = ["", ""]),
    stop: () => void counting++,
  };
}
