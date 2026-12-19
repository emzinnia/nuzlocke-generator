import { classicRules, ruleLabels, games, genName, rosterName, type Rules } from "./games.ts";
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
  const options = (Object.keys(ruleLabels) as (keyof typeof ruleLabels)[]).map((key) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.onchange = () => {
      const enabled = options.filter((o) => o.input.checked).map((o) => o.key);
      change(run, { enabled, notes: run.rules?.notes ?? "" });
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
    run = next;
    if (switched) activate(tabs[0]);
    const current = run.rules ?? classicRules;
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
