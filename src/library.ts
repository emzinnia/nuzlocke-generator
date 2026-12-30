import { canResize, resized, validResize, type Resize } from "./party.ts";
import { duplicate, canOrder, order, remove, canRemoveMany, removeMany, type RemoveMany } from "./roster-actions.ts";
import { applyUpdate, updateConflicts, validUpdate, type Update } from "./update.ts";
import { strictIssue, supportsStrict } from "./game-schema.ts";
import { validTrainer, validTrainerField, type Trainer, type TrainerKey } from "./trainer.ts";
import { copyInOrder, memberById, memberPosition } from "./positions.ts";
import { reversed, type Reverse } from "./reverse.ts";
import { isDead, validStyle, type Box, type BoxStyle } from "./box.ts";
import {
  completes,
  encounterStep,
  isGuided,
  journeyFor,
  maxEntries,
  splitForm,
  validEntry,
  validJournal,
  validSomewhere,
  validShape,
  type Entry,
} from "./journey.ts";
import { moveBase, validMoves, type MoveValues } from "./moves.ts";
import { validDetails, type Details } from "./profile.ts";
import { maxBoxes, validBoxes, validBoxName } from "./save.ts";
import { isPartySize, partySize, maxRoster, validName, isLevel, isSlot, openPartySlot } from "./utils/pokemon.ts";
import { gameTitle, isGame, validCustomGame, type Game, type CustomGame } from "./games.ts";
import { validRules, type Rules } from "./rulesets.ts";
import { classic, isTheme, type Theme } from "./themes/theme.ts";
import {
  apply,
  initial,
  isUUID,
  occupied,
  team,
  valid,
  record,
  place,
  type Edit,
  type Run,
} from "./run.ts";

export { maxRoster };

export type Create = {
  partySize?: number;
  action: "create";
  id: string;
  title: string;
  game?: Game;
  strict?: boolean;
  customGame?: CustomGame;
  rules?: Rules;
  trainer?: Trainer;
  starter?: string;
  copy?: {
    journal?: Entry[];
    boxes?: Box[];
    members: (Pick<Run["members"][number], "name" | "level" | "slot" | "box" | "details"> & {
      id?: string;
      species?: string;
    })[];
    activity: Run["activity"];
  };
};
export type Change =
  | Edit
  | Resize
  | RemoveMany
  | Reverse
  | { action: "moves"; id: string; runId: string; member: string; values: MoveValues; base: string }
  | { action: "log"; id: string; runId: string; gameVersion?: string; entry: Entry; name?: string; details?: Details }
  | {
      action: "add";
      id: string;
      runId: string;
      species: string;
      destination: string;
      level?: number;
      name?: string;
      details?: Details;
    }
  | {
      action: "box";
      id: string;
      runId: string;
      boxId?: string;
      assign?: { member: string; base: string };
      name: string;
      style?: BoxStyle;
      base: string;
    }
  | Create
  | { action: "game"; id: string; runId: string; game: Game; customGame?: CustomGame; strict?: boolean; base: string }
  | { action: "trainer"; id: string; runId: string; key: TrainerKey; value: string; base: string }
  | { action: "rules"; id: string; runId: string; rules: Rules; base: string }
  // Only the changed settings, so concurrent changes to different settings both survive.
  | { action: "style"; id: string; runId: string; style: Partial<Theme> }
  // A Pokémon with its catch and death entries, or a box, whose Pokémon move to the first one.
  | { action: "remove"; id: string; runId: string; member: string; base: string }
  | { action: "remove"; id: string; runId: string; boxId: string; base: string }
  // The copy takes the change's ID.
  | { action: "duplicate"; id: string; runId: string; member: string }
  // Before another in the same party or box, or last with null.
  | { action: "order"; id: string; runId: string; member: string; before: string | null; base: string }
  | { action: "order"; id: string; runId: string; boxId: string; before: string | null; base: string }
  // A standalone death can be recorded late. Its base is the following journal entry, or "" at the end.
  | { action: "order"; id: string; runId: string; deathId: string; before: string | null; base: string }
  | Update
  | { action: "rename"; id: string; runId: string; title: string; base: string }
  | { action: "delete" | "restore"; id: string; runId: string };

// Each setting is checked on its own, so any valid patch keeps any valid theme valid.
export function validThemePatch(patch: unknown): patch is Partial<Theme> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  const keys = Object.keys(patch);
  return (
    keys.length > 0 &&
    keys.every((key) => Object.hasOwn(classic, key)) &&
    isTheme({ ...classic, ...patch })
  );
}

