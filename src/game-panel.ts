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
  const notes = document.querySelector<HTMLTextAreaElement>("#custom-rules")!;
  const rules = document.getElementById("rule-options")!;
  const summary = document.getElementById("game-base")!;
  const edit = document.getElementById("edit-custom-game")!;
  let run: Run;
  function activate(selected: HTMLButtonElement) {
    for (const tab of tabs) {
      const active = tab === selected;
      tab.ariaSelected = String(active);
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(tab.getAttribute("aria-controls")!)!.hidden = !active;
    }
  }
  for (const tab of tabs) {
    tab.onclick = () => activate(tab);
    tab.onkeydown = (e) => {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key)) return;
      e.preventDefault();
      const next =
        e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[1] : tabs.find((t) => t !== tab)!;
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
      ...pack.enabled.map((key) => ruleLabels[key]),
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
    if (pack) change(run, applyPackage(pack, run.rules?.notes ?? ""));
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
      const enabled = options.filter((o) => o.input.checked).map((o) => o.key);
      change(run, { ...(run.rules ?? classicRules), enabled });
    };
    label.append(input, ruleLabels[key]);
    rules.append(label);
    return { key, input };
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
  let draft: Run;
  notes.onfocus = () => {
    draft = run;
  };
  notes.onblur = () => {
    const original = draft.rules ?? classicRules;
    if (run.id === draft.id && original.notes !== notes.value)
      change(draft, { ...original, notes: notes.value });
    else show(run);
  };
  notes.onkeydown = (e) => {
    if (e.key === "Escape") {
      notes.value = draft.rules?.notes ?? "";
      notes.blur();
    }
  };
  function show(next: Run) {
    const switched = run?.id !== next.id;
    const updated = switched || run.rulesVersion !== next.rulesVersion;
    run = next;
    if (switched) activate(tabs[0]);
    const current = run.rules ?? classicRules;
    if (updated) showPackage(current);
    for (const option of options) option.input.checked = current.enabled.includes(option.key);
    if (switched || document.activeElement !== notes) notes.value = current.notes;
    const { name, gen, region } = games[run.game];
    summary.textContent = run.customGame
      ? name + " · " + rosterName(run.customGame.gen) + " roster"
      : region + " · " + genName(gen);
    edit.textContent = run.customGame ? "Edit custom game" : "+ Custom game";
  }
  return { show, roster: () => activate(tabs[0]) };
}
