import { showHackSupport } from "./rom-hack-panel.ts";
import { schemaFor, supportsStrict } from "./game-schema.ts";
import { trainerPanel } from "./trainer-panel.ts";
import { statsPanel } from "./stats-panel.ts";
import { ruleList } from "./custom-rules.ts";
import { games, genName, rosterName, hackOf } from "./games.ts";
import {
  classicRules,
  ruleLabels,
  packages,
  applyPackage,
  maxWording,
  packageFor,
  ruleText,
  withWording,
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
        ...(run.customGame && { customGame: run.customGame }),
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
        .map((key) => run.rules?.wording?.[key] ?? ruleLabels[key]),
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

  // A checkbox with the rule's text, which the pencil lets you reword.
  function ruleRow(key: keyof typeof ruleLabels | number) {
    const row = document.createElement("div");
    row.className = "rule";
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    const text = document.createElement("span");
    text.id = "rule-text-" + key;
    label.append(input, text);
    const reword = document.createElement("button");
    reword.type = "button";
    reword.ariaLabel = "Reword rule";
    reword.setAttribute("aria-describedby", text.id);
    reword.dataset.tooltip = "";
    reword.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 13 .6-2.9L11 2.7l2.3 2.3-7.4 7.4z"/></svg>';
    reword.onclick = () => {
      const source = run;
      const before = source.rules ?? classicRules;
      const field = document.createElement("textarea");
      field.rows = 1;
      field.maxLength = maxWording;
      field.value = ruleText(before, key);
      field.ariaLabel = "Wording";
      field.placeholder = "Leave blank for the usual wording";
      const old = field.value;
      row.dataset.editing = "";
      label.after(field);
      field.focus();
      field.select();
      let closed = false;
      const close = (save: boolean, refocus: boolean) => {
        if (closed) return;
        closed = true;
        field.remove();
        delete row.dataset.editing;
        if (refocus) reword.focus();
        if (save && field.value !== old && run.id === source.id) {
          // Someone else's edit while typing makes this a conflict to settle, not a lost change.
          change(source, withWording(before, key, field.value));
        }
      };
      field.onkeydown = (event) => {
        if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
        event.preventDefault();
        close(event.key === "Enter", true);
      };
      field.onblur = () => close(true, false);
    };
    row.append(label, reword);
    const show = (current: Rules) => {
      text.textContent = ruleText(current, key);
    };
    return { row, input, show };
  }
  let clauses: ReturnType<typeof ruleRow>[] = [];
  const reset = document.getElementById("reset-rules")!;
  // Saving a rule that's still being typed moves this button, which would lose the click.
  reset.onmousedown = (event) => event.preventDefault();
  reset.onclick = () => {
    if (document.activeElement instanceof HTMLTextAreaElement) document.activeElement.blur();
    change(run, structuredClone(classicRules));
    picker.focus({ preventScroll: true });
  };

  function showPackage(current: Rules) {
    const pack = packageFor(current);
    const checked = current.preset?.clauses ?? [];
    const changed =
      !!current.wording ||
      current.enabled.length !== pack.enabled.length ||
      current.enabled.some((key) => !pack.enabled.includes(key)) ||
      checked.length !== pack.defaults.length ||
      checked.some((i) => !pack.defaults.includes(i));
    modified.hidden = !changed;
    modified.text = pack.name + " (edited)";
    picker.value = changed ? "" : pack.name;
    preview.hidden = true;
    active.hidden = false;
    reset.hidden = pack === packages[0] && !changed && !current.notes;
    if (extras.dataset.name !== pack.name) {
      extras.dataset.name = pack.name;
      clauses = pack.clauses.map(({ index }) => {
        const clause = ruleRow(index);
        clause.input.value = String(index);
        clause.input.onchange = () => {
          const chosen = [...extras.querySelectorAll<HTMLInputElement>("input:checked")].map((e) => Number(e.value));
          change(run, { ...run.rules!, preset: { name: pack.name, clauses: chosen } });
        };
        return clause;
      });
      extras.replaceChildren(...clauses.map((c) => c.row));
    }
    for (const clause of clauses) clause.show(current);
    for (const input of extras.querySelectorAll("input"))
      input.checked = checked.includes(Number(input.value));
  }
  const options = (Object.keys(ruleLabels) as (keyof typeof ruleLabels)[]).map((key) => {
    const { row, input, show } = ruleRow(key);
    input.onchange = () => {
      const dupes = options.find((o) => o.key === "dupes")!.input.checked;
      // The Champs subclause only applies while the dupes clause is on.
      const enabled = options
        .filter((o) => o.input.checked && (o.key !== "dupeChamps" || dupes))
        .map((o) => o.key);
      change(run, { ...(run.rules ?? classicRules), enabled });
    };
    if (key === "dupeChamps") row.classList.add("subclause");
    rules.append(row);
    return { key, input, row, show };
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
    const editionChanged = switched || run.gameVersion !== next.gameVersion || run.game !== next.game;
    const updated = editionChanged || run.rulesVersion !== next.rulesVersion || run.strict !== next.strict;
    run = next;
    if (switched) activate(tabs[0]);
    document.getElementById("strict-option")!.hidden = !supportsStrict(run);
    strict.checked = !!run.strict;
    document.getElementById("strict-description")!.textContent =
      "Only show options available in " + (run.customGame?.name ?? games[run.game].name).replace(/!$/, "") + ".";
    showTrainer(next);
    showStats(next);
    const current = run.rules ?? classicRules;
    if (updated) showPackage(current);
    const schema = schemaFor(run);
    const expLabel = document.getElementById("exp-share-label")!;
    if (updated) expLabel.textContent = schema?.expShareLabel ?? "Exp. Share";
    for (const option of options) {
      option.show(current);
      option.row.hidden =
        !!schema?.hiddenRules.includes(option.key) ||
        (option.key === "dupeChamps" && !current.enabled.includes("dupes"));
      option.input.checked = current.enabled.includes(option.key);
    }
    if (updated) showRules(run);
    const { name, gen, region } = games[run.game];
    const hack = hackOf(run.game);
    const definition = run.customGame?.definition;
    summary.textContent = definition
      ? [name, "v" + definition.version, definition.mode, definition.region, genName(gen)].filter(Boolean).join(" · ")
      : run.customGame
      ? name + " · " + rosterName(run.customGame.gen) + " roster"
      : [region, genName(gen), hack && "v" + hack.version + " by " + hack.by].filter(Boolean).join(" · ");
    if (editionChanged) showHackSupport(run);
    const reference = document.getElementById("game-reference")!;
    const url = !run.customGame && hack?.reference;
    reference.hidden = !url;
    const link = reference.querySelector("a")!;
    link.hidden = !url;
    if (url) link.href = url;
    else link.removeAttribute("href");
    edit.textContent = definition ? "Game file…" : run.customGame ? "Edit custom game" : "+ Custom game";
  }
  return { show, roster: () => activate(tabs[0]) };
}