export function target(change: Change) {
  if ("action" in change && change.action === "create") return change.id;
  return change.runId ?? "red";
}

const uuid = (id: unknown) => typeof id === "string" && /^[0-9a-f-]{36}$/.test(id);
const memberId = (id: unknown) => isUUID(id) || team.some((m) => m.id === id);
export function validTitle(title: string) {
  return (
    typeof title === "string" &&
    title.length > 0 &&
    title.length <= 64 &&
    title === title.trim() &&
    !/[\x00-\x1f\uD800-\uDFFF]/u.test(title)
  );
}
export function validCatchDetails(details: unknown): details is Details {
  if (!validDetails(details)) return false;
  if (details.gender && !["Male", "Female", "Genderless"].includes(details.gender)) return false;
  return Object.keys(details).every((key) =>
    ["gender", "nature", "ability", "ball", "shiny", "move1", "move2", "move3", "move4"].includes(key),
  );
}

export function validChange(change: Change) {
  if (!change || typeof change !== "object" || !uuid(change.id)) return false;
  if (!("action" in change))
    return (
      (change.runId === undefined || change.runId === "red" || uuid(change.runId)) && valid(change)
    );
  if (
    (change.action === "create" || change.action === "game") &&
    change.customGame !== undefined &&
    (!isGame(change.game) || !validCustomGame(change.customGame, change.game))
  )
    return false;
  if (
    (change.action === "game" || change.action === "create") &&
    change.strict !== undefined &&
    (typeof change.strict !== "boolean" ||
      (change.strict && !supportsStrict({ game: change.game ?? "red", customGame: change.customGame })))
  )
    return false;
  if (change.action === "create") {
    if (change.partySize !== undefined && !isPartySize(change.partySize)) return false;
    if (change.trainer !== undefined && !validTrainer(change.trainer)) return false;
    if (change.rules !== undefined && !validRules(change.rules)) return false;
    if (!validTitle(change.title) || (change.game !== undefined && !isGame(change.game)))
      return false;
    if (!change.copy)
      return change.starter === undefined || team.some((m) => m.id === change.starter);
    const { members, activity, boxes } = change.copy;
    if (boxes !== undefined && !validBoxes(boxes)) return false;
    if (
      !Array.isArray(members) ||
      (!members.length && !change.copy.journal) ||
      members.length > maxRoster ||
      !Array.isArray(activity) ||
      activity.length > 12
    )
      return false;
    const slots = new Set<number>();
    const ids = new Set<string>();
    for (const [i, m] of members.entries()) {
      if (!m || !isSlot(m.slot, change.partySize) || (m.slot && slots.has(m.slot))) return false;
      if (m.box !== undefined && (m.slot || m.box === "0" || !boxes?.some((b) => b.id === m.box)))
        return false;
      if (m.details !== undefined && !validDetails(m.details)) return false;
      // Older copy events omit identity and follow the original six in template order.
      if (m.id === undefined && m.species === undefined) {
        if (members.length !== team.length) return false;
      } else if (
        !m.id ||
        !validName(m.species) ||
        (!isUUID(m.id) && !team.some((t) => t.id === m.id))
      )
        return false;
      const id = m.id ?? team[i].id;
      if (ids.has(id)) return false;
      ids.add(id);
      slots.add(m.slot);
      for (const field of ["name", "level"] as const) {
        if (!valid({ id: change.id, member: id, field, value: m[field], base: "" })) return false;
      }
    }
    if (change.copy.journal !== undefined && !validJournal(change.copy.journal, ids)) return false;
    return activity.every(
      (entry) =>
        entry && uuid(entry.id) && typeof entry.text === "string" && entry.text.length <= 100,
    );
  }
  if (change.runId !== "red" && !uuid(change.runId)) return false;
  if (change.action === "reverse")
    return uuid(change.ref) && Array.isArray(change.patch?.parts) && change.patch.parts.length > 0;
  if (change.action === "moves") {
    if (typeof change.base !== "string" || !validMoves(change.values)) return false;
    const versions = change.base.split(",");
    return (
      (isUUID(change.member) || team.some((m) => m.id === change.member)) &&
      versions.length === Object.keys(change.values).length &&
      versions.every((id) => id === "" || uuid(id))
    );
  }
  if (change.action === "partySize") return validResize(change);
  if (change.action === "removeMany") {
    const { members, boxId, base } = change;
    return Array.isArray(members) && members.length > 0 && members.length <= maxRoster &&
      members.every(memberId) && new Set(members).size === members.length &&
      (boxId === undefined || boxId === "0" || isUUID(boxId)) && typeof base === "string";
  }
  if (change.action === "update") return validUpdate(change);
  if (change.action === "duplicate") return isUUID(change.id) && memberId(change.member);
  if (change.action === "remove" || change.action === "order") {
    if ("deathId" in change)
      return change.action === "order" && !("member" in change || "boxId" in change) &&
        isUUID(change.deathId) && (change.base === "" || isUUID(change.base)) &&
        (change.before === null || isUUID(change.before));
    if (!(change.base === "" || uuid(change.base)) || "member" in change === "boxId" in change)
      return false;
    const known = "member" in change ? memberId : isUUID;
    if (!known("member" in change ? change.member : change.boxId)) return false;
    return change.action === "remove" || change.before === null || known(change.before);
  }
  if (change.action === "log")
    return (
      // A custom stop has to be checked against its run in canLog, after the run has been loaded.
      (change.gameVersion === undefined ? validSomewhere(change.entry)
        : (change.gameVersion === "" || uuid(change.gameVersion)) && validShape(change.entry)) &&
      change.entry.kind !== "death" && change.entry.id === change.id &&
      (change.name === undefined || (change.entry.kind === "catch" && validName(change.name))) &&
      (change.details === undefined || (change.entry.kind === "catch" && validCatchDetails(change.details)))
    );
  if (change.action === "add") {
    return (
      isUUID(change.id) &&
      validName(change.species) &&
      (change.level === undefined || isLevel(change.level)) &&
      (change.name === undefined || validName(change.name)) &&
      (change.details === undefined || (validDetails(change.details) && !change.details.linkedId)) &&
      (change.destination === "party" || change.destination === "0" || isUUID(change.destination))
    );
  }
  if (change.action === "box") {
    if (
      change.assign !== undefined &&
      (!change.assign ||
        change.boxId !== undefined ||
        typeof change.assign.member !== "string" ||
        !(change.assign.base === "" || uuid(change.assign.base)))
    )
      return false;
    if (change.style !== undefined && !validStyle(change.style)) return false;
    if (!validBoxName(change.name) || !isUUID(change.id)) return false;
    if (change.boxId === undefined) return change.base === "";
    return (
      (change.boxId === "0" || isUUID(change.boxId)) && (change.base === "" || uuid(change.base))
    );
  }
  if (change.action === "trainer")
    return validTrainerField(change.key, change.value) && (change.base === "" || uuid(change.base));
  if (change.action === "rules")
    return validRules(change.rules) && (change.base === "" || uuid(change.base));
  if (change.action === "style") return validThemePatch(change.style);
  if (change.action === "game")
    return isGame(change.game) && (change.base === "" || uuid(change.base));
  if (change.action === "rename")
    return validTitle(change.title) && (change.base === "" || uuid(change.base));
  return change.action === "delete" || change.action === "restore";
}

