import { decorateFlag } from "../pokemon-flag.ts";
import { allFields, fieldGroups, fieldLabels, type CardField, type Theme } from "./theme.ts";

export function cardControls(
  root: HTMLElement,
  change: (fields: CardField[], title: boolean, clearLine?: boolean) => void,
) {
  const container = root.querySelector<HTMLElement>("#card-groups")!;
  const showAll = root.querySelector<HTMLButtonElement>("#all-fields")!;
  const clear = root.querySelector<HTMLButtonElement>("#clear-fields")!;
  const title = root.querySelector<HTMLInputElement>("[name=title]")!;
  const inputs = new Map<CardField, HTMLInputElement>();
  const syncGroups: (() => void)[] = [];
  function publish() {
    change(
      allFields.filter((key) => inputs.get(key)!.checked),
      title.checked,
    );
  }
  for (const [name, group] of Object.entries(fieldGroups)) {
    const row = document.createElement("div");
    row.className = "card-group";
    const toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.ariaLabel = "All " + name + " fields";
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = name;
    const count = document.createElement("span");
    button.append(count);
    const list = document.createElement("div");
    list.id = "card-group-" + name;
    list.role = "group";
    list.ariaLabel = name + " fields";
    list.hidden = true;
    button.setAttribute("aria-controls", list.id);
    button.ariaExpanded = "false";
    button.onclick = () => {
      list.hidden = !list.hidden;
      button.ariaExpanded = String(!list.hidden);
    };
    for (const key of group) {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = key;
      box.onchange = publish;
      label.append(box, fieldLabels[key]);
      decorateFlag(label,key);
      list.append(label);
      inputs.set(key, box);
    }
    toggle.onchange = () => {
      for (const key of group) inputs.get(key)!.checked = toggle.checked;
      publish();
    };
    syncGroups.push(() => {
      const n = group.filter((key) => inputs.get(key)!.checked).length;
      count.textContent = n + " / " + group.length;
      toggle.indeterminate = n > 0 && n < group.length;
      toggle.checked = n === group.length;
    });
    row.append(toggle, button, list);
    container.append(row);
  }
  showAll.onclick = () => change([...allFields], true);
  clear.onclick = () => change([], false, true);
  const note = root.querySelector<HTMLElement>("#personal-fields")!;
  return (theme: Theme) => {
    for (const [key, box] of inputs) box.checked = theme.fields.includes(key);
    for (const sync of syncGroups) sync();
    showAll.disabled = allFields.every((key) => theme.fields.includes(key)) && theme.title;
    clear.disabled = !theme.fields.length && !theme.title && !theme.detail;
    note.hidden =
      !theme.fields.some((f) => f === "notes" || f === "extra") &&
      !/\{(notes|extra|trainerNotes)\}/.test(theme.detail);
  };
}
