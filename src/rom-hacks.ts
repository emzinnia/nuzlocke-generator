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
  starterPair?: boolean;
  liveInfo?: {
    emulator: "mGBA"; adapter: "radical-red-4.1"; language: "English"; verified: "synthetic";
    tracking: "review"; party: true; boxes: false; badges: false;
  };
  saveInfo?: {
    language: string; bytes: number; maxTrailer: number; boxes: number; badges: boolean;
    selection: "explicit"; tracking: "review" | "supported"; verified: "synthetic";
  };
  reference?: string;
  typeColors?: Record<string, string>;
  support: Record<"encounters" | "timeline" | "analysis" | "strict" | "save", Support>;
  notes: string;
};

const radicalRed = {
  base: "FireRed", version: "4.1", by: "soupercell", id: "radical-red",
  engine: "radical-red",
  liveInfo: { emulator: "mGBA", adapter: "radical-red-4.1", language: "English", verified: "synthetic", tracking: "review", party: true, boxes: false, badges: false },
  saveInfo: { language: "English", bytes: 131072, maxTrailer: 16, boxes: 25, badges: false, selection: "explicit", tracking: "review", verified: "synthetic" },
  support: { encounters: "partial", timeline: "yes", analysis: "yes", strict: "yes", save: "partial" },
  notes: "Raid dens are missing. Choose your rival’s team. Scaling opponents assume you’re at the level cap. Experimental save import reads the party and PC. Pair mGBA for the party only. Set badges manually.",
} as const;

const renegade = {
  base: "Platinum", version: "1.3.0", by: "Drayano",
  saveInfo: { language: "English", bytes: 524288, maxTrailer: 4095, boxes: 18, badges: true, selection: "explicit", tracking: "supported", verified: "synthetic" },
  support: { encounters: "partial", timeline: "yes", analysis: "partial", strict: "partial", save: "partial" },
  notes: "Choose the edition when importing a Platinum save. Wild levels are area ranges. Machine and tutor compatibility is approximate. Damage uses Gen IV mechanics with updated stats, moves and types.",
} as const;
const odyssey = {
  base: "FireRed", version: "4.1.1", by: "PacoScarso_", id: "odyssey",
  saveInfo: { language: "English", bytes: 131072, maxTrailer: 16, boxes: 14, badges: false, selection: "explicit", tracking: "review", verified: "synthetic" },
  starterPair: true, reference: "https://dexdb.io/odyssey/", typeColors: { Aether: "#328d94" },
  support: { encounters: "partial", timeline: "partial", analysis: "partial", strict: "partial", save: "partial" },
} as const;
const importNote = "Choose your mode for experimental save import. Set progress manually.";
const odysseyNotes = importNote + " Boss moves and some levels are estimates. Uses the highest level for mixed teams where individual levels are unknown. Custom effects and damage are approximate.";
export const romHacks = {
  odyssey: {
    name: "Odyssey", gen: 4, region: "Talrega", sprite: "plusle", color: "#16796f",
    hack: { ...odyssey, mode: "Normal", notes: odysseyNotes },
  },
  "odyssey-hard": {
    name: "Odyssey Hard", gen: 4, region: "Talrega", sprite: "mawile", color: "#993a51",
    hack: { ...odyssey, mode: "Hard", notes: importNote + " Uses the documented Hard teams and stratum caps. Damage uses Gen IV mechanics. Custom effects and abilities are approximate." },
  },
  "odyssey-picnic": {
    name: "Odyssey Picnic", gen: 4, region: "Talrega", sprite: "minun", color: "#3971be",
    hack: { ...odyssey, mode: "Picnic", notes: "No level caps. Uses Normal teams. " + odysseyNotes },
  },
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