// A copy freezes exactly what was visible, including local changes waiting to sync.
// Historical copies predate explicit member IDs. All copies start with fresh field versions.
export function createRun(change: Create): Run {
  const run = initial();
  run.id = change.id;
  if (change.partySize && change.partySize !== partySize) run.partySize = change.partySize;
  run.title = change.title;
  run.game = change.game ?? "red";
  if (change.strict) run.strict = true;
  if (change.customGame) run.customGame = structuredClone(change.customGame);
  if (change.trainer) run.trainer = { ...change.trainer };
  if (change.rules) run.rules = structuredClone(change.rules);
  if (change.copy?.boxes)
    run.boxes = change.copy.boxes.map(({ id, name, style }) => ({
      id,
      name,
      ...(style && { style }),
      version: "",
    }));
  if (change.copy) {
    if (change.copy.journal) run.journal = structuredClone(change.copy.journal);
    run.members = change.copy.members.map(
      ({ id, species, name, level, slot, box, details }, i) => ({
        id: id ?? team[i].id,
        species: species ?? team[i].species,
        name,
        level,
        slot,
        ...(box ? { box } : {}),
        ...(details ? { details: { ...details } } : {}),
        versions: { name: "", level: "", slot: "", species: "" },
      }),
    );
  } else {
    for (const member of run.members) {
      member.name = member.species;
      member.level = member.id === change.starter ? 5 : 1;
      member.slot = member.id === change.starter ? 1 : 0;
    }
  }
  run.activity = change.copy?.activity.map(({ id, text }) => ({ id, text })) ?? [];
  return run;
}

