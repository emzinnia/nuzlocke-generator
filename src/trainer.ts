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
} as const;
export type TrainerKey = keyof typeof trainerFields;
export type Trainer = Partial<Record<TrainerKey, string>>;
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
  const line = key === "notes" ? value.replaceAll("\n", "") : value;
  if (/[\x00-\x1f\uD800-\uDFFF]/u.test(line)) return false;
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
