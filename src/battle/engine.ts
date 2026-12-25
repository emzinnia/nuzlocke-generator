import * as standard from "@smogon/calc";
import { hackOf, type Game } from "../games.ts";

// The damage calculator behind each game. ROM hacks change stats, moves and abilities enough to
// need their own, loaded the first time a run uses it.
export type Calculator = typeof standard;
export type EngineName = "standard" | NonNullable<ReturnType<typeof hackOf>>["id"];
const loaders: Record<Exclude<EngineName, "standard">, () => Promise<unknown>> = {
  // @ts-expect-error A plain JavaScript bundle with the standard calculator's interface.
  "radical-red": () => import("../../vendor/radical-red-calc/index.mjs"),
};
const engines = new Map<EngineName, Calculator>([["standard", standard]]);

// Wait for this before any estimate for a game's own rules.
export async function loadEngine(game: Game) {
  const id = hackOf(game)?.id;
  if (id && !engines.has(id)) engines.set(id, (await loaders[id]()) as Calculator);
}
export function engineFor(name: EngineName) {
  const engine = engines.get(name);
  if (!engine) throw new Error("The " + name + " calculator hasn't loaded.");
  return engine;
}
