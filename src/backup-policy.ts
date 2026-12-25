// Which restore points to keep. Pure, so it can be tested without a browser.
export type Kept = { id: string; run: string; at: number; size: number };

export const recent = 10;
export const days = 14;
export const weeks = 12;
const day = 24 * 60 * 60 * 1000;

// Keep the latest few, then the last of each day, then the last of each week.
// Over budget, drop the oldest first and each Nuzlocke's newest last.
export function expired(points: readonly Kept[], now: number, budget: number) {
  const drop = new Set<string>();
  const newest = new Set<string>();
  for (const run of new Set(points.map((p) => p.run))) {
    const sorted = points.filter((p) => p.run === run).sort((a, b) => b.at - a.at);
    newest.add(sorted[0].id);
    const seen = new Set<string>();
    for (const [i, p] of sorted.entries()) {
      const date = new Date(p.at);
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
      const age = now - p.at;
      const slot =
        age < days * day
          ? "day " + midnight
          : age < weeks * 7 * day
            ? "week " + Math.floor(midnight / (7 * day))
            : "";
      if (i >= recent && (!slot || seen.has(slot))) drop.add(p.id);
      seen.add(slot);
    }
  }
  let size = points.reduce((sum, p) => sum + (drop.has(p.id) ? 0 : p.size), 0);
  const oldest = points
    .filter((p) => !drop.has(p.id))
    .sort((a, b) => Number(newest.has(a.id)) - Number(newest.has(b.id)) || a.at - b.at);
  for (const p of oldest) {
    if (size <= budget) break;
    drop.add(p.id);
    size -= p.size;
  }
  return drop;
}

const MB = 1024 * 1024;
// Little room left for this site, or for anything on the device.
export function lowOn({ usage = 0, quota }: { usage?: number; quota?: number }) {
  return !!quota && (quota - usage < 20 * MB || usage / quota > 0.9);
}
export const budgetFor = (quota?: number) => Math.min(50 * MB, (quota ?? Infinity) * 0.2);
