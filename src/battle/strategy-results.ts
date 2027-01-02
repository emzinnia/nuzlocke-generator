import { moveHits, moveInfo, type Combatant } from "../red/battle.ts";
import { choices, keyOf, placeOf, posed, type Act, type Fight, type FightPlan, type Played, type Result } from "./fight.ts";
import { statuses } from "./conditions.ts";
import { longest } from "./fight-plan.ts";
import { called, el, icon, tag, title } from "./parts.ts";
import type { SearchResult, StrategyTeams } from "./strategy.ts";
import type { Who } from "./turn.ts";

export type Detour = { label: string; after: FightPlan };
type Change = { label: string; side: Who; key: string; act: Act };
const sides = ["party", "opponents"] as const;
const percent = (rate: number) => +(rate * 100).toFixed(1) + "%";
const countHits = (n: number) => n + (n === 1 ? " hit" : " hits");

function button(text: string, style: string, click: () => void) {
  const control = el("button", text, style);
  control.type = "button";
  control.onclick = click;
  return control;
}
// A trainer can have several Pokémon with the same name (e.g. Elesa's
// two Emolga). Keep the numbers stable through switches and knockouts.
function label(team: Combatant[], index: number) {
  const name = called(team[index]);
  const matches = team.filter(mon => called(mon) === name);
  return matches.length === 1 ? name : name + " " + (matches.indexOf(team[index]) + 1);
}
function nameplate(team: Combatant[], index: number) {
  const mon = team[index];
  const unit = el("span", "", "strategy-name");
  unit.append(icon(mon), el("span", label(team, index)));
  unit.title = title(mon);
  return unit;
}

// Only offer events for moves that took place, and alternative moves
// the opposing Pokémon could choose at the start of this turn.
function changes(teams: StrategyTeams, turn: Played): Change[] {
  const options: Change[] = [];
  for (const { side, mon, kind, name, strikes, extra, accuracy, hits } of turn.steps) {
    if (kind !== "move" || !name) continue;
    const key = keyOf(teams, side, mon);
    const actor = label(teams[side], mon);
    const add = (result: Result, text: string) => {
      options.push({ label: actor + " · " + text, side, key, act: { move: name, result } });
    };
    if (accuracy !== null && accuracy < 100) add("miss", name + " misses");
    const limits = hits && moveHits(posed(teams[side][mon], turn.before[side][mon]), name);
    if (limits) for (let n = limits.min; n <= limits.max; n++) {
      if (n !== hits) options.push({ label: actor + " · " + name + " · " + countHits(n), side, key, act: { move: name, hits: n } });
    }
    if (strikes.some(s => s.max > s.min)) {
      add("low", "Lowest roll");
      add("high", "Highest roll");
      if (strikes.some(s => !s.crit)) add("crit", (hits ?? 0) > 1 ? "All hits critical" : "Critical hit");
    }
    if (extra?.choices) for (const { result } of extra.choices) add(result, statuses[result]);
    else if (extra) add("works", extra.text);
  }
  for (const i of turn.before.out.opponents) {
    if (i === null) continue;
    const menu = choices(teams, turn.before, "opponents", i);
    const taken = turn.steps.find(s => s.side === "opponents" && s.mon === i);
    if (menu.held || menu.caught || !taken) continue;
    const mon = teams.opponents[i];
    for (const move of new Set(menu.moves)) {
      if (move === taken.name || !moveInfo(move, mon.rules)) continue;
      options.push({ label: label(teams.opponents, i) + " uses " + move, side: "opponents", key: String(i), act: { move } });
    }
  }
  return options;
}

function changeControl(teams: StrategyTeams, plan: FightPlan, turn: Played, replan: (next: Detour) => void) {
  const choices = changes(teams, turn);
  const box = el("div", "", "strategy-change");
  if (!choices.length || turn.turn >= longest) return box;
  const select = el("select");
  select.ariaLabel = "What changed on turn " + turn.turn + "?";
  select.add(new Option("What changed?", ""));
  for (const [i, c] of choices.entries()) select.add(new Option(c.label, String(i)));
  const apply = button("Replan", "primary", () => {
    const { label, side, key, act } = choices[Number(select.value)];
    const turns = structuredClone(plan.turns.slice(0, turn.turn));
    const actions = turns.at(-1)![side] ??= {};
    actions[key] = { ...actions[key], ...act };
    replan({ label: "Turn " + turn.turn + " · " + label, after: { leads: plan.leads, turns } });
  });
  apply.hidden = true;
  apply.ariaLabel = "Replan after turn " + turn.turn;
  select.onchange = () => { apply.hidden = !select.value; };
  box.append(select, apply);
  return box;
}

