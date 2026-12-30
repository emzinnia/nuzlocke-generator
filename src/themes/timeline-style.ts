import type { fonts } from "./theme.ts";

export const timelineLayouts = ["Trail", "List", "Cards"] as const;
export const densities = ["Compact", "Roomy"] as const;
export const headers = ["Auto", "Simple", "None"] as const;
export const timelineWidths = [1080, 1440, 1920] as const;
export const timelineParts = {
  timelineTotals: "Totals",
  timelineDetails: "Catch details",
  timelineSprites: "Event sprites",
  timelineTrainers: "Trainer portraits",
  timelineTeams: "Winning teams",
  timelineNotes: "Notes",
};

function colors(timelineBase: string, timelineAccent: string, timelineWin: string, timelineLoss: string) {
  return { timelineBase, timelineAccent, timelineWin, timelineLoss };
}
export const palettes = {
  Night: colors("#0b1927", "#69e6ff", "#ffdb81", "#ff979e"),
  Paper: colors("#fff9ec", "#255586", "#83600d", "#ae3243"),
  Forest: colors("#10271f", "#95e7b7", "#ffda83", "#ff9c83"),
  Berry: colors("#2b1836", "#e6b2ff", "#9ce9da", "#ff97ba"),
  Frost: colors("#eef5fb", "#215496", "#11634f", "#af2941"),
  Ink: colors("#151619", "#d0d4df", "#ffffff", "#ff8787"),
};
export type TimelineStyle = typeof palettes.Night & Record<keyof typeof timelineParts, boolean> & {
  timelineLayout: (typeof timelineLayouts)[number];
  timelineDensity: (typeof densities)[number];
  timelineHeader: (typeof headers)[number];
  timelineFont: keyof typeof fonts;
  timelineWidth: (typeof timelineWidths)[number];
  timelineCss: string;
};

// Flat settings let two editors change different parts of one timeline independently.
export const timelineDefaults: TimelineStyle = {
  ...palettes.Night,
  timelineLayout: "Trail",
  timelineDensity: "Compact",
  timelineHeader: "Auto",
  timelineFont: "Pixel",
  timelineWidth: 1440,
  timelineTotals: true,
  timelineDetails: true,
  timelineSprites: true,
  timelineTrainers: true,
  timelineTeams: true,
  timelineNotes: true,
  timelineCss: "",
};

export function timelineStyle(style?: Partial<TimelineStyle>): TimelineStyle {
  const result = { ...timelineDefaults };
  for (const key of Object.keys(result) as (keyof TimelineStyle)[]) {
    if (style?.[key] !== undefined) Object.assign(result, { [key]: style[key] });
  }
  return result;
}
