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
const keyed = (colors: Record<string, string>) => new Map(Object.entries(colors).map(([type, color]) => [type.toLowerCase(), color]));
let palette = keyed(typeColors);
// The open run can add types or change their colors.
export function usePalette(colors: Record<string, string>) {
  palette = keyed(colors);
  for (const node of document.querySelectorAll<HTMLElement>("[data-tint]")) tint(node, node.dataset.tint);
}
export function tint(node: HTMLElement, type?: string) {
  node.style.setProperty("--type", palette.get((type ?? "").toLowerCase()) ?? "#888888");
  node.dataset.tint = type ?? "";
}
