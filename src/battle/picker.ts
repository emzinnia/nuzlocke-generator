import { moveInfo, type Combatant } from "../red/battle.ts";
import { bag } from "./effects.ts";
import { compatible, exclusive, isRoll, results, type Result } from "./results.ts";
import { called, el, formeName, icon, tag } from "./parts.ts";

type Entry = [value: string, text: string] | HTMLOptionElement;
type Group = [label: string, options: Entry[], disabled?: boolean];

// Keep a native select for keyboard navigation, type-ahead and touch pickers.
export function picker(label: string, control: string, groups: Group[], value: string, pick: (value: string) => void) {
  const select = el("select");
  select.ariaLabel = label;
  select.dataset.control = control;
  if (groups.some(([, entries]) => entries.some((entry) => !Array.isArray(entry)))) {
    select.className = "plan-picker";
    const button = el("button");
    button.type = "button";
    button.append(document.createElement("selectedcontent"));
    select.append(button);
  }
  for (const [name, options, disabled] of groups) {
    if (!options.length) continue;
    const items = options.map((entry) => {
      if (!Array.isArray(entry)) return entry;
      const [value, text] = entry;
      return new Option(text, value);
    });
    if (!name) select.append(...items);
    else {
      const group = el("optgroup");
      group.label = name;
      group.disabled = !!disabled;
      group.append(el("legend", name), ...items);
      select.append(group);
    }
  }
  select.value = value;
  select.onchange = () => pick(select.value);
  return select;
}

// Use the regular picker for the first choice, then offer only compatible additions.
// Keep the roll editable, even if the player picked a critical hit first.
export function resultPicker(
  turn: number, who: string, control: (part: string) => string,
  fallback: string, options: [Result, string][], chosen: Result[],
  pick: (result?: Result | Result[]) => void,
) {
  const row = el("div", "", "plan-result");
  const [first, ...rest] = results.filter((r) => chosen.includes(r));
  const clear = rest.length ? (isRoll(first) ? "Remove roll" : "Remove critical hit") : fallback;
  const replacements = options.filter(([r]) => exclusive(r) || compatible([r, ...rest]));
  const primary = picker(`Turn ${turn}: how ${who}’s move goes`, control("result"), [["", [["", clear], ...replacements]]], first ?? "", (v) => {
    if (!v) return change(rest);
    const next = v as Result;
    change(exclusive(next) ? [next] : [next, ...rest]);
  });
  row.append(primary);

  function change(next: Result[]) {
    // The plus or remove control may disappear on redraw.
    primary.focus({ preventScroll: true });
    const ordered = results.filter((r) => next.includes(r));
    pick(ordered.length > 1 ? ordered : ordered[0]);
  }
  const more = chosen.length ? options.filter(([r]) => compatible([...chosen, r])) : [];
  if (more.length) {
    const add = picker(`Turn ${turn}: add an outcome for ${who}`, control("add-result"), [["", [["", "+"], ...more]]], "", (v) => {
      if (v) change([...chosen, v as Result]);
    });
    add.className = "plan-add-result";
    add.dataset.tooltip = "Add another outcome";
    add.options[0].hidden = true;
    row.append(add);
  }
  if (!rest.length) return [row];
  const extras = el("div", "", "plan-extras");
  for (const r of rest) {
    const label = options.find(([key]) => key === r)![1];
    const remove = el("button", label + " ×");
    remove.type = "button";
    remove.ariaLabel = `Turn ${turn}: remove ${label} from ${who}’s move`;
    remove.dataset.control = control("remove-" + r);
    remove.onclick = () => change(chosen.filter((v) => v !== r));
    extras.append(remove);
  }
  return [row, extras];
}

// The platform sheet reads the full text. The desktop picker aligns details
// separately and keeps the selected action short when the picker closes.
function entry(value: string, name: string, detail: string) {
  const option = new Option("", value);
  option.append(el("span", name));
  if (detail) {
    const note = el("small", detail);
    note.prepend(el("span", " · ", "separator"));
    option.append(note);
  }
  return option;
}

export function memberOption(key: string, member: Combatant, switching = false) {
  const label = called(member);
  const species = formeName(member);
  const detail = (label === species ? "" : species + " · ") + "Lv. " + member.level;
  const option = entry(switching ? "s:" + key : key, label, detail);
  option.prepend(icon(member));
  return option;
}

export function moveOption(name: string, damage: string, rules: Combatant["rules"]) {
  const option = entry("m:" + name, name, damage);
  const info = moveInfo(name, rules);
  if (info) {
    const type = tag(info.type);
    type.prepend(el("span", " · ", "separator"));
    option.firstElementChild!.after(type);
  }
  return option;
}

export function itemOptions(gen: number) {
  return Object.entries(bag(gen)).map(([name, { heals, cures, raises, gives }]) => {
    const detail = [
      heals && (heals === Infinity ? "Full HP" : "+" + heals + " HP"),
      cures && "Cures status",
      raises && "Raises " + (gen === 1 && raises === "SpA" ? "Spc" : raises),
      gives === "mist" && "Prevents stat drops",
      gives === "FOCUS_ENERGY" && "More critical hits",
      gives === "X_ACCURACY" && "Can’t miss",
    ].filter(Boolean).join(" · ");
    return entry("i:" + name, name, detail);
  });
}
