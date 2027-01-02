import type { Run } from "../run.ts";
import type { Combatant } from "../red/battle.ts";
import { hasMinds, loadMinds, mindFor, type Mind } from "./ai.ts";
import type { FieldState } from "./conditions.ts";
import { bench, keyOf, playFight, type FightPlan } from "./fight.ts";
import { planLimit } from "./kept-plans.ts";
import { called, el, icon, title } from "./parts.ts";
import { memberOption, picker } from "./picker.ts";
import type { Trainer } from "./planner.ts";
import { bagItems, runSearch, searchStrategies, type StrategyProgress, type StrategyTeams } from "./strategy.ts";
import { recommendation, type Detour, type Suggestion } from "./strategy-results.ts";
import "./strategy.css";

type Battle = { teams: StrategyTeams; field: FieldState; run: Run; fight: string; trainer?: Trainer };

function teamStrip(heading: string, team: Combatant[]) {
  const strip = el("div", "", "strategy-team");
  strip.append(el("small", heading));
  for (const mon of team) {
    const member = el("span");
    member.append(icon(mon), el("span", called(mon)), el("small", "Lv. " + mon.level));
    member.title = [title(mon), mon.moves.join(" / "), mon.details?.item].filter(Boolean).join(" · ");
    strip.append(member);
  }
  return strip;
}

function labeled(name: string, input: HTMLElement) {
  const label = el("label");
  label.append(el("span", name), input);
  return label;
}

