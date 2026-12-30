import { games, genName, generations, hackOf, type Game } from "./games.ts";
import { mascots } from "./mascots.ts";
import { ruleLabels, type Rules } from "./rulesets.ts";
import {
  canRerollRules, draw, eligible, gameChoices, randomizer, rolledRules,
  type Extra, type Options, type Roll,
} from "./randomize.ts";
import "./random-run.css";

const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const { defaults, extras } = randomizer;

function optionsDialog() {
  const dialog = get<HTMLDialogElement>("#randomize-options");
  const sections = dialog.querySelectorAll<HTMLButtonElement>(".roll-sections button");
  const choices = get("#roll-choices");
  const count = get<HTMLSelectElement>("#roll-count");
  const status = get("#roll-status");
  const apply = get("#roll-apply");
  const ids = Object.keys(games) as Game[];
  const checks = new Map<Game, HTMLInputElement>();

  function section(selected: HTMLButtonElement) {
    for (const item of sections) {
      item.ariaPressed = String(item === selected);
      document.getElementById(item.getAttribute("aria-controls")!)!.hidden = item !== selected;
    }
  }
  for (const button of sections) button.onclick = () => section(button);

  function checkbox(parent: HTMLElement, name: string, game?: Game) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    label.append(input);
    if (game) {
      const image = new Image();
      image.alt = "";
      image.src = mascots[games[game].sprite];
      label.append(image);
      checks.set(game, input);
    }
    label.append(name);
    parent.append(label);
    return input;
  }

  const groups = [...generations.map((_, i) => genName(i + 1)), "ROM hacks"].map((name) => {
    const group = document.createElement("div");
    const heading = checkbox(group, name);
    const members = ids
      .filter((id) => (hackOf(id) ? "ROM hacks" : genName(games[id].gen)) === name)
      .map((id) => checkbox(group, games[id].name, id));
    heading.onchange = () => {
      for (const input of members) input.checked = heading.checked;
    };
    choices.append(group);
    return { heading, members };
  });

  const selectors = (Object.keys(extras) as Extra[]).map((key) => {
    const label = document.createElement("label");
    const select = document.createElement("select");
    select.add(new Option("Random", "random"));
    select.add(new Option("Always", "always"));
    select.add(new Option("Never", "never"));
    label.append(extras[key], select);
    get("#roll-extras").append(label);
    return { key, select };
  });
  for (let i = 0; i <= selectors.length; i++) count.add(new Option(String(i), String(i)));

  function read(): Options {
    const selected = (mode: string) => selectors.filter(({ select }) => select.value === mode).map(({ key }) => key);
    return {
      games: ids.filter((id) => checks.get(id)!.checked),
      count: Number(count.value),
      always: selected("always"),
      never: selected("never"),
    };
  }
  function update() {
    for (const { heading, members } of groups) {
      heading.checked = members.every((input) => input.checked);
      heading.indeterminate = !heading.checked && members.some((input) => input.checked);
    }
    const options = read();
    const min = options.always.length, max = selectors.length - options.never.length;
    options.count = Math.min(max, Math.max(min, options.count));
    count.value = String(options.count);
    for (const option of count.options) option.disabled = option.index < min || option.index > max;
    const n = options.games.length, available = eligible(options).length;
    const blocked = options.always.find((key) => options.games.every((id) => randomizer.unavailable[key]?.includes(id)));
    get(".roll-all strong").textContent = n + " selected";
    status.textContent = !n ? "Select at least one game." :
      blocked ? `No selected game supports “${extras[blocked]}”. Choose another game or change Always.` :
      !available && !eligible({ ...options, count: min }).length ?
        "No selected game supports all the rules marked Always. Change a rule or choose another game." :
      !available ? "No selected game supports this many extras. Lower the count or allow more rules." :
      available < n ? `Only ${available} of ${n} games support these rules.` : "";
    apply.disabled = !available;
  }
  function fill(options: Options) {
    for (const [id, input] of checks) input.checked = options.games.includes(id);
    count.value = String(options.count);
    for (const { key, select } of selectors)
      select.value = options.always.includes(key) ? "always" : options.never.includes(key) ? "never" : "random";
    update();
  }
  for (const button of [get("#roll-all"), get("#roll-none")]) {
    button.onclick = () => {
      for (const input of checks.values()) input.checked = button.id === "roll-all";
      update();
    };
  }
  dialog.onchange = update;
  get("#roll-reset").onclick = () => fill(defaults);
  get("#roll-cancel").onclick = get("#randomize-options .close").onclick = () => dialog.close();
  return (options: Options, accept: (value: Options) => void) => {
    fill(options);
    section(sections[0]);
    apply.onclick = () => {
      dialog.close();
      accept(read());
    };
    dialog.showModal();
    get("#roll-games").scrollTop = get("#roll-rules").scrollTop = 0;
    sections[0].focus();
  };
}

export function randomRun() {
  const optionsButton = get("#roll-options");
  const banner = get("#rolled-game");
  const rules = get("#rolled-rules");
  const gameButton = get("#reroll-game");
  const rulesButton = get("#reroll-rules");
  const both = get("#reroll-both");
  let configure: ReturnType<typeof optionsDialog> | undefined;

  return (pool: Game[] | undefined, change: (game: Game, rules: Rules) => void) => {
    for (const el of [optionsButton, banner, rules, both]) el.hidden = !pool;
    if (!pool) return;
    const openOptions = configure ??= optionsDialog();
    let options = { ...defaults, games: pool };
    let roll: Roll;
    function show(next: Roll) {
      roll = next;
      const { name, color, region, gen, sprite } = games[roll.game];
      banner.style.setProperty("--game", color);
      banner.dataset.game = roll.game;
      banner.querySelector("img")!.src = mascots[sprite];
      banner.querySelector("strong")!.textContent = name;
      const hack = hackOf(roll.game);
      banner.querySelector("small")!.textContent = hack
        ? `ROM hack · v${hack.version} · ${hack.mode}`
        : region + " · " + genName(gen);
      const labels = [...randomizer.core.map((key) => ruleLabels[key]), ...roll.extras.map((key) => extras[key])];
      rules.querySelector("ul")!.replaceChildren(...labels.map((text) => {
        const item = document.createElement("li");
        item.textContent = text;
        return item;
      }));
      gameButton.disabled = !gameChoices(options, roll).length;
      rulesButton.disabled = !canRerollRules(options, roll.game);
      both.disabled = eligible(options).length < 2 || options.count === options.always.length ||
        options.count === Object.keys(extras).length - options.never.length;
      change(roll.game, rolledRules(roll));
    }
    gameButton.onclick = () => show(draw(options, roll, "game"));
    rulesButton.onclick = () => show(draw(options, roll, "rules"));
    both.onclick = () => show(draw(options, roll));
    optionsButton.onclick = () => openOptions(options, (next) => {
      const gamesChanged = next.games.join() !== options.games.join();
      const rulesChanged = next.count !== options.count || next.always.join() !== options.always.join() ||
        next.never.join() !== options.never.join();
      if (!gamesChanged && !rulesChanged) return;
      options = next;
      // Keep the other half of the roll when it still fits the new settings.
      if (!rulesChanged && gameChoices(options, roll).length) show(draw(options, roll, "game"));
      else if (!rulesChanged && options.games.includes(roll.game)) show(roll);
      else show(draw(options, roll, gamesChanged ? "both" : "rules"));
    });
    show(draw(options));
  };
}
