import { validPhoto } from "../pictures.ts";
import { moveList, splitMoves } from "../moves.ts";
import { dexNumber } from "../dex.ts";
import { gameName, rosterGen } from "../games.ts";
import { labels, flags, stats, columns, isDetail } from "../profile.ts";
import { deathFor, type Run, type Member } from "../run.ts";
import { moveName } from "../move-catalog.ts";
import { typesIn } from "../hacks.ts";
import { schemaFor } from "../game-schema.ts";
import {
  densities, headers, palettes, timelineDefaults, timelineLayouts, timelineParts, timelineWidths,
  type TimelineStyle,
} from "./timeline-style.ts";

export const fieldGroups = {
  Pokémon: [
    "nickname",
    "level",
    "dex",
    "species",
    "types",
    "form",
    "gender",
    "shiny",
    "alpha",
    "egg",
    "gift",
    "mvp",
  ],
  Battle: ["ability", "nature", "item", "teraType", "moves", "friendship"],
  Stats: ["Stat", "IV", "EV"],
  Met: ["origin", "met", "metLevel", "metDate", "method", "ball", "tradedFor"],
  Run: ["status", "linkedTo", "badges", "checkpoints", "cause", "notes", "extra"],
} as const;
export type CardField = (typeof fieldGroups)[keyof typeof fieldGroups][number];
export const allFields: CardField[] = Object.values(fieldGroups).flat();
// Saved styles may still list these. They no longer draw anything.
const retiredFields: string[] = ["deathDate"];
const statLabels = { IV: "IVs", DV: "DVs", EV: "EVs", "Stat exp.": "Exp.", AV: "AVs", "Effort level": "Effort" };
export const fieldLabels = {
  ...labels,
  nickname: "Nickname",
  level: "Level",
  dex: "Dex no.",
  species: "Species",
  types: "Types",
  moves: "Moves",
  Stat: "Stats",
  IV: "IVs",
  EV: "EVs",
  cause: "Cause of death",
} satisfies Record<CardField, string>;

export const fonts = {
  Pixel: '"ResultPixel", monospace',
  Modern: "Arial, sans-serif",
  Book: "Georgia, serif",
  Mono: "ui-monospace, Menlo, monospace",
  Rounded: "'Arial Rounded MT Bold', 'Trebuchet MS', sans-serif",
};
export const layouts = ["Grid", "Rows", "Soul Link"] as const;
// Parts of the run drawn around the team. Soul Link leaves them out.
export const sections = ["trainer", "badges", "boxes", "fallen", "record", "rules"] as const;
export type Section = (typeof sections)[number];
// Where the trainer and badges stand, where the rules go, and how a card lists moves.
export const asides = ["Top", "Left", "Right"] as const;
export const rulePlaces = ["Below", "Above", "Trainer"] as const;
export const moveStyles = ["Line", "List", "Colors"] as const;
// The height is the least the image can be. It grows to fit what's in it.
export const sizeLimits = { width: [1080, 2400], height: [720, 2400] } as const;
export type Theme = Partial<TimelineStyle> & {
  design: string;
  background: string;
  card: string;
  ink: string;
  accent: string;
  // Soul Link shows both teams, and falls back to Grid without a partner.
  layout: (typeof layouts)[number];
  art: "Portraits" | "Illustrations" | "Sprites";
  font: keyof typeof fonts;
  gap: number;
  radius: number;
  title: boolean;
  fields: CardField[];
  detail: string;
  css: string;
  // Styles saved before beta.71 have none.
  sections?: Section[];
  // Added in beta.86. Soul Link leaves these out.
  aside?: (typeof asides)[number];
  rules?: (typeof rulePlaces)[number];
  moves?: (typeof moveStyles)[number];
  width?: number;
  height?: number;
  band?: boolean;
  header?: string;
  photo?: string;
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
  fields: ["nickname", "level", "mvp"],
  detail: "",
  css: "",
  sections: [],
  aside: "Top",
  rules: "Below",
  moves: "Line",
  width: 1440,
  height: 1080,
  band: false,
  header: "#22242b",
  photo: "",
  ...timelineDefaults,
};
const generations: Theme = {
  ...classic,
  design: "Generations",
  background: "#c5d3da",
  card: "#333333",
  ink: "#ffffff",
  accent: "#53595c",
  header: "#222222",
  band: true,
  font: "Pixel",
  gap: 8,
  radius: 0,
  title: true,
  fields: ["nickname", "species", "gender", "level", "mvp", "met", "metLevel", "nature", "ability", "item", "ball", "moves"],
  sections: [...sections],
  aside: "Right",
  rules: "Trainer",
  moves: "Colors",
  layout: "Rows",
  width: 1300,
  height: 720,
};
const league: Theme = {
  ...generations,
  design: "League",
  background: "#333333",
  card: "#222222",
  accent: "#2d2d2d",
  header: "#6be0d1",
  aside: "Top",
  rules: "Below",
  layout: "Grid",
  width: 1470,
};
const journey: Theme = {
  ...generations,
  design: "Journey",
  background: "#49a9a7",
  card: "#296462",
  accent: "#1c4140",
  band: false,
  aside: "Left",
  radius: 6,
  gap: 36,
  width: 2000,
  sections: sections.filter((s) => s !== "record"),
};
export const presets: Theme[] = [classic, generations, league, journey];
export const isRetro = (t: Theme) => [generations, league, journey].some((p) => p.design === t.design);

