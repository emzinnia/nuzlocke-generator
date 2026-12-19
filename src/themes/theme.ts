import { dexNumber } from "../dex.ts";
import { gameName } from "../games.ts";
import { isDetail } from "../profile.ts";
import type { Run, Member } from "../run.ts";
import species from "../../reference/species.json" with { type: "json" };

export const fonts = {
  Modern: "Arial, sans-serif",
  Book: "Georgia, serif",
  Mono: "ui-monospace, Menlo, monospace",
  Rounded: "'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif",
};
export type Theme = {
  design: string;
  background: string;
  card: string;
  ink: string;
  accent: string;
  layout: "Grid" | "Rows";
  art: "Portraits" | "Illustrations" | "Sprites";
  font: keyof typeof fonts;
  gap: number;
  radius: number;
  title: boolean;
  level: boolean;
  dex: boolean;
  detail: string;
  css: string;
};

export const classic: Theme = {
  design: "Classic",
  background: "#ffffff",
  card: "#ffffff",
  ink: "#22242b",
  accent: "#737881",
  layout: "Grid",
  art: "Portraits",
  font: "Modern",
  gap: 20,
  radius: 14,
  title: false,
  level: true,
  dex: false,
  detail: "",
  css: "",
};
export const presets: Theme[] = [
  classic,
  {
    ...classic,
    design: "Eclipse",
    background: "#101023",
    card: "#22213e",
    ink: "#fffaff",
    accent: "#bcaaff",
    art: "Illustrations",
    title: true,
    dex: true,
    radius: 36,
    gap: 26,
    detail: "{types}",
  },
  {
    ...classic,
    design: "Meadow",
    background: "#e9ecdc",
    card: "#fffdf4",
    ink: "#183f32",
    accent: "#49764b",
    layout: "Rows",
    art: "Illustrations",
    title: true,
    dex: true,
    font: "Book",
    gap: 24,
    radius: 28,
    detail: "{species}",
  },
  {
    ...classic,
    design: "Arcade",
    background: "#10191b",
    card: "#19292b",
    ink: "#f9ffef",
    accent: "#cef472",
    art: "Sprites",
    title: true,
    font: "Mono",
    gap: 24,
    radius: 0,
    detail: "{species}",
  },
];

export function isTheme(input: unknown): input is Theme {
  if (!input || typeof input !== "object") return false;
  const t = input as Theme;
  return (
    presets.some((p) => p.design === t.design) &&
    [t.background, t.card, t.ink, t.accent].every(
      (color) => typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color),
    ) &&
    ["Grid", "Rows"].includes(t.layout) &&
    ["Portraits", "Illustrations", "Sprites"].includes(t.art) &&
    typeof t.font === "string" &&
    Object.hasOwn(fonts, t.font) &&
    [t.title, t.level, t.dex].every((v) => typeof v === "boolean") &&
    [t.gap, t.radius].every((n) => Number.isInteger(n) && n >= 0 && n <= 64) &&
    typeof t.detail === "string" &&
    t.detail.length <= 160 &&
    typeof t.css === "string" &&
    t.css.length <= 16000
  );
}

// Only explicitly requested details are copied into the exported design.
const reference: Record<string, { types: string[] }> = species;
export function cardData(run: Run, m: Member, detail: string) {
  const d = m.details ?? {};
  const base = Object.hasOwn(reference, m.species) ? reference[m.species].types : [];
  const type1 = d.type1 || base[0];
  const type2 = d.type2 || (base[1] !== base[0] ? base[1] : undefined);
  const types = [...new Set([type1, type2].filter((t) => t && t !== "None"))].join(" / ");
  const dex = dexNumber(m.species);
  const caught = run.journal?.find((e) => e.kind === "catch" && e.id === m.id);
  const values: Record<string, string | undefined> = {
    species: m.species,
    name: m.name,
    level: String(m.level),
    slot: String(m.slot),
    game: gameName(run),
    title: run.title,
    types,
    type1,
    type2,
    dex,
    number: dex.slice(1),
    met: d.met || (caught?.step === "Starter" ? "Pallet Town" : caught?.step),
    moves: [d.move1, d.move2, d.move3, d.move4, d.extraMoves].filter(Boolean).join(" · "),
  };
  const line = detail.replace(/\{([^{}]+)\}/g, (_, key: string) =>
    Object.hasOwn(values, key) ? (values[key] ?? "") : isDetail(key) ? (d[key] ?? "") : "",
  );
  return { dex, types, line };
}
