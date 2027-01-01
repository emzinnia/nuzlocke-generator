import { isChamps, isDead } from "./box.ts";
import { gymTeamNote } from "./game-save.ts";
import { isHiddenStat, showHiddenStats } from "./hidden-stats.ts";
import { labels, type DetailKey } from "./profile.ts";
import type { Run } from "./run.ts";
import { element, previewIcon, type PreviewMember } from "./save-preview.ts";
import type { SaveUpdate } from "./save-update.ts";
import { trainerFields } from "./trainer.ts";

export function boxContents(name: string, members: PreviewMember[]) {
  const details = element("details", "save-box");
  const summary = element("summary", "save-box-heading");
  const count = element("span", "save-box-count", String(members.length));
  const strip = element("span", "save-box-strip");
  strip.ariaHidden = "true";
  for (const member of members.slice(0, 6)) strip.append(previewIcon(member));
  if (members.length > 6) strip.append(element("span", "save-more", "+" + (members.length - 6)));
  summary.ariaLabel = name + ", " + members.length + " Pokémon";
  summary.append(element("strong", "save-box-name", name), count, strip);
  details.append(summary);
  // Large saves can have hundreds of boxed Pokémon. Only build a list on first expansion.
  function fill() {
    const list = element("ul", "save-contents");
    for (const member of members) {
      const { name, species, level } = member;
      const item = element("li", "save-occupant");
      const info = element("span", "save-identity");
      info.append(element("strong", "save-nickname", name), element("small", "save-species", (name === species ? "" : species + " · ") + "Lv. " + level));
      item.append(previewIcon(member, false), info);
      list.append(item);
    }
    details.append(list);
  }
  details.ontoggle = () => {
    if (!details.open) return;
    if (details.childElementCount === 1) fill();
    // The last box often opens below the scrollable list's bottom edge.
    details.scrollIntoView({ block: "nearest" });
  };
  return details;
}

type Changed = SaveUpdate["changed"][number];
function moveSummary({ learned, forgotten }: NonNullable<Changed["moves"]>) {
  const line = element("span", "save-moves");
  if (learned.length === 1 && forgotten.length === 1) {
    line.append(element("span", "save-forgot", forgotten[0]), " → ", element("span", "save-learned", learned[0]));
  } else {
    line.classList.add("several");
    if (learned.length) line.append(element("span", "save-learned", "Learned " + learned.join(", ")));
    if (forgotten.length) line.append(element("span", "save-forgot", "Forgot " + forgotten.join(", ")));
  }
  return line;
}

export function changePreview(run: Run, { changed, missing, parts, excluded }: SaveUpdate, showStats = showHiddenStats()) {
  const rows: HTMLLIElement[] = [];
  const win = parts?.teams?.[0]?.win;
  const victory = parts?.entries?.find((e) => e.team) ?? (win && run.journal?.find((e) => e.id === win));
  if (victory) rows.push(element("li", "save-note", gymTeamNote(victory.step)));
  const boxes = [...run.boxes, ...(parts?.boxes ?? [])];
  const members = new Map(run.members.map((m) => [m.id, m]));
  const edits = new Map(parts?.members?.map(({ id, values }) => [id, values]));
  const destination = (slot: number | string) => {
    const box = typeof slot === "string" && boxes.find((b) => b.id === slot);
    const tag = element("span", "save-place", box ? box.name : "Party");
    if (box && isDead(box)) tag.dataset.place = "Dead";
    if (box && isChamps(box)) tag.dataset.place = "Champs";
    return tag;
  };
  // Keep the other changes in reach even if an entire PC is new to this run.
  function group<T>(items: T[], more: string, render: (item: T) => HTMLLIElement) {
    const first = items.length > 12 ? 6 : items.length;
    rows.push(...items.slice(0, first).map(render));
    if (first === items.length) return;
    const rest = element("li", "save-note");
    const details = element("details", "save-extra");
    details.append(element("summary", "", (items.length - first) + " more " + more));
    details.ontoggle = () => {
      if (!details.open || details.childElementCount > 1) return;
      const list = element("ul", "");
      list.append(...items.slice(first).map(render));
      details.append(list);
    };
    rest.append(details);
    rows.push(rest);
  }
  group(excluded ?? [], "Pokémon with details excluded by Strict mode", ({ name, fields }) => {
    const row = element("li", "save-note save-excluded");
    row.append(element("strong", "", name + " · Strict mode left out"));
    for (const [key, value] of Object.entries(fields))
      row.append(element("div", "", labels[key as DetailKey] + " · " + (!showStats && isHiddenStat(key) ? "Hidden" : value)));
    return row;
  });
  group(parts?.added ?? [], "new Pokémon", (member) => {
    const row = element("li", "save-change save-new");
    const info = element("div", "save-difference");
    info.append(element("span", "save-added", "New"), element("strong", "save-who", member.name), " · Lv. " + member.level);
    row.append(previewIcon(member), info, destination(member.slot || member.box || "0"));
    return row;
  });

  const minor = changed.filter((c) => c.changes[0] === "details").map((c) => c.name);
  group(changed.filter((c) => c.changes[0] !== "details"), "changes", ({ id, name, moves }) => {
    const old = members.get(id)!;
    const values = edits.get(id)!;
    const row = element("li", "save-change");
    const info = element("div", "save-difference");
    info.append(element("strong", "save-who", name));
    if (old.details?.egg && values.egg === "") info.append(" hatched");
    if (values.species) info.append((name === old.species ? "" : " · " + old.species) + " → " + values.species);
    if (values.level) info.append(` · Lv. ${old.level} → ${values.level}`);
    if (old.slot && typeof values.slot === "number" && values.slot && values.slot !== old.slot)
      info.append(` · Party slot ${old.slot} → ${values.slot}`);
    if ("item" in values) info.append(" · " + (values.item ? "holds " + values.item : "holds nothing"));
    if (moves && (moves.learned.length || moves.forgotten.length)) info.append(moveSummary(moves));
    row.append(previewIcon({ ...old, ...values, details: { ...old.details, ...values } }), info);
    if (typeof values.slot === "string" || (values.slot && !old.slot)) row.append(destination(values.slot));
    return row;
  });
  function names(label: string, list: string[]) {
    if (!list.length) return;
    const row = element("li", "save-note");
    const details = element("details", "save-extra");
    details.append(element("summary", "", label + " · " + list.length), list.join(", "));
    row.append(details);
    rows.push(row);
  }
  names("Smaller details", minor);
  names("Kept in this run but missing or left out", missing);
  if (parts?.entries?.length) {
    const n = parts.entries.length;
    rows.push(element("li", "save-note", n + (n === 1 ? " new timeline entry" : " new timeline entries")));
  }
  for (const { key, value } of parts?.trainer ?? []) {
    const from = run.trainer?.[key];
    const note = element("li", "save-note", trainerFields[key][0]);
    if (key === "money" || key === "time") note.append(" · ", from ? from + " → " : "", value);
    rows.push(note);
  }
  if (!parts) rows.push(element("li", "save-note", excluded ? "No other changes to apply." : "This run already matches the save."));
  return rows;
}
