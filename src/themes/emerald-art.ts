import pack from "../assets/emerald-art.json" with { type: "json" };
import forms from "../../data/core/forms.json" with { type: "json" };
import { dexIndex } from "../dex.ts";
import type { Member } from "../run.ts";
import { searchKey } from "../utils/pokemon.ts";

type Pokemon = Pick<Member, "species" | "details">;
const images: Record<string, string> = pack;
const suffixes = new Map(Object.entries(forms).map(([name, value]) => [name.toLowerCase(), value.iconSuffix]));
function png(key: string) {
  if (Object.hasOwn(images, key)) return "data:image/png;base64," + images[key];
}

// A nickname or a custom game's local dex number must never select a different sprite.
function picture({ species, details }: Pokemon) {
  if (details?.egg) return "egg";
  const number = dexIndex(details?.sprite || "") ?? dexIndex(species);
  if (!number || number > 386) return;
  const form = details?.form?.trim().toLowerCase();
  const suffix = form ? suffixes.get(form) ?? "-" + form : "";
  return number + (number === 201 && !suffix ? "-a" : suffix);
}

export function battleSprite(mon: Pokemon) {
  const key = picture(mon);
  if (key) return png((key !== "egg" && mon.details?.shiny ? "shiny/" : "normal/") + key);
}

// In Emerald the PC uses a single icon for both palettes and all Castform weather forms.
export function boxSprite(mon: Pokemon) {
  const key = picture(mon);
  if (key) return png("icon/" + (/^351-(sunny|rainy|snowy)$/.test(key) ? "351" : key));
}

export function cardArt(mon: Pokemon, types: string) {
  const sprite = battleSprite(mon);
  let css = sprite ? `;--emerald-sprite:url(${sprite})` : "";
  const labels = types.split(" / ").map(type => png("type/" + type.toLowerCase()));
  // Keep the whole text label if either type is from another game.
  if (labels.every(Boolean))
    labels.forEach((src, i) => { css += `;--emerald-type-${i + 1}:url(${src})`; });
  return css;
}

export const badge = (name: string) => png("badge/" + name);
export const item = (name: string) => png("item/" + searchKey(name));
export const trainer = (name: string) => png("trainer/" + searchKey(name.split(" · ")[0]));
