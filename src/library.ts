import { gameTitle, isGame, type Game } from "./games.ts";
import { apply, initial, occupied, team, valid, type Edit, type Run } from "./run.ts";

export type Create = {
  action: "create";
  id: string;
  title: string;
  game?: Game;
  starter?: string;
  copy?: {
    members: Pick<Run["members"][number], "name" | "level" | "slot">[];
    activity: Run["activity"];
  };
};
export type Change =
  | Edit
  | Create
  | { action: "game"; id: string; runId: string; game: Game; base: string }
  | { action: "rename"; id: string; runId: string; title: string; base: string }
  | { action: "delete" | "restore"; id: string; runId: string };

export function target(change: Change) {
  if ("action" in change && change.action === "create") return change.id;
  return change.runId ?? "red";
}

const uuid = (id: unknown) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
export function validTitle(title: string) {
  return (
    typeof title === "string" &&
    title.length > 0 &&
    title.length <= 64 &&
    title === title.trim() &&
    !/[\x00-\x1f]/.test(title)
  );
}
export function validChange(change: Change) {
  if (!change || typeof change !== "object" || !uuid(change.id)) return false;
  if (!("action" in change))
    return (
      (change.runId === undefined || change.runId === "red" || uuid(change.runId)) && valid(change)
    );
  if (change.action === "create") {
    if (!validTitle(change.title) || (change.game !== undefined && !isGame(change.game)))
      return false;
    if (!change.copy)
      return change.starter === undefined || team.some((m) => m.id === change.starter);
    const { members, activity } = change.copy;
    if (
      !Array.isArray(members) ||
      members.length !== team.length ||
      !Array.isArray(activity) ||
      activity.length > 12
    )
      return false;
    const slots = new Set<number>();
    for (const [i, m] of members.entries()) {
      if (!m || (m.slot && slots.has(m.slot))) return false;
      slots.add(m.slot);
      for (const field of ["name", "level", "slot"] as const) {
        if (!valid({ id: change.id, member: team[i].id, field, value: m[field], base: "" }))
          return false;
      }
    }
    return activity.every(
      (entry) =>
        entry && uuid(entry.id) && typeof entry.text === "string" && entry.text.length <= 100,
    );
  }
  if (change.runId !== "red" && !uuid(change.runId)) return false;
  if (change.action === "game")
    return isGame(change.game) && (change.base === "" || uuid(change.base));
  if (change.action === "rename")
    return validTitle(change.title) && (change.base === "" || uuid(change.base));
  return change.action === "delete" || change.action === "restore";
}

// A copy freezes exactly what was visible, including local changes waiting to sync.
// Species and fresh field versions come from the template, never from the client.
export function createRun(change: Create): Run {
  const run = initial();
  run.id = change.id;
  run.title = change.title;
  run.game = change.game ?? "red";
  run.members.forEach((member, i) => {
    const source = change.copy?.members[i];
    member.name = source?.name ?? member.species;
    member.level = source?.level ?? (member.id === change.starter ? 5 : 1);
    member.slot = source?.slot ?? (member.id === change.starter ? 1 : 0);
  });
  run.activity = change.copy?.activity.map(({ id, text }) => ({ id, text })) ?? [];
  return run;
}

export function conflicts(run: Run, change: Change) {
  if ("action" in change) {
    if (change.action === "game") return run.gameVersion !== change.base;
    return change.action === "rename" && run.titleVersion !== change.base;
  }
  const member = run.members.find((m) => m.id === change.member)!;
  return member.versions[change.field] !== change.base || occupied(run, change);
}

export function applyChange(run: Run, change: Change) {
  if (!("action" in change)) return apply(run, change);
  if (change.action === "game") {
    if (!run.titleVersion && run.title === gameTitle(run.game)) run.title = gameTitle(change.game);
    run.game = change.game;
    run.gameVersion = change.id;
  } else if (change.action === "rename") {
    run.title = change.title;
    run.titleVersion = change.id;
  } else if (change.action !== "create") run.deleted = change.action === "delete";
}
