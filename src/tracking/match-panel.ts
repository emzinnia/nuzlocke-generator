import { isDead } from "../box.ts";
import { deathFor, locationOf, type Member, type Run } from "../run.ts";
import { element, previewIcon } from "../save-preview.ts";
import { memberLabel, searchKey } from "../utils/pokemon.ts";
import type { Choices } from "./matches.ts";
import type { Preview } from "./review.ts";

export function matchPanel(run: Run, preview: Preview, apply: HTMLButtonElement, submit: (picks: Choices) => Promise<unknown>) {
  const details = element("details", "tracking-battle tracking-matches");
  const rows = preview.identities.slice().sort((a, b) =>
    Number(b.check) - Number(a.check) || Number(!!b.reason) - Number(!!a.reason) ||
    Number(!!b.slot) - Number(!!a.slot) || a.row - b.row);
  const selections = new Map<number, string>();
  for (const r of rows) if (r.choice) selections.set(r.row, r.choice);
  const members = new Map(run.members.map((m) => [m.id, m]));
  const boxes = new Map(run.boxes.map((b) => [b.id, b]));
  const label = (m: Member) => {
    const box = boxes.get(locationOf(m));
    const where = deathFor(run, m.id) || (box && isDead(box)) ? "Dead" :
      m.slot ? "Party " + m.slot : box?.name || "Boxed";
    return [memberLabel(m), where, m.details?.met].filter(Boolean).join(" · ");
  };
  const check = rows.filter((r) => r.check).length;
  const summary = element("summary", "", "Match Pokémon" + (check ? " · " + check + " to check" :
    selections.size ? " · " + selections.size + " selected" : ""));
  const help = element("p", "", "Choose which record each Pokémon belongs to, or keep it separate. Reviewing new matches resets the loss and battle fields below.");
  const find = element("input", "");
  find.type = "search";
  find.ariaLabel = find.placeholder = "Find a Pokémon or location";
  find.hidden = rows.length <= 8;
  const list = element("div", "tracking-pairs");
  const more = element("button", "", "Show more");
  const reset = element("button", "", "Reset to automatic");
  const update = element("button", "primary", "Review matches");
  const error = element("p", "tracking-match-error");
  error.role = "alert";
  const buttons = element("div", "tracking-match-actions");
  buttons.append(reset, update);
  details.append(summary, help, find, list, more, error, buttons);
  let limit = 8, rendered = false;
  function dirty() {
    error.textContent = "";
    const changed = rows.some((r) => r.choice !== selections.get(r.row));
    update.disabled = !changed;
    reset.disabled = !selections.size;
    apply.disabled = changed;
    if (changed) summary.textContent = "Review changed matches before applying";
    else summary.textContent = check ? "Match Pokémon · " + check + " to check" :
      selections.size ? "Match Pokémon · " + selections.size + " selected" : "Match Pokémon";
  }
  function render() {
    rendered = true;
    let count = 0;
    const query = searchKey(find.value);
    list.replaceChildren();
    for (const r of rows) {
      const member = r.member && members.get(r.member);
      const location = r.slot ? "Party " + r.slot : r.box ? "PC Box " + r.box : "Boxed";
      const saved = [r.name, r.species, r.area, location, member && member.name].filter(Boolean);
      if (query && !searchKey(saved.join(" ")).includes(query)) continue;
      if (++count > limit) continue;
      const item = element("label", "tracking-pair");
      const info = element("span", "");
      const title = { name: r.name || r.species, species: r.species, level: r.level };
      info.append(element("b", "", memberLabel(title)),
        element("small", "", [location, r.area, r.reason].filter(Boolean).join(" · ")));
      if (r.check) item.classList.add("check");
      const select = element("select", "");
      select.ariaLabel = "Match " + title.name + " · " + location + " · row " + r.row;
      select.add(new Option(r.choice ? "Automatic · Recheck" : "Automatic · " + (member ? label(member) : "New Pokémon"), ""));
      select.add(new Option("Keep as a new Pokémon", "new"));
      const ids = Object.hasOwn(preview.matchOptions, r.species) ? preview.matchOptions[r.species] : [];
      for (const id of ids) {
        const old = members.get(id);
        if (old) select.add(new Option(label(old), id));
      }
      select.value = selections.get(r.row) ?? "";
      select.onchange = () => {
        if (select.value) selections.set(r.row, select.value);
        else selections.delete(r.row);
        dirty();
      };
      item.append(previewIcon(title, false), info, select);
      list.append(item);
    }
    more.hidden = count <= limit;
    if (!count) list.append(element("p", "", "No matching Pokémon."));
    dirty();
  }
  more.onclick = () => { limit += 8; render(); };
  find.oninput = () => { limit = 8; render(); };
  reset.onclick = () => { selections.clear(); render(); };
  update.onclick = async () => {
    update.disabled = true;
    try { await submit(Object.fromEntries(selections)); }
    catch (e) {
      error.textContent = (e as Error).message;
      update.disabled = false;
    }
  };
  details.ontoggle = () => { if (details.open && !rendered) render(); };
  details.open = !!check;
  return details;
}
