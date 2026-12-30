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

const renegade = {
  base: "Platinum", version: "1.3.0", by: "Drayano",
  support: { encounters: "partial", timeline: "yes", analysis: "partial", strict: "partial", save: "partial" },
  notes: "Choose the edition when importing a Platinum save. Wild levels are area ranges. Machine and tutor compatibility is approximate. Damage uses Gen IV mechanics with updated stats, moves and types.",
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
  "renegade-platinum": {
    name: "Renegade Platinum", gen: 4, region: "Sinnoh", sprite: "giratina-origin", color: "#916a23",
    hack: { ...renegade, id: "renegade-platinum", mode: "Complete" },
  },
  "renegade-platinum-classic": {
    name: "Renegade Platinum Classic", gen: 4, region: "Sinnoh", sprite: "giratina-origin", color: "#6c6878",
    hack: { ...renegade, id: "renegade-platinum-classic", mode: "Classic" },
  },
} as const;
