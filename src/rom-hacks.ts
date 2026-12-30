// A saved game key pins a release and a mode forever. A new release gets a new
// key even when it shares a base game. Only reviewed code can register engines.
export type Support = "yes" | "partial" | "no";
export type Hack = {
  id: string;
  base: string;
  version: string;
  by: string;
  mode: string;
  engine?: "radical-red";
  support: Record<"encounters" | "timeline" | "analysis" | "strict" | "save", Support>;
  notes: string;
};

const radicalRed = {
  base: "FireRed", version: "4.1", by: "soupercell", id: "radical-red",
  engine: "radical-red",
  support: { encounters: "partial", timeline: "yes", analysis: "yes", strict: "yes", save: "no" },
  notes: "Raid dens are missing. Choose your rival’s team. Scaling opponents assume you’re at the level cap.",
} as const;

export const romHacks = {
  "radical-red": {
    name: "Radical Red", gen: 9, region: "Kanto", sprite: "charizard", color: "#d0212f",
    hack: { ...radicalRed, mode: "Normal" },
  },
  "radical-red-hardcore": {
    name: "Radical Red Hardcore", gen: 9, region: "Kanto", sprite: "charizard", color: "#7d1620",
    hack: { ...radicalRed, mode: "Hardcore" },
  },
} as const;
