import { schemaFor, supportsStrict } from "./game-schema.ts";
import { trainerPanel } from "./trainer-panel.ts";
import { statsPanel } from "./stats-panel.ts";
import { ruleList } from "./custom-rules.ts";
import { games, genName, rosterName } from "./games.ts";
import {
  classicRules,
  ruleLabels,
  packages,
  applyPackage,
  packageFor,
  type Rules,
} from "./rulesets.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";

export function gamePanel(client: () => Client) {
  const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>("#editor-tabs button"));
  const showTrainer = trainerPanel(client);
  const showStats = statsPanel();
  const showRules = ruleList(change);
  const rules = document.getElementById("rule-options")!;
  const summary = document.getElementById("game-base")!;
  const edit = document.getElementById("edit-custom-game")!;
  let run: Run;
  const strict = document.querySelector<HTMLInputElement>("#strict-mode")!;
  strict.onchange = () => {
    if (
      !client().change({
        action: "game",
        runId: run.id,
        id: crypto.randomUUID(),
        game: run.game,
        base: run.gameVersion,
        strict: strict.checked,
      })
    )
      show(run);
  };
  function activate(selected: HTMLButtonElement) {
    for (const tab of tabs) {
      const active = tab === selected;
      tab.ariaSelected = String(active);
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")!)!.hidden = !active;
    }
  }
  const compact = new ResizeObserver(([entry]) => {
    for (const tab of tabs) tab.toggleAttribute("data-tooltip", entry.contentRect.width < 210);
  });
  compact.observe(document.getElementById("editor-tabs")!);
  for (const tab of tabs) {
    tab.onclick = () => activate(tab);
    tab.onkeydown = (e) => {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const delta = e.key === "ArrowLeft" ? -1 : 1;
      const next =
        e.key === "Home"
          ? tabs[0]
          : e.key === "End"
            ? tabs[tabs.length - 1]
            : tabs[(tabs.indexOf(tab) + delta + tabs.length) % tabs.length];
      activate(next);
      next.focus();
    };
  }
  const picker = document.querySelector<HTMLSelectElement>("#ruleset-package")!;
  const preview = document.getElementById("ruleset-preview")!;
  const active = document.getElementById("active-rules")!;
  const extras = document.getElementById("package-clauses")!;
  const modified = new Option("", "");
  modified.disabled = true;
  picker.add(modified);
  for (const pack of packages) picker.add(new Option(pack.name, pack.name));

  function choose() {
    const pack = packages.find((p) => p.name === picker.value);
    if (!pack) return;
    preview.querySelector("p")!.textContent = pack.description;
    const lines = [
      ...pack.enabled
        .filter((key) => !schemaFor(run)?.hiddenRules.includes(key))
        .map((key) => ruleLabels[key]),
      ...pack.clauses.map((c) => c.text),
    ];
    preview.querySelector("ul")!.replaceChildren(
      ...lines.map((text) => {
        const li = document.createElement("li");
        li.textContent = text;
        return li;
      }),
    );
    preview.hidden = false;
    active.hidden = true;
  }
  picker.onchange = choose;
  document.getElementById("apply-package")!.onclick = () => {
    const pack = packages.find((p) => p.name === picker.value);
    if (pack) change(run, applyPackage(pack, run.rules));
    picker.focus({ preventScroll: true });
  };
  document.getElementById("cancel-package")!.onclick = () => {
    showPackage(run.rules ?? classicRules);
    picker.focus({ preventScroll: true });
  };

  function showPackage(current: Rules) {
    const pack = packageFor(current);
    const checked = current.preset?.clauses ?? [];
    const changed =
      current.enabled.length !== pack.enabled.length ||
      current.enabled.some((key) => !pack.enabled.includes(key)) ||
      checked.length !== pack.defaults.length ||
      checked.some((i) => !pack.defaults.includes(i));
    modified.hidden = !changed;
    modified.text = pack.name + " (edited)";
    picker.value = changed ? "" : pack.name;
    preview.hidden = true;
    active.hidden = false;
    if (extras.dataset.name !== pack.name) {
      extras.dataset.name = pack.name;
      extras.replaceChildren(
        ...pack.clauses.map(({ text, index }) => {
          const label = document.createElement("label");
          const input = document.createElement("input");
          input.type = "checkbox";
          input.value = String(index);
          input.onchange = () => {
            const clauses = [...extras.querySelectorAll<HTMLInputElement>("input:checked")].map(
              (e) => Number(e.value),
            );
            change(run, { ...run.rules!, preset: { name: pack.name, clauses } });
          };
          label.append(input, text);
          return label;
        }),
      );
    }
    for (const input of extras.querySelectorAll("input"))
      input.checked = checked.includes(Number(input.value));
  }
  const options = (Object.keys(ruleLabels) as (keyof typeof ruleLabels)[]).map((key) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.onchange = () => {
      const dupes = options.find((o) => o.key === "dupes")!.input.checked;
      // The Champs subclause only applies while the dupes clause is on.
      const enabled = options
        .filter((o) => o.input.checked && (o.key !== "dupeChamps" || dupes))
        .map((o) => o.key);
      change(run, { ...(run.rules ?? classicRules), enabled });
    };
    label.append(input, ruleLabels[key]);
    if (key === "dupeChamps") label.className = "subclause";
    rules.append(label);
    return { key, input, label };
  });
  function change(source: Run, value: Rules) {
    if (
      !client().change({
        action: "rules",
        runId: source.id,
        id: crypto.randomUUID(),
        base: source.rulesVersion ?? "",
        rules: value,
      })
    )
      show(run);
  }
  function show(next: Run) {
    const switched = run?.id !== next.id;
    const updated =
      switched || run.rulesVersion !== next.rulesVersion || run.strict !== next.strict || run.game !== next.game;
    run = next;
    if (switched) activate(tabs[0]);
    document.getElementById("strict-option")!.hidden = !supportsStrict(run);
    strict.checked = !!run.strict;
    document.getElementById("strict-description")!.textContent =
      "Only show options available in " + games[run.game].name.replace(/!$/, "") + ".";
    showTrainer(next);
    showStats(next);
    const current = run.rules ?? classicRules;
    if (updated) showPackage(current);
    const schema = schemaFor(run);
    const expLabel = document.getElementById("exp-share-label")!;
    if (updated) expLabel.textContent = schema?.expShareLabel ?? "Exp. Share";
    for (const option of options) {
      option.label.hidden =
        !!schema?.hiddenRules.includes(option.key) ||
        (option.key === "dupeChamps" && !current.enabled.includes("dupes"));
      option.input.checked = current.enabled.includes(option.key);
    }
    if (updated) showRules(run);
    const { name, gen, region } = games[run.game];
    summary.textContent = run.customGame
      ? name + " · " + rosterName(run.customGame.gen) + " roster"
      : region + " · " + genName(gen);
    edit.textContent = run.customGame ? "Edit custom game" : "+ Custom game";
  }
  return { show, roster: () => activate(tabs[0]) };
}