// A logged entry must fit its game when it's submitted. Replaying the log skips that check,
// so a later correction to the tables can't drop part of a run's history.
export function canLog(run: Run, entry: Entry) {
  return validEntry(entry, run) && canApply(run, entry);
}
function canApply(run: Run, entry: Entry) {
  const log = run.journal ?? [];
  if (
    run.deleted ||
    !isGuided(run) ||
    log.length >= maxEntries ||
    log.some((e) => e.id === entry.id)
  )
    return false;
  if (
    entry.kind === "catch" &&
    (run.members.length >= maxRoster || memberById(run, entry.id))
  )
    return false;
  if (completes(entry) || entry.kind === "skip") {
    const journey = journeyFor(run);
    const step = encounterStep(journey, entry);
    if (log.some((e) => completes(e) && (e.step === entry.step || encounterStep(journey, e) === step))) return false;
  }
  if (entry.deaths?.length) {
    if (!entry.deaths.every((id) => memberById(run, id)?.slot)) return false;
    if (run.boxes.length >= maxBoxes && !run.boxes.some(isDead)) return false;
  }
  return true;
}

export function conflicts(run: Run, change: Change) {
  if (strictIssue(run, change)) return true;
  if ("action" in change) {
    if (change.action === "moves") {
      const member = memberById(run, change.member);
      return !member || moveBase(member, change.values) !== change.base;
    }
    if (change.action === "reverse") return !reversed(run, change.patch);
    if (change.action === "log")
      return change.gameVersion !== (run.customGame?.definition ? run.gameVersion : undefined) || !canLog(run, change.entry);
    if (change.action === "box") {
      if (
        change.assign &&
        memberById(run, change.assign.member)?.versions.slot !== change.assign.base
      )
        return true;
      if (change.boxId === undefined)
        return run.boxes.length >= maxBoxes || run.boxes.some((b) => b.id === change.id);
      return run.boxes.find((b) => b.id === change.boxId)?.version !== change.base;
    }
    if (change.action === "partySize") return !canResize(run, change);
    if (change.action === "removeMany") return !canRemoveMany(run, change);
    if (change.action === "update") return updateConflicts(run, change);
    if (change.action === "duplicate")
      return run.members.length >= maxRoster || !memberById(run, change.member) || !!memberById(run, change.id);
    if (change.action === "remove" || change.action === "order") {
      if (run.deleted) return true;
      if (change.action === "order") {
        if (!canOrder(run, change)) return true;
        if ("deathId" in change) return false;
      }
      return "member" in change
        ? memberById(run, change.member)?.versions.slot !== change.base
        : run.boxes.find((b) => b.id === change.boxId)?.version !== change.base;
    }
    if (change.action === "trainer") return (run.trainerVersions?.[change.key] ?? "") !== change.base;
    if (change.action === "rules") return (run.rulesVersion ?? "") !== change.base;
    if (change.action === "game") return run.gameVersion !== change.base;
    return change.action === "rename" && run.titleVersion !== change.base;
  }
  const member = memberById(run, change.member);
  return !member || (member.versions[change.field] ?? "") !== change.base || occupied(run, change);
}

// The editor's optimistic view and the store's next revision must both leave
// the confirmed run untouched. Keep the same write set during log replay.
export function changedRun(current: Run, change: Change): Run {
  const run = { ...current };
  function copyMember(id: string) {
    const index = memberPosition(current.members, id);
    if (index < 0) return false;
    if (run.members === current.members) run.members = copyInOrder(current.members);
    run.members[index] = structuredClone(current.members[index]);
    return true;
  }
  if (!("action" in change) || change.action === "moves") {
    if (!copyMember(change.member)) return run;
    run.activity = current.activity.slice();
    if ("field" in change && change.field === "cause" && current.journal)
      run.journal = structuredClone(current.journal);
  } else if (change.action === "reverse") {
    return reversed(current, change.patch) ?? run;
  } else if (change.action === "partySize") {
    return resized(current, change);
  } else if (change.action === "removeMany") {
    return removeMany(current, change);
  } else if (change.action === "update") {
    return applyUpdate(current, change);
  } else if (change.action === "add" || change.action === "duplicate") {
    run.members = current.members.slice();
    run.activity = current.activity.slice();
  } else if (change.action === "remove" || change.action === "order") {
    // Both build new lists and copy the rows they change.
    run.activity = current.activity.slice();
  } else if (change.action === "trainer") {
    if (current.trainer) run.trainer = { ...current.trainer };
    if (current.trainerVersions) run.trainerVersions = { ...current.trainerVersions };
  } else if (change.action === "box") {
    run.boxes = current.boxes.map((b) => (b.id === change.boxId ? { ...b } : b));
    if (change.assign) {
      copyMember(change.assign.member);
      run.activity = current.activity.slice();
    }
  } else if (change.action === "log") {
    if (current.journal) run.journal = current.journal.slice();
    if (change.entry.kind === "catch") run.members = current.members.slice();
    if (change.entry.deaths?.length) {
      run.boxes = current.boxes.slice();
      for (const id of change.entry.deaths) copyMember(id);
    }
  }
  applyChange(run, change);
  return run;
}