function action(teams: StrategyTeams, plan: FightPlan, turn: Played, side: Who, i: number) {
  const mon = teams[side][i];
  const step = turn.steps.find(s => s.side === side && s.mon === i);
  const act = plan.turns[turn.turn - 1][side]?.[keyOf(teams, side, i)];
  const line = el("div", "", "strategy-actor");
  const choice = el("span", "", "strategy-move");
  const outgoing = turn.after[side][i];
  const slot = turn.before.out[side].indexOf(i);
  const replacement = turn.after.out[side][slot];
  // A pivot can come straight back if its replacement is knocked out.
  // Show who took the hit as well as who is out for the next turn.
  const switched = step?.kind === "switch" ? step.target : step?.pivot?.completed ? step.pivot.incoming : null;
  const current = switched ?? (outgoing.hp && replacement != null ? replacement : i);
  const after = turn.after[side][current];
  if (step?.kind === "switch") {
    choice.append("Switch to ", el("b", label(teams[side], current)));
  } else if (act?.switch && !outgoing.hp) {
    choice.append("Faints before switching");
  } else if (act?.item || step?.kind === "item") {
    choice.append(el("b", act?.item ?? step?.name ?? "Item"));
  } else {
    const move = act?.move ?? step?.name;
    if (step?.kind === "none" && !outgoing.hp) choice.append("Faints before moving");
    else if (move) {
      const type = moveInfo(move, mon.rules)?.type;
      if (type) choice.append(tag(type));
      choice.append(el("b", move));
      if (step?.hits) choice.append(el("small", countHits(step.hits)));
      const foe = side === "party" ? "opponents" : "party";
      const target = act?.target !== undefined ? placeOf(teams, foe, act.target) : turn.before.field.double ? step?.target : null;
      if (target != null && teams[foe][target]) choice.append(" → " + label(teams[foe], target));
      if (act?.result) {
        const outcome: Record<Result, string> = {
          miss: "Miss", crit: "Critical hit", high: "High roll", low: "Low roll", average: "Average roll",
          works: "Effect triggered", stopped: "Stopped", ...statuses,
        };
        choice.append(el("small", [act.result].flat().map(part => outcome[part]).join(" + ")));
      }
    } else if (turn.before[side][i].resting) choice.append("Recharge");
    else if (!outgoing.hp) choice.append("Faints before moving");
    else choice.append("No move");
  }
  if (current !== i && step?.kind !== "switch") choice.append(" → " + label(teams[side], current));
  if (!after.hp && replacement != null && replacement !== current && turn.after[side][replacement].hp) {
    choice.append(el("small", (side === "party" ? "Send in " : "Next up · ") + label(teams[side], replacement)));
  }
  const hp = el("small", after.hp ? after.hp + "/" + after.max + " HP" : "Fainted");
  if (!after.hp) hp.className = "strategy-ko";
  line.append(nameplate(teams[side], i), choice, hp);
  return line;
}

function turnList(teams: StrategyTeams, plan: FightPlan, forecast: Fight, replan: (next: Detour) => void) {
  const section = el("section", "", "strategy-turns");
  const head = el("div", "", "strategy-heading");
  head.append(el("span", "Turn"), el("span", "Your action"), el("span", "Expected response"), el("span", "Alternatives"));
  const list = el("ol");
  list.ariaLabel = "Suggested turns";
  section.append(head, list);
  for (const turn of forecast.turns) {
    const row = el("li");
    const past = turn.turn <= (plan.observed ?? 0);
    row.classList.toggle("strategy-past", past);
    row.append(el("span", String(turn.turn), "strategy-number"));
    for (const side of sides) {
      const cell = el("div", "", "strategy-side");
      cell.dataset.side = side;
      for (const i of turn.before.out[side]) if (i !== null) cell.append(action(teams, plan, turn, side, i));
      row.append(cell);
    }
    row.append(past ? el("small", "Played") : changeControl(teams, plan, turn, replan));
    list.append(row);
  }
  return section;
}

export type Suggestion = { result: SearchResult; index: number; change?: string };

