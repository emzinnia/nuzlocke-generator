import { validPictures } from "./pictures.ts";

// Keep IDs, currencies and clocks as entered, including leading zeros and hours over 24.
export const trainerFields = {
  name: ["Trainer name", 64],
  id: ["Trainer ID", 32],
  title: ["Trainer title", 64],
  image: ["Trainer image", 2048],
  notes: ["Trainer notes", 2000],
  money: ["Money", 32],
  time: ["Play time", 32],
  totalTime: ["Total time", 32],
  expShareStatus: ["Exp. Share", 32],
  levelCap: ["Level cap", 3],
  // One "Label: value" on each line.
  stats: ["Your stats", 1000],
  // Encounter areas, one on each line.
  areas: ["Added areas", 2000],
  hiddenAreas: ["Hidden areas", 2000],
  // One on each line, as "[x] Name | icon".
  checkpoints: ["Checkpoints", 4000],
  // Images for checkpoints, one on each line as "name | data:image/…".
  pictures: ["Checkpoint images", 120000],
  // One on each line, as "Name #rrggbb".
  types: ["Custom types", 2000],
  // One on each line, as "Move | Type".
  moveTypes: ["Move types", 6000],
} as const;
export type TrainerKey = keyof typeof trainerFields;
export type Trainer = Partial<Record<TrainerKey, string>>;
export const multilineTrainer = (key: string) => ["notes", "stats", "areas", "hiddenAreas", "checkpoints", "pictures", "types", "moveTypes"].includes(key);
export function customStats(trainer?: Trainer) {
  return (trainer?.stats ?? "").split("\n").flatMap((line) => {
    const [, label, value] = line.match(/^\s*(.*?\S)\s*:\s*(.*\S)\s*$/) ?? [];
    return label ? [{ label, value }] : [];
  });
}
export const portraits = [
  "Brendan",
  "Dawn",
  "Ethan",
  "Leaf",
  "Lyra",
  "May",
  "Moon",
  "Nate",
  "Red",
  "Rosa",
];

export function validTrainerField(key: string, value: string) {
  if (typeof key !== "string" || !Object.hasOwn(trainerFields, key) || typeof value !== "string")
    return false;
  if (value.length > trainerFields[key as TrainerKey][1] || value !== value.trim()) return false;
  const line = multilineTrainer(key) ? value.replaceAll("\n", "") : value;
  if (/[\x00-\x1f\uD800-\uDFFF]/u.test(line)) return false;
  if (key === "pictures") return validPictures(value);
  if (key === "levelCap") return !value || (/^[1-9]\d*$/.test(value) && Number(value) <= 255);
  if (
    key !== "image" ||
    !value ||
    portraits.some((name) => name.toLowerCase() === value.toLowerCase())
  )
    return true;
  if (!/^https?:\/\//i.test(value) || /[\s"\\]/.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
}

export function validTrainer(data: Trainer) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const entries = Object.entries(data);
  return (
    entries.length > 0 && entries.every(([key, value]) => value && validTrainerField(key, value))
  );
}

// What stays with the player from one game to the next. IDs, money and progress don't.
export function trainerIdentity(trainer: Trainer = {}): Trainer | undefined {
  const kept = (["name", "title", "image", "types", "moveTypes"] as const).flatMap((key) =>
    trainer[key] ? [[key, trainer[key]]] : [],
  );
  return kept.length ? Object.fromEntries(kept) : undefined;
}
