import { checkpointsFor } from "./checkpoints.ts";
import type { GameSave } from "./game-save.ts";
import { gameName } from "./games.ts";
import { createRun } from "./library.ts";
import type { Member, Run } from "./run.ts";
import { memberTypes } from "./search.ts";
import { boxedMembers, partyMembers } from "./utils/pokemon.ts";

// Keep only fields needed to identify each Pokémon and choose its artwork.
function identity({ name, species, level, details }: Member) {
  const { form, shiny, egg, sprite, gender } = details ?? {};
  const art = { ...(form && { form }), ...(shiny && { shiny }), ...(egg && { egg }), ...(sprite && { sprite }), ...(gender && { gender }) };
  return { name, species, level, details: art };
}

export function saveParty(run: Run) {
  return partyMembers(run.members).map((m) => ({ ...identity(m), types: memberTypes(run, m) }));
}

export function saveSummary(run: Run, badgesRead = true) {
  const party = saveParty(run);
  const { name, time } = run.trainer ?? {};
  return {
    title: run.title, game: run.game, gameName: gameName(run), trainer: { ...(name && { name }), ...(time && { time }) },
    party, boxed: run.members.length - party.length, checkpoints: badgesRead ? checkpointsFor(run) : [],
    ...(!badgesRead && { badgesRead: false as const }),
  };
}

// Assign a separate destination to each source box once. The preview stays browsable even
// when the chosen import merges boxes or leaves some of them out.
export function sourceBoxes(save: GameSave) {
  const own = Object.fromEntries(save.boxes.map(({ number }) => [number, "own"] as const));
  const source = createRun(save.read(own).change);
  const groups = boxedMembers(source.members);
  const contents = new Map(source.boxes.map((box) => [box.name, groups.get(box.id) ?? []]));
  return save.boxes.map((box) => ({
    ...box,
    members: (contents.get("Box " + box.number) ?? []).map(identity),
  }));
}