export function recommendation(teams: StrategyTeams, current: Suggestion, forecast: Fight, actions: {
  choose: (index: number) => void;
  open: (plan: FightPlan) => void;
  replan: (next: Detour) => void;
  back: () => void;
}) {
  const { result, index, change } = current;
  const { strategies, options, simulations, explored } = result;
  const selected = strategies[index];
  const { plan, deathless, won, lost, unfinished } = selected;
  const view = el("div", "", "strategy-report");
  const heading = el("div", "", "strategy-summary");
  const intro = el("div");
  const headingText = index ? "Plan " + (index + 1) : !strategies[0].won ? "No wins in these trials" :
    !strategies[0].deathless ? "No deathless wins in these trials" : "Best strategy tested";
  const title = el("h3", headingText);
  title.tabIndex = -1;
  intro.append(title, el("small", explored.toLocaleString() + " actions tested · " + simulations.toLocaleString() +
    " simulations · " + (options.ai ? "Trainer AI" : "Strongest opposing attacks")));
  heading.append(intro, button("Open in Turn by turn", "primary", () => actions.open(plan)));
  if (change) {
    const trail = el("div", "", "strategy-trail");
    trail.append(button("← Previous plan", "text", actions.back), el("strong", change),
      el("span", "Replanned from turn " + ((plan.observed ?? 0) + 1)));
    view.append(trail);
  }
  view.append(heading);
  if (!strategies[0].won) view.append(el("p", "Try a longer search or check the team in Matchups. The plans below may end before the fight is over.", "strategy-warning"));
  const tabs = el("div", "", "strategy-picks");
  tabs.role = "group";
  tabs.ariaLabel = "Ranked strategies";
  for (const [n, candidate] of strategies.entries()) {
    const p = candidate.plan;
    const remaining = p.turns.length - (p.observed ?? 0);
    const pick = button("", "", () => actions.choose(n));
    // Show the first decision that distinguishes this option from all
    // earlier suggestions, even if two of them share the same opening.
    const at = strategies.slice(0, n).reduce((latest, { plan }) =>
      Math.max(latest, p.turns.findIndex((t, i) => JSON.stringify(t.party) !== JSON.stringify(plan.turns[i]?.party))),
      p.observed ?? 0);
    const start = p.turns[at];
    const names = Object.entries(start.party!).map(([key, act]) => {
      const who = label(teams.party, placeOf(teams, "party", key));
      const what = act.switch ? "Switch to " + label(teams.party, placeOf(teams, "party", act.switch)) :
        act.move ?? act.item ?? "Automatic";
      return who + " · " + what;
    });
    pick.ariaPressed = String(n === index);
    const summary = "Plan " + (n + 1);
    const score = percent(candidate.deathless) + " deathless · " + percent(candidate.won) + " wins";
    pick.ariaLabel = summary + " · " + names.join(" / ") + " · " + score;
    const detail = el("small", summary);
    detail.append(el("span", " · " + remaining + (remaining === 1 ? " turn" : " turns")));
    pick.append(detail, el("strong", (at > (p.observed ?? 0) ? "Turn " + (at + 1) + " · " : "") + names.join(" / ")),
      el("span", score), el("b", percent(candidate.deathless), "strategy-compact"));
    tabs.append(pick);
  }
  view.append(tabs);
  const results = el("div", "", "strategy-stats");
  for (const [label, rate] of [["Deathless wins", deathless], ["All wins", won], ["Losses", lost], ["Unfinished", unfinished]] as const) {
    const cell = el("div");
    cell.append(el("strong", percent(rate)), el("span", label));
    cell.title = Math.round(rate * options.tries) + " of " + options.tries;
    results.append(cell);
  }
  const risks = el("div", "", "strategy-risk");
  risks.append(el("span", "Fainted in trials"));
  selected.faints.forEach((rate, i) => {
    const member = nameplate(teams.party, i);
    member.append(el("b", percent(rate), rate > 0 ? "strategy-ko" : ""));
    risks.append(member);
  });
  const odds = el("div", "", "strategy-odds");
  odds.append(results, risks);
  view.append(odds);
  if (forecast.over && forecast.over !== "party")
    view.append(el("p", "The expected sequence ends in defeat. Some trials can go differently. Check the risks before using this plan.", "strategy-warning"));
  if (!forecast.over && strategies[0].won)
    view.append(el("p", "The expected fight is still going at the turn limit. Increase the limit to look further ahead.", "strategy-warning"));
  const help = el("p", "HP and hit counts follow the expected battle. If a turn plays out differently, choose what changed to search again from there.", "strategy-help");
  view.append(help, turnList(teams, plan, forecast, actions.replan));
  const note = el("small", "Each finalist was tested " + options.tries +
    " times through turn " + plan.finishBy + ". All wins include deathless wins. If the listed turns run out, your team uses its strongest attacks. " +
    "Unfinished fights don’t count as wins. Rare outcomes can be missed. Opening a plan saves a copy on this device.");
  note.className = "strategy-fine";
  view.append(note);
  return view;
}
