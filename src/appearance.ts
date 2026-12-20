import art from "virtual:roster-art";
import unknown from "./assets/icons/pokemon/unknown.png";
import egg from "./assets/icons/pokemon/egg.png";
import { chooseArt } from "./art-choice.ts";
import type { Details } from "./profile.ts";

export function artFor(species: string, details?: Details) {
  return chooseArt(art, egg, unknown, species, details);
}
