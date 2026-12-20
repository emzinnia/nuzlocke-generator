import { spriteColors } from "./utils/color.ts";
import art from "virtual:roster-art";
import unknown from "./assets/icons/pokemon/unknown.png";
import egg from "./assets/icons/pokemon/egg.png";
import { chooseArt } from "./art-choice.ts";
import type { Details } from "./profile.ts";

export function artFor(species: string, details?: Details) {
  return chooseArt(art, egg, unknown, species, details);
}

export async function spritePalette(species: string, details?: Details) {
  const sprite = new Image();
  sprite.src = artFor(species, details).icon;
  await sprite.decode();
  const canvas = document.createElement("canvas");
  canvas.width = sprite.naturalWidth;
  canvas.height = sprite.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(sprite, 0, 0);
  return spriteColors(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}