// Only for old v1 calls and designs already stored by users. Keep these out
// of picker options and the public preset catalog.
const legacyThemes: Theme[] = [
  {
    ...classic,
    design: "Eclipse",
    background: "#101023",
    card: "#22213e",
    ink: "#fffaff",
    accent: "#bcaaff",
    art: "Illustrations",
    title: true,
    radius: 36,
    gap: 26,
    fields: [...classic.fields, "dex", "types"],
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
    font: "Book",
    gap: 24,
    radius: 28,
    fields: [...classic.fields, "dex", "species"],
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
    fields: [...classic.fields, "species"],
  },
];

export function legacyTheme(name: string) {
  return legacyThemes.find((theme) => theme.design === name);
}

export const maxThemeCss = 256_000;

function validTimeline(t: Theme) {
  const v = { ...timelineDefaults, ...t };
  return (
    timelineLayouts.includes(v.timelineLayout) && densities.includes(v.timelineDensity) &&
    headers.includes(v.timelineHeader) && timelineWidths.includes(v.timelineWidth) &&
    typeof v.timelineFont === "string" && Object.hasOwn(fonts, v.timelineFont) &&
    Object.keys(timelineParts).every((key) => typeof v[key as keyof typeof timelineParts] === "boolean") &&
    Object.keys(palettes.Night).every((key) => {
      const color = v[key as keyof typeof palettes.Night];
      return typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color);
    }) &&
    typeof v.timelineCss === "string" && v.timelineCss.length <= maxThemeCss
  );
}

