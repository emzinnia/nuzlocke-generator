import { artFor } from "../appearance.ts";
import { games, type Game } from "../games.ts";
import { splitForm } from "../journey.ts";
import type { Details } from "../profile.ts";

const awards = import.meta.glob<string>(
  ["../img/checkpoints/*-badge.png", "../img/checkpoints/*-z.png", "../img/checkpoints/paldea/*.png"],
  { eager: true, import: "default" },
);
export function awardIcon(game: Game, badge: string) {
  let name = badge.toLowerCase().replace(" ", "-");
  // The archive's file names differ here.
  if (name === "fightinium-z") name = "fightium-z";
  const { region } = games[game];
  if (region === "Galar" && name === "fairy") name = "galar-fairy";
  if (region === "Paldea") name = "paldea/" + name;
  return awards[`../img/checkpoints/${name}${badge.endsWith(" Z") ? "" : "-badge"}.png`];
}
export function sprite(name: string, details?: Details) {
  const { species, form } = splitForm(name);
  const image = new Image();
  image.src = artFor(species, form ? { form, ...details } : details).icon;
  image.alt = "";
  return image;
}
export function text(tag: string, value: string) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}
