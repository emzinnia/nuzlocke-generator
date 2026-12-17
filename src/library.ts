import { maxBoxes, validBoxes, validBoxName } from "./save.ts";
import { isSlot } from "./utils/pokemon.ts";
import { gameTitle, isGame, type Game } from "./games.ts";
import { apply, initial, isBoxId, occupied, team, valid, type Edit, type Run } from "./run.ts";

export type Create = {
  action: "create";
  id: string;
  title: string;
  game?: Game;
  starter?: string;
  copy?: {
    boxes?: { id: string; name: string }[];
    members: Pick<Run["members"][number], "name" | "level" | "slot" | "box">[];
    activity: Run["activity"];
  };
};
export type Change =
  | Edit
  | { action: "box"; id: string; runId: string; boxId?: string; name: string; base: string }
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
    const { members, activity, boxes } = change.copy;
    if (boxes !== undefined && !validBoxes(boxes)) return false;
    if (
      !Array.isArray(members) ||
      members.length !== team.length ||
      !Array.isArray(activity) ||
      activity.length > 12
    )
      return false;
    const slots = new Set<number>();
    for (const [i, m] of members.entries()) {
      if (!m || !isSlot(m.slot) || (m.slot && slots.has(m.slot))) return false;
      if (m.box !== undefined && (m.slot || m.box === "0" || !boxes?.some((b) => b.id === m.box)))
        return false;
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
  if (change.action === "box") {
    if (!validBoxName(change.name) || !isBoxId(change.id)) return false;
    if (change.boxId === undefined) return change.base === "";
    return (
      (change.boxId === "0" || isBoxId(change.boxId)) && (change.base === "" || uuid(change.base))
    );
  }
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
  if (change.copy?.boxes)
    run.boxes = change.copy.boxes.map(({ id, name }) => ({ id, name, version: "" }));
  run.members.forEach((member, i) => {
    const source = change.copy?.members[i];
    member.name = source?.name ?? member.species;
    member.level = source?.level ?? (member.id === change.starter ? 5 : 1);
    if (source?.box) member.box = source.box;
    member.slot = source?.slot ?? (member.id === change.starter ? 1 : 0);
  });
  run.activity = change.copy?.activity.map(({ id, text }) => ({ id, text })) ?? [];
  return run;
}

export function conflicts(run: Run, change: Change) {
  if ("action" in change) {
    if (change.action === "box") {
      if (change.boxId === undefined)
        return run.boxes.length >= maxBoxes || run.boxes.some((b) => b.id === change.id);
      return run.boxes.find((b) => b.id === change.boxId)?.version !== change.base;
    }
    if (change.action === "game") return run.gameVersion !== change.base;
    return change.action === "rename" && run.titleVersion !== change.base;
  }
  const member = run.members.find((m) => m.id === change.member)!;
  return member.versions[change.field] !== change.base || occupied(run, change);
}

export function applyChange(run: Run, change: Change) {
  if (!("action" in change)) return apply(run, change);
  if (change.action === "box") {
    const box = run.boxes.find((b) => b.id === (change.boxId ?? change.id));
    if (change.boxId === undefined) {
      // An unacknowledged creation can already be present after reconnecting.
      if (!box && run.boxes.length < maxBoxes)
        run.boxes.push({ id: change.id, name: change.name, version: "" });
    } else if (box) {
      box.name = change.name;
      box.version = change.id;
    }
  } else if (change.action === "game") {
    if (!run.titleVersion && run.title === gameTitle(run.game)) run.title = gameTitle(change.game);
    run.game = change.game;
    run.gameVersion = change.id;
  } else if (change.action === "rename") {
    run.title = change.title;
    run.titleVersion = change.id;
  } else if (change.action !== "create") run.deleted = change.action === "delete";
}