export function isTheme(input: unknown): input is Theme {
  if (!input || typeof input !== "object") return false;
  const t = input as Theme;
  return (
    (presets.some((p) => p.design === t.design) || !!legacyTheme(t.design)) &&
    [t.background, t.card, t.ink, t.accent].every(
      (color) => typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color),
    ) &&
    layouts.includes(t.layout) &&
    ["Portraits", "Illustrations", "Sprites"].includes(t.art) &&
    typeof t.font === "string" &&
    Object.hasOwn(fonts, t.font) &&
    typeof t.title === "boolean" &&
    Array.isArray(t.fields) &&
    t.fields.every((key) => allFields.includes(key) || retiredFields.includes(key)) &&
    new Set(t.fields).size === t.fields.length &&
    [t.gap, t.radius].every((n) => Number.isInteger(n) && n >= 0 && n <= 64) &&
    typeof t.detail === "string" &&
    t.detail.length <= 160 &&
    typeof t.css === "string" &&
    t.css.length <= maxThemeCss &&
    validTimeline(t) &&
    (t.sections === undefined ||
      (Array.isArray(t.sections) &&
        t.sections.every((name) => sections.includes(name)) &&
        new Set(t.sections).size === t.sections.length)) &&
    (t.aside === undefined || asides.includes(t.aside)) &&
    (t.rules === undefined || rulePlaces.includes(t.rules)) &&
    (t.moves === undefined || moveStyles.includes(t.moves)) &&
    (["width", "height"] as const).every((key) => {
      const n = t[key];
      const [least, most] = sizeLimits[key];
      return n === undefined || (Number.isInteger(n) && n >= least && n <= most);
    }) &&
    (t.photo === undefined || t.photo === "" || (typeof t.photo === "string" && validPhoto(t.photo))) &&
    (t.band === undefined || typeof t.band === "boolean") &&
    (t.header === undefined || (typeof t.header === "string" && /^#[a-f0-9]{6}$/i.test(t.header)))
  );
}

// Beta.24 stored one detail line. Treat simple field tokens as selections
// and keep composed text as an independent custom line.
export function readTheme(input: unknown): Theme | undefined {
  if (isTheme(input)) return { ...classic, ...input };
  if (!input || typeof input !== "object" || "fields" in input) return;
  const { level, dex, ...old } = input as Record<string, unknown>;
  if (typeof level !== "boolean" || typeof dex !== "boolean") return;
  const fields: CardField[] = ["nickname"];
  if (level) fields.push("level");
  fields.push("mvp");
  if (dex) fields.push("dex");
  const field = allFields.find((key) => old.detail === "{" + key + "}");
  if (field && ["species", "types", "item", "ability", "nature", "met", "moves"].includes(field)) {
    fields.push(field);
    old.detail = "";
  }
  const t = { ...classic, ...old, fields };
  return isTheme(t) ? t : undefined;
}

// Only explicitly requested details are copied into the exported design.
export function cardData(run: Run, m: Member, detail: string, fields: CardField[] = []) {
  const d = m.details ?? {};
  const gen = rosterGen(run);
  const base = typesIn(run.game, m.species, gen, d.form);
  const type1 = d.type1 || base[0];
  const type2 = d.type2 || base[1];
  const types = [...new Set([type1, type2].filter((t) => t && t !== "None"))].join(" / ");
  const dex = dexNumber(m.species, run.game, d.form);
  const caught = run.journal?.find((e) => e.kind === "catch" && e.id === m.id);
  const selected = new Set(fields);
  const values: Record<string, string | undefined> = {
    species: m.species,
    name: m.name,
    level: String(m.level),
    slot: String(m.slot),
    game: gameName(run),
    title: run.title,
    trainerName: run.trainer?.name,
    trainerTitle: run.trainer?.title,
    trainerId: run.trainer?.id,
    trainerNotes: run.trainer?.notes,
    playTime: run.trainer?.time,
    totalTime: run.trainer?.totalTime,
    money: run.trainer?.money,
    expShareStatus: run.trainer?.expShareStatus,
    types,
    type1,
    type2,
    dex,
    number: dex.slice(1),
    origin: d.origin || gameName(run),
    met: d.met || (caught?.step === "Starter" ? "Pallet Town" : caught?.step),
    metLevel: d.metLevel || caught?.level?.toString(),
    method: d.method || caught?.method,
    cause: deathFor(run, m.id)?.causes?.[m.id],
    moves: moveList(d)
      .map((name) => moveName(name, gen))
      .join(" · "),
    move1: moveName(d.move1 ?? "", gen),
    move2: moveName(d.move2 ?? "", gen),
    move3: moveName(d.move3 ?? "", gen),
    move4: moveName(d.move4 ?? "", gen),
    extraMoves: splitMoves(d.extraMoves ?? "")
      .map((name) => moveName(name, gen))
      .join(", "),
  };
  const valueFor = (key: string) =>
    Object.hasOwn(values, key) ? (values[key] ?? "") : isDetail(key) ? (d[key] ?? "") : "";
  const line = detail.replace(/\{([^{}]+)\}/g, (_, key: string) => valueFor(key));
  const name = selected.has("nickname") ? m.name : selected.has("species") ? m.species : "";
  const headline = [
    selected.has("species") && m.species !== name && m.species,
    selected.has("form") && d.form,
    selected.has("gender") && d.gender,
  ]
    .filter(Boolean)
    .join(" · ");
  const traits = fieldGroups.Pokémon.filter(
    (key) => key !== "mvp" && Object.hasOwn(flags, key) && selected.has(key) && valueFor(key),
  ).map((key) => fieldLabels[key]);
  const sections = [fieldGroups.Battle, fieldGroups.Met, fieldGroups.Run].map((group) =>
    group.flatMap((key) => {
      if (!selected.has(key)) return [];
      const value = valueFor(key);
      return value ? [{ key, label: fieldLabels[key], value }] : [];
    }),
  );
  const schema = schemaFor(run);
  const oneSpecial = schema?.gen === 1;
  const shownStats = oneSpecial ? stats.filter((s) => s !== "SpD") : stats;
  const statNames = shownStats.map((s) => (oneSpecial && s === "SpA" ? "Spc" : s));
  const numbers = columns.flatMap((key) => {
    if (!selected.has(key)) return [];
    const label = schema && key !== "Stat" ? statLabels[key === "IV" ? schema.ivLabel : schema.evLabel] : fieldLabels[key];
    const values = shownStats.map((stat) => d[`${stat} ${key}`]);
    return values.some(Boolean) ? [{ key, label, values }] : [];
  });
  return { dex, types, line, name, headline, traits, sections, statNames, numbers };
}
