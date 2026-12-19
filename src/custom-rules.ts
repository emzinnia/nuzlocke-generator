import { classicRules, customRules, withCustomRules, validRules, type Rules } from "./rulesets.ts";
import type { Run } from "./run.ts";

export function ruleList(change: (source: Run, value: Rules) => void) {
  const rows = document.getElementById("custom-rules")!;
  const add = document.querySelector<HTMLTextAreaElement>("#new-rule")!;
  let run: Run;

  function editor(field: HTMLTextAreaElement, index?: number) {
    let source: Run;
    let initial: string;
    field.onfocus = () => {
      source = run;
      initial = field.value;
    };
    function commit() {
      if (source.id !== run.id || field.value === initial) return true;
      const before = source.rules ?? classicRules;
      const entries = customRules(before);
      const lines = field.value
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);
      const at = index ?? entries.length;
      entries.splice(
        at,
        index === undefined ? 0 : 1,
        ...lines.map((text, i) => ({
          text,
          checked: i === 0 ? (entries[at]?.checked ?? true) : true,
        })),
      );
      const value = withCustomRules(before, entries);
      if (!validRules(value)) {
        field.setCustomValidity("Use up to 2,000 characters across all custom rules.");
        field.reportValidity();
        return false;
      }
      field.value = initial = index === undefined ? "" : (lines[0] ?? "");
      change(source, value);
      source = run;
      return true;
    }
    field.onblur = () => {
      if (commit()) show(run);
    };
    field.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        field.setCustomValidity("");
        field.value = initial;
        field.blur();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (commit()) add.focus();
      }
    };
    field.oninput = (event) => {
      field.setCustomValidity("");
      if (!(event as InputEvent).isComposing && field.value.includes("\n") && commit()) add.focus();
    };
  }
  editor(add);

  function row(index: number) {
    const item = document.createElement("div");
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    const field = document.createElement("textarea");
    field.rows = 1;
    field.ariaLabel = "Edit rule " + (index + 1);
    editor(field, index);
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.dataset.tooltip = "Remove rule";
    function update(remove: boolean) {
      const current = run.rules!;
      const entries = customRules(current);
      if (remove) entries.splice(index, 1);
      else entries[index].checked = toggle.checked;
      change(run, withCustomRules(current, entries));
    }
    toggle.onchange = () => update(false);
    remove.onclick = () => update(true);
    item.append(toggle, field, remove);
    rows.append(item);
    return item;
  }
  function show(next: Run) {
    if (run?.id !== next.id) {
      add.value = "";
      add.setCustomValidity("");
      rows.replaceChildren();
    }
    run = next;
    const entries = customRules(run.rules ?? classicRules);
    while (rows.childElementCount > entries.length) rows.lastElementChild!.remove();
    entries.forEach(({ text, checked }, i) => {
      const item = rows.children[i] ?? row(i);
      const toggle = item.querySelector("input")!;
      toggle.ariaLabel = text;
      toggle.checked = checked;
      const field = item.querySelector("textarea")!;
      if (document.activeElement !== field && field.validity.valid) field.value = text;
      item.querySelector("button")!.ariaLabel = "Remove rule " + (i + 1);
    });
  }
  return show;
}