// Preserve a finished search when switching views. Changes in the team,
// field, trainer or rules invalidate it, even if a search is still running.
export function strategyView(open: (fight: string, plan: FightPlan) => boolean) {
  const root = el("section", "", "strategy-view");
  root.ariaLabel = "Find Optimal Strategy";
  const setup = el("details", "", "strategy-setup");
  const summary = el("summary", "Search settings");
  const description = el("small");
  summary.append(description);
  const form = el("form");
  const inputs = el("fieldset");
  form.append(inputs);
  setup.append(summary, form);
  const status = el("div", "", "strategy-status");
  const message = el("span");
  message.role = "status";
  const progress = el("progress");
  progress.ariaLabel = "Strategy search";
  const cancel = el("button", "Cancel", "text");
  cancel.type = "button";
  status.append(message, progress, cancel);
  const report = el("div");
  root.append(setup, status, report);

  let battle: Battle;
  let identity = "";
  let controller: AbortController | undefined;
  let inventory = new Map<string, HTMLInputElement>();
  let history: Suggestion[] = [];
  let mind: Mind | undefined;
  let desk = bench();
  const current = () => history.at(-1);
  const items = () => Object.fromEntries([...inventory].filter(([, input]) => input.valueAsNumber > 0)
    .map(([name, input]) => [name, input.valueAsNumber]));
  const counts = () => [...inventory].filter(([, input]) => input.valueAsNumber > 0)
    .map(([name, input]) => input.value + " × " + name).join(", ");
  let selectedLead = "";
  let maxTurns = 16;
  let tries = 250;
  let predict = true;

  function announce(text = "", running = false) {
    message.textContent = text;
    status.hidden = !text;
    progress.hidden = cancel.hidden = !running;
    inputs.disabled = running;
    report.inert = running;
  }
  function stop() {
    controller?.abort();
    controller = undefined;
    announce();
  }
  cancel.onclick = () => {
    stop();
    announce("Search canceled.");
    if (!current()) setup.open = true;
  };
  function clear() {
    stop();
    desk = bench();
    history = [];
    report.replaceChildren();
    setup.open = true;
  }

  function options() {
    const { teams, field, run, trainer } = battle;
    const group = el("div", "", "strategy-controls");
    const rosters = el("div", "", "strategy-rosters");
    rosters.append(teamStrip("Your party", teams.party), teamStrip("Opponents", teams.opponents));
    const goal = el("p", "Maximize wins with zero deaths, then total wins. Try leads, moves and switches with your current team and held items.");
    inputs.replaceChildren(goal, rosters);
    if (!teams.party.length || !teams.opponents.length) {
      inputs.append(el("p", "Add Pokémon to both teams to search for a strategy.", "strategy-warning"));
      return;
    }
    const estimates = [...teams.party, ...teams.opponents].filter(m => m.estimatedMoves);
    if (estimates.length) inputs.append(el("small", "Estimated moves for " + estimates.map(called).join(", ") + ". Check them in Matchups before relying on a plan.", "strategy-estimate"));
    const leads = teams.party.map((m, i) => memberOption(keyOf(teams, "party", i), m));
    if (!leads.some(o => o.value === selectedLead)) selectedLead = "";
    const pick = picker("Strategy lead", "strategy-lead",
      [["", [new Option(field.double ? "Best pair" : "Best lead", ""), ...leads]]],
      selectedLead, v => { selectedLead = v; });
    group.append(labeled(field.double ? "First lead" : "Lead", pick));
    const ai = trainer && hasMinds(trainer.game);
    const enemy = picker("Opponent actions", "strategy-trainer", [["", [
      ...(ai ? [new Option("Trainer AI if available", "auto")] : []),
      new Option("Strongest attack", "power"),
    ]]], ai && predict ? "auto" : "power", v => { predict = v === "auto"; });
    enemy.disabled = !ai;
    group.append(labeled("Opponent actions", enemy));
    const turns = el("input");
    turns.type = "number";
    turns.required = true;
    turns.min = "1";
    turns.max = "30";
    turns.valueAsNumber = maxTurns;
    turns.onchange = () => { if (turns.validity.valid) maxTurns = turns.valueAsNumber; };
    group.append(labeled("Turn limit", turns));
    group.append(labeled("Trials per finalist", picker("Trials per finalist", "strategy-tries",
      [["", [100, 250, 500].map(n => new Option(String(n), String(n)))]], String(tries), v => { tries = Number(v); })));
    const submit = el("button", "Run simulations", "primary strategy-run");
    submit.type = "submit";
    group.append(submit);

    const names = bagItems(teams.party[0].rules.gen, run.rules);
    const previous = items();
    inventory = new Map();
    const bag = el("details", "", "strategy-bag");
    const bagLabel = el("summary");
    const pack = el("div", "", "strategy-inventory");
    for (const name of names) {
      const qty = el("input");
      qty.type = "number";
      qty.min = "0";
      qty.max = "999";
      qty.inputMode = "numeric";
      qty.placeholder = "0";
      qty.value = previous[name] ? String(previous[name]) : "";
      inventory.set(name, qty);
      pack.append(labeled(name, qty));
    }
    const label = () => { bagLabel.textContent = "Bag · " + (counts() || "Empty"); };
    label();
    bag.addEventListener("input", label);
    bag.append(bagLabel, el("small", "Enter only the items your rules allow. Quantities cover this whole battle, including both partners in doubles."), pack);
    inputs.append(names.length ? bag : el("p", "Your rules prohibit bag items in battle.", "strategy-banned"), group);
    description.textContent = "";
  }

  function showResult(focus = true) {
    const suggestion = current()!;
    const { teams, field, fight } = battle;
    const { options, strategies } = suggestion.result;
    const plan = strategies[suggestion.index].plan;
    const forecast = playFight(teams, field, plan, { desk, mind });
    description.textContent = options.tries + " trials per finalist · " + (counts() || "No bag items");
    const view = recommendation(teams, suggestion, forecast, {
      choose(index) {
        suggestion.index = index;
        showResult(false);
        report.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
      },
      open(plan) {
        if (!open(fight, plan)) announce("This fight already has " + planLimit + " plans. Free a slot in Turn by turn to add another.");
      },
      replan: change => void simulate(change),
      back() {
        history.pop();
        announce();
        showResult();
      },
    });
    setup.open = false;
    report.replaceChildren(view);
    if (focus) {
      view.querySelector("h3")!.focus({ preventScroll: true });
      root.scrollIntoView({ block: "start" });
    }
  }

  function tick({ stage, done, total }: StrategyProgress) {
    const label = stage === "search" ? "Searching turn " + (done + 1) + " of up to " + total :
      (stage === "screen" ? "Testing plans" : "Comparing finalists") + " · " + done + " / " + total;
    if (message.textContent !== label) message.textContent = label;
    progress.max = total;
    progress.value = done;
  }
  async function simulate(change?: Detour) {
    if (change) stop();
    else clear();
    const task = controller = new AbortController();
    const { teams, field, trainer, run } = battle;
    announce("Preparing the battle…", true);
    progress.removeAttribute("value");
    if (change) root.scrollIntoView({ block: "start" });
    cancel.focus({ preventScroll: true });
    try {
      if (trainer && predict) await loadMinds(trainer.game);
      if (task.signal.aborted) return;
      const ai = trainer && predict ? mindFor(trainer.game, trainer.step, trainer.choice) : undefined;
      const search = searchStrategies(teams, field, {
        tries, maxTurns, bag: items(), ...(change ? { after: change.after } : selectedLead ? { leads: [selectedLead] } : {}),
      }, { mind: ai, rules: run.rules });
      const result = await runSearch(search, tick, task.signal);
      if (task.signal.aborted) return;
      mind = ai;
      history.push({ result, index: 0, change: change?.label });
      announce();
      showResult();
    } catch (error) {
      if (task.signal.aborted) return;
      announce(error instanceof Error ? error.message : "Couldn’t simulate this fight.");
    } finally {
      if (controller === task) controller = undefined;
    }
  }

  form.oninput = () => { if (history.length) clear(); };
  form.onchange = () => { if (history.length) clear(); };
  form.onsubmit = event => {
    event.preventDefault();
    void simulate();
  };

  return {
    root, stop,
    forget() {
      clear();
      identity = selectedLead = "";
      inventory.clear();
    },
    show(teams: StrategyTeams, conditions: FieldState, run: Run, fight: string, trainer?: Trainer) {
      // Checking one attack in Matchups must not discard a finished search.
      const plain = ({ model: _, rules, standing, ...mon }: Combatant) => {
        const { crits, ...start } = standing ?? {};
        return { ...mon, standing: start };
      };
      const key = JSON.stringify([run.id, run.game, fight, trainer, conditions, run.rules?.enabled.includes("items"),
        teams.party[0]?.rules, teams.party.map(plain), teams.opponents.map(plain)]);
      if (key === identity) return;
      const previous = identity && (controller || current());
      if (!identity || run.id !== battle.run.id || fight !== battle.fight) {
        inventory.clear();
        selectedLead = "";
      }
      clear();
      battle = { teams, field: structuredClone(conditions), run, fight, trainer };
      identity = key;
      options();
      if (previous) announce("Battle changed. Run simulations again for the new conditions.");
    },
  };
}
