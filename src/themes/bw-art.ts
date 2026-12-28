import pack from "../assets/bw-art.json" with { type: "json" };
import forms from "../../data/core/forms.json" with { type: "json" };
import { dexNumber } from "../dex.ts";
import type { Member } from "../run.ts";

const images: Record<string, string> = pack;
const suffixes = new Map(Object.entries(forms).map(([name, form]) => [name.toLowerCase(), form.iconSuffix]));
function png(key: string) {
  return Object.hasOwn(images, key) ? "data:image/png;base64," + images[key] : undefined;
}

// Resolve against the species rather than editable names, slots or saved dex numbers.
export function battleSprite({ species, details: d }: Pick<Member, "species" | "details">) {
  if (d?.egg) return;
  const number = Number((dexNumber(d?.sprite || "") || dexNumber(species)).slice(1));
  if (!number || number > 649) return;
  const variant = d?.shiny ? "shiny/" : "";
  const form = d?.form?.trim().toLowerCase();
  let suffix = form ? suffixes.get(form) ?? "-" + form.replaceAll(" ", "-") : "";
  if (number === 421 && suffix === "-sunny") suffix = "-sunshine";
  const key = number + suffix;
  // A later regional form must keep its existing icon, not a different Pokémon's art.
  const female = d?.gender === "Female" ? png(variant + "female/" + key) : undefined;
  return female ?? png(variant + key);
}

export function typeIcons(types: string) {
  if (!types) return [];
  const badges = types.split(" / ").map((type) => png("type/" + type.toLowerCase()));
  // Preserve the entire text label if either type is a custom or later type.
  return badges.every((badge): badge is string => !!badge) ? badges : [];
}