function applyChange(run: Run, change: Exclude<Change, Reverse | Resize | Update | RemoveMany>) {
  if (!("action" in change)) return apply(run, change);
  if (change.action === "moves") {
    for (const field of Object.keys(change.values) as (keyof MoveValues)[])
      apply(run, {
        id: change.id,
        runId: change.runId,
        member: change.member,
        field,
        value: change.values[field]!,
        base: change.base,
      });
    return;
  }
  if (change.action === "log") {
    const e = change.entry;
    if (!canApply(run, e)) return;
    if (e.kind === "catch") {
      const { species, form } = splitForm(e.species!);
      run.members.push({
        id: e.id,
        species,
        name: change.name ?? species,
        level: e.level!,
        slot: openPartySlot(run.members, run.partySize),
        ...((form || change.details) && { details: { ...change.details, ...(form && { form }) } }),
        versions: { name: "", species: "", level: "", slot: "" },
      });
    }
    if (e.deaths?.length) {
      let dead = run.boxes.find(isDead);
      if (!dead) {
        dead = { id: e.id, name: "Dead", version: "" };
        run.boxes.push(dead);
      }
      for (const id of e.deaths) {
        const member = memberById(run, id)!;
        member.slot = 0;
        if (dead.id === "0") delete member.box;
        else member.box = dead.id;
        member.versions.slot = e.id;
        member.versions.cause = e.id;
      }
    }
    (run.journal ??= []).push(structuredClone(e));
    return;
  }
  if (change.action === "remove") return remove(run, change);
  if (change.action === "order") return order(run, change);
  if (change.action === "duplicate") return duplicate(run, change.member, change.id);
  if (change.action === "add") {
    if (memberById(run, change.id)) return;
    const { id, species, destination } = change;
    // A concurrent addition can claim the last party slot. Keep both catches.
    const slot = destination === "party" ? openPartySlot(run.members, run.partySize) : 0;
    const box = run.boxes.find((b) => b.id === destination)?.id ?? "0";
    run.members.push({
      id,
      species,
      name: change.name ?? species,
      level: change.level ?? 1,
      slot,
      ...(box !== "0" ? { box } : {}),
      ...(change.details && Object.keys(change.details).length && { details: { ...change.details } }),
      versions: { name: "", level: "", slot: "", species: "" },
    });
    record(run, id, species + " → " + place(run, slot || box));
  } else if (change.action === "box") {
    const box = run.boxes.find((b) => b.id === (change.boxId ?? change.id));
    if (change.boxId === undefined) {
      // An unacknowledged creation can already be present after reconnecting.
      if (!box && run.boxes.length < maxBoxes) {
        run.boxes.push({
          id: change.id,
          name: change.name,
          ...(change.style && { style: change.style }),
          version: "",
        });
        if (change.assign && memberById(run, change.assign.member))
          apply(run, {
            ...change.assign,
            id: change.id,
            runId: run.id,
            field: "slot",
            value: change.id,
          });
      }
    } else if (box) {
      box.name = change.name;
      if (change.style) box.style = change.style;
      box.version = change.id;
    }
  } else if (change.action === "trainer") {
    const trainer = (run.trainer ??= {});
    if (change.value) trainer[change.key] = change.value;
    else delete trainer[change.key];
    if (!Object.keys(trainer).length) delete run.trainer;
    (run.trainerVersions ??= {})[change.key] = change.id;
  } else if (change.action === "rules") {
    run.rules = structuredClone(change.rules);
    run.rulesVersion = change.id;
  } else if (change.action === "style") {
    run.style = { ...(run.style ?? classic), ...structuredClone(change.style) };
    run.styleVersion = change.id;
  } else if (change.action === "game") {
    if (!run.titleVersion && run.title === gameTitle(run.game, run.customGame))
      run.title = gameTitle(change.game, change.customGame);
    if (change.customGame) run.customGame = structuredClone(change.customGame);
    else delete run.customGame;
    run.game = change.game;
    if (change.strict) run.strict = true;
    else delete run.strict;
    run.gameVersion = change.id;
  } else if (change.action === "rename") {
    run.title = change.title;
    run.titleVersion = change.id;
  } else if (change.action !== "create") run.deleted = change.action === "delete";
}
