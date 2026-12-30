import { baseGame, definitionOf, games, type Game, type GameInput } from "../games.ts";

// Fights with two Pokémon out on each side, beyond those named for a pair of trainers.
// Emerald's come from pret/pokeemerald, where every rematch with a Gym Leader is one.
const doubles: Partial<Record<Game, RegExp>> = {
  odyssey: /./,
  "odyssey-hard": /./,
  "odyssey-picnic": /./,
  colosseum: /./,
  xd: /./,
  emerald: /Gym rematch/,
  "renegade-platinum": /^Cyrus · Distortion World · 1$/,
  "renegade-platinum-classic": /^Cyrus · Distortion World · 1$/,
  sword: /^Raihan$/,
  shield: /^Raihan$/,
  scarlet: /^(Lacey|Crispin|Amarys|Drayton|Kieran$)/,
  violet: /^(Lacey|Crispin|Amarys|Drayton|Kieran$)/,
};
export function isDouble(input: GameInput, step: string) {
  const def = definitionOf(input);
  if (def) return def.steps.some((s) => "trainer" in s && s.trainer === step && s.double);
  const game = baseGame(input);
  // Gen I and II have no double battles, and Legends games have their own kind of fight.
  if (games[game].gen < 3 || game.startsWith("legends-")) return false;
  return / & /.test(step) || step.startsWith("Tate and Liza") || !!doubles[game]?.test(step);
}
