export const wallpapers = {
  "grass-meadow": "Grass Meadow",
  "route-1": "Route 1",
  stars: "Stars",
  sky: "Sky",
  bubbles: "Bubbles",
  beach: "Beach",
  seafloor: "Seafloor",
  croagunk: "Croagunk",
  simple: "Simple",
  snow: "Snow",
};
export const styles = ["Team", "Boxed", "Dead", "Champs"] as const;
export type BoxStyle = { background: string; inheritFrom: (typeof styles)[number] };
export type Box = { id: string; name: string; style?: BoxStyle };

export function validStyle(value: BoxStyle) {
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).length !== 2 ||
    !styles.includes(value.inheritFrom)
  )
    return false;
  const key = value.background;
  if (typeof key !== "string" || key.length > 2048 || /[\x00-\x20"\\\uD800-\uDFFF]/u.test(key))
    return false;
  if (Object.hasOwn(wallpapers, key)) return true;
  if (!/^https?:\/\//i.test(key) || !URL.canParse(key)) return false;
  const url = new URL(key);
  return !url.username && !url.password;
}
export function isDead(box: Box) {
  return box.name.toLowerCase() === "dead" || box.style?.inheritFrom === "Dead";
}
// Pokémon that beat an earlier game, as in a Generationlocke.
export function isChamps(box: Box) {
  return ["champs", "champions"].includes(box.name.toLowerCase()) || box.style?.inheritFrom === "Champs";
}
export function boxDescription(box: Pick<Box, "name" | "style">) {
  return box.name + (box.style ? " · " + box.style.inheritFrom + " · " + box.style.background : "");
}
