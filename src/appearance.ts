import art from "virtual:roster-art";
import unknown from "./assets/icons/pokemon/unknown.png";

export function artFor(species: string): (typeof art)[string] {
  return Object.hasOwn(art, species) ? art[species] : { icon: unknown, width: 40, height: 30 };
}
