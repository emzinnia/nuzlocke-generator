import type { GameDefinition } from "../game-definition.ts";

// The catalog returns this same empty starting point to integrations.
export const gameDraft: GameDefinition = {
  format: "nuzlocke.game", schema: 1, name: "", id: "", version: "1.0",
  base: "emerald", starters: [], steps: [],
};
