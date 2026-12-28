import { learnID, moveIssue } from "./game-schema.ts";
import { levelSchedule, type LevelMove } from "./level-moves.ts";
import { moveList } from "./moves.ts";
import type { Member, Run } from "./run.ts";

// Keep the whole interval, including moves that would have fallen out of a wild catch's last four.
export function learnedMoves(run: Run, member: Member, from: number | "evolution") {
  const { species, level, details } = member;
  const rows = levelSchedule(run, species, level, details?.form, details?.gender);
  return newMoves(run, member, rows.filter((row) => from === "evolution"
    ? row.level === 0 || (level > 1 && row.level === level)
    : row.level > from));
}

// Recheck earlier offers against the final form when a level burst includes evolution.
export function newMoves(run: Run, member: Member, rows: LevelMove[]) {
  const known = new Set(moveList(member.details).map(learnID));
  return rows.filter(({ move }) => {
    const id = learnID(move);
    if (known.has(id) || moveIssue(run, member, [move])) return false;
    known.add(id);
    return true;
  });
}
