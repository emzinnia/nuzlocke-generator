// Search keys are for matching only. Save IDs and display names stay intact.
export function searchKey(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replaceAll("♀", "f")
    .replaceAll("♂", "m")
    .replace(/[^a-z0-9]/g, "")
    .replace(/^pokemon/, "");
}

export const partySize = 6;
export const maxPartySize = 30;
export function isPartySize(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxPartySize;
}
export function partyLimit(run: { partySize?: number }) {
  return run.partySize ?? partySize;
}
export const maxRoster = 8192;

// Shortens text without leaving half an emoji at the end, which no file can hold.
export function cut(text: string, max: number) {
  return text.length > max ? text.slice(0, max).replace(/[\uD800-\uDBFF]$/, "").trim() : text;
}

// Older titles could already hold half an emoji. Files show a stand-in for it.
export const wellFormed = (text: string) => text.replace(/\p{Surrogate}/gu, "\uFFFD");

export const maxLevel = 255;
export const maxName = 32;
export function validName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !!value &&
    value === value.trim() &&
    value.length <= maxName &&
    !/[\x00-\x1f\uD800-\uDFFF]/u.test(value)
  );
}
export function isLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxLevel;
}

// Slot 0 is the box and can hold more than one Pokémon.
export function isSlot(value: unknown, limit = partySize): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= limit;
}

export function partyMembers<T extends { slot: number }>(members: readonly T[]) {
  return members.filter((m) => m.slot > 0).sort((a, b) => a.slot - b.slot);
}

export function slotTaken(
  members: readonly { id: string; slot: number }[],
  slot: number,
  exceptId?: string,
) {
  return slot !== 0 && members.some((m) => m.slot === slot && m.id !== exceptId);
}

// Preserve roster order within each box. Old saves implicitly use the first box.
export function boxedMembers<T extends { slot: number; box?: string }>(members: readonly T[]) {
  const boxes = new Map<string, T[]>();
  for (const member of members) {
    if (member.slot) continue;
    const id = member.box ?? "0";
    const group = boxes.get(id);
    if (group) group.push(member);
    else boxes.set(id, [member]);
  }
  return boxes;
}

export function openPartySlot(members: readonly { slot: number }[], limit = partySize) {
  // One bit per place. Even a full 30-member party fits in a 32-bit mask.
  let taken = 0;
  for (const { slot } of members) {
    if (!slot || !isSlot(slot, limit)) continue;
    taken |= 1 << (slot - 1);
    if (taken === (1 << limit) - 1) return 0;
  }
  for (let i = 1; i <= limit; i++) if (!(taken & (1 << (i - 1)))) return i;
  return 0;
}

export function memberLabel(member: { name: string; species: string; level: number }) {
  const { name, species, level } = member;
  const label = name && name !== species ? name + " (" + species + ")" : species;
  return label + " · Lv. " + level;
}
