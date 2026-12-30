import { artFor } from "../appearance.ts";
import { awardArt, defaultIcon } from "../checkpoints.ts";
import { games, type Game } from "../games.ts";
import { splitForm } from "../journey.ts";
import { pictureFor } from "../pictures.ts";
import type { Trainer } from "../trainer.ts";
import type { Details } from "../profile.ts";

const awards = import.meta.glob<string>(
  ["../img/checkpoints/*-badge.png", "../img/checkpoints/*-z.png", "../img/checkpoints/*-ribbon.png", "../img/checkpoints/paldea/*.png"],
  { eager: true, import: "default" },
);
export const awardIcon = (game: Game, badge: string) => awards[`../img/checkpoints/${awardArt(game, badge)}.png`] ?? checkpointIcon();
const names = new Map(Object.entries(awards).map(([path, url]) => [path.slice("../img/checkpoints/".length, -".png".length), url]));
export const iconNames = [...names.keys()];
export const checkpointIcon = (name = defaultIcon, trainer?: Trainer) =>
  pictureFor(name, trainer) ?? names.get(name) ?? names.get(defaultIcon)!;
export function spriteSource(name: string, details?: Details) {
  const { species, form } = splitForm(name);
  return artFor(species, form ? { form, ...details } : details).icon;
}
export function sprite(name: string, details?: Details) {
  const image = new Image();
  image.src = spriteSource(name, details);
  image.alt = "";
  return image;
}
export function text(tag: string, value: string) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}
export function encounterName(name: string, request?: string) {
  const label = text("span", name);
  if (request) {
    const hint = text("span", request);
    hint.className = "trade-request";
    label.append(hint);
  }
  return label;
}

const portraits = import.meta.glob<string>("./trainers/*.png", { eager: true, import: "default" });
const earlyRival = new Set(["Rival · Lab", "Rival · Route 22", "Rival · Cerulean"]);

// Portraits come from Red, so only games with the same trainers show them.
export function redTrainerArt(game: Game, step: string) {
  if (games[game].gen !== 1 || game === "yellow") return;
  const [name] = step.split(" · ");
  let key = name.toLowerCase().replaceAll(" ", "");
  if (name === "Rival") key = earlyRival.has(step) ? "rival1" : "rival2";
  if (name === "Champion") key = "rival3";
  return portraits[`./trainers/${key}.png`];
}
