import { moveInfo, type Combatant } from "../red/battle.ts";
import { bag } from "./effects.ts";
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
