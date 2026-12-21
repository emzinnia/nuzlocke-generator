import type roster from "virtual:roster-art";
import forms from "../data/core/forms.json" with { type: "json" };
import type { Details } from "./profile.ts";

const iconOnly = (icon: string) => ({ icon, width: 40, height: 30 });
const suffixes = new Map(
  Object.entries(forms).map(([name, form]) => [name.toLowerCase(), form.iconSuffix]),
);
export function chooseArt(
  art: typeof roster,
  egg: string,
  unknown: string,
  species: string,
  details?: Details,
): (typeof art)[string] {
  if (details?.egg) return iconOnly(egg);
  const key = details?.sprite && Object.hasOwn(art, details.sprite) ? details.sprite : species;
  if (!Object.hasOwn(art, key)) return iconOnly(unknown);
  const base = art[key];
  const suffix = details?.form && suffixes.get(details.form.toLowerCase());
  const variant = suffix && base.forms?.[suffix];
  if (variant) return iconOnly((details?.shiny && variant.shiny) || variant.icon);
  return details?.shiny && base.shiny ? iconOnly(base.shiny) : base;
}
