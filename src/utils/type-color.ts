export const typeColors = {
  Dark: "#695649",
  Steel: "#637c91",
  Fairy: "#e874ae",
  Normal: "#878783",
  Fire: "#eb683a",
  Water: "#4284de",
  Electric: "#dfac16",
  Grass: "#45a45a",
  Ice: "#33a7b9",
  Fighting: "#c44c3e",
  Poison: "#aa5abc",
  Ground: "#bc803a",
  Flying: "#788cdb",
  Psychic: "#e4558b",
  Bug: "#8ca22c",
  Rock: "#a98e4a",
  Ghost: "#76589d",
  Dragon: "#6956d6",
  Shadow: "#523879",
  Stellar: "#379caa",
};
const palette = new Map(Object.entries(typeColors));
export function tint(node: HTMLElement, type?: string) {
  node.style.setProperty("--type", palette.get(type ?? "") ?? "#888888");
}
