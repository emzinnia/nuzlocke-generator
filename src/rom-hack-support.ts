import { describeGame, gameName, games, hackOf, type GameChoice, type Hack } from "./games.ts";

// A community file describes a new game. Its base supplies the generation,
// never a save reader, emulator layout or claim about the file's accuracy.
export function hackFor(choice: GameChoice): Hack | undefined {
  const def = choice.customGame?.definition;
  if (!def) return choice.customGame ? undefined : hackOf(choice.game);
  return {
    id: def.id, version: def.version, mode: def.mode ?? "Community", base: games[choice.game].name,
    by: def.by ?? "Community", notes: describeGame(choice),
    support: {
      encounters: def.steps.some(s => "encounters" in s) ? "partial" : "no",
      timeline: def.steps.length ? "partial" : "no", analysis: "partial",
      strict: def.dex ? "partial" : "no", save: "no",
    },
  };
}

export function romHack(choice: GameChoice) {
  const hack = hackFor(choice);
  if (!hack) return null;
  const file = !!choice.customGame?.definition;
  return {
    ...hack,
    source: file ? "game-file" : "built-in",
    game: choice.game, name: gameName(choice), manual: true,
    saveStates: false, exports: { run: true, profile: true, definition: file, gameSave: false },
  };
}

export const supportLabels = [
  ["encounters", "Encounters"], ["timeline", "Timeline"], ["analysis", "Battle analysis"],
  ["strict", "Strict mode"], ["save", "Save import"],
] as const;
