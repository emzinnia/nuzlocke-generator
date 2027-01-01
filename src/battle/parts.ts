import { tint } from "../utils/type-color.ts";
import { artFor } from "../appearance.ts";
import { moveHits, type Combatant, type hitRange } from "../red/battle.ts";
import { canRollHits, validHits } from "./generations.ts";

// Small pieces shared by the views in battle analysis.
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, label = "", className = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = label;
  return node;
}
// "Gardevoir-Mega" reads as "Mega Gardevoir".
export const formeName = (m: Combatant) =>
  m.forme ? m.forme.replace(/^(.+)-(Mega|Primal|Ultra)(?:-([XY]))?$/, (_, name, kind, end) => [kind, name, end].filter(Boolean).join(" ")) : m.species;
export const called = (m: Combatant) => m.name || formeName(m);
export const title = (m: Combatant) =>
  [m.name !== m.species ? m.name : null, formeName(m), "Lv. " + m.level].filter(Boolean).join(" · ");
export const factorText = (n?: number) => (n === undefined ? "—" : n + "×");
export const hitText = (n: number) => (n === 1 ? "1 hit" : n + " hits");

// Keep the same control while editing a matchup. A turn can inherit that
// matchup's count or choose a different one just for that use.
export function hitPicker(
  mon: Combatant,
  name: string | undefined,
  label: string,
  pick: (hits?: number) => void,
  { turn, control, roll }: { turn?: { hits?: number | "roll" }; control?: HTMLSelectElement; roll?: () => void } = {},
) {
  const hits = name && moveHits(mon, name);
  if (!hits || hits.min === hits.max) return;
  const select = control ?? el("select", "", "hit-count");
  const { min, max, usual, count } = hits;
  const base = turn ? count : usual;
  const vary = canRollHits(hits) && roll;
  select.ariaLabel = label;
  if (select.options[0]?.value !== String(min) || select.options.length !== max - min + 1 + (vary ? 1 : 0)) {
    select.replaceChildren(...Array.from({ length: max - min + 1 }, (_, i) => new Option(hitText(min + i), String(min + i))));
    if (vary) select.add(new Option(`Roll ${min}–${max}`, "roll"));
  }
  select.classList.toggle("can-roll", !!vary);
  select.value = vary && turn?.hits === "roll" ? "roll" : String(validHits(turn?.hits, hits) ? turn.hits : count);
  select.dataset.changed = String(Number(select.value) !== base);
  select.onchange = () => vary && select.value === "roll" ? vary() : pick(Number(select.value) === base ? undefined : Number(select.value));
  return select;
}

export function tag(type: string) {
  const node = el("span", type, "type-tag");
  tint(node, type);
  return node;
}
export function icon(mon: Combatant) {
  const image = new Image();
  image.alt = "";
  image.className = "sprite";
  image.src = artFor(mon.species, mon.details).icon;
  return image;
}
export type Hit = ReturnType<typeof hitRange>;
export function range(hit?: Pick<NonNullable<Hit>, "hp" | "min" | "max">) {
  if (!hit) return "—";
  const low = Math.floor((hit.min * 1000) / hit.hp) / 10,
    high = Math.floor((hit.max * 1000) / hit.hp) / 10;
  return (low === high ? String(low) : low + "–" + high) + "%";
}
