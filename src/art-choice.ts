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
  const variant = suffix ? base.forms?.[suffix] : undefined;
  // Sugimori art shows the usual colors, so a shiny keeps to its sprite.
  const shiny = details?.shiny;
  if (variant?.icon) {
    const icon = iconOnly((shiny && variant.shiny) || variant.icon);
    return variant.illustration && !shiny ? { ...icon, illustration: variant.illustration } : icon;
  }
  if (shiny && base.shiny) return iconOnly(base.shiny);
  // A form drawn but without its own box sprite keeps the base sprite.
  if (variant?.illustration) return { ...base, portrait: undefined, illustration: variant.illustration };
  if (base.female && details?.gender === "Female") return { ...base, illustration: base.female };
  return base;
}
