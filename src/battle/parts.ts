import { tint } from "../utils/type-color.ts";
import { artFor } from "../appearance.ts";
import type { Combatant, hitRange } from "../red/battle.ts";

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
