import { find } from "./editor-dom.ts";
import { isHiddenStat, showHiddenStats } from "./hidden-stats.ts";
import { moveBase, moveList } from "./moves.ts";
import { boxDescription } from "./box.ts";
import { canOrder } from "./roster-actions.ts";
import { labels, isDetail } from "./profile.ts";
import { moveName } from "./move-catalog.ts";
import { describeGame, rosterGen } from "./games.ts";
import { trainerFields } from "./trainer.ts";
import { describeRules } from "./rulesets.ts";
import { fieldValue, locationOf, occupied, place } from "./run.ts";
import { strictIssue } from "./game-schema.ts";
import type { Client, View } from "./sync.ts";

export function showConflict(view: View, client: () => Client, reveal: () => void) {
  let keepConflict: (() => void) | undefined;
  const edit = view.conflict;
  const newConflict = edit && find("#conflict").hidden;
  if (newConflict) reveal();
  find("#conflict").hidden = !edit;
  find("#mine").textContent = "Use mine";
  const issue = edit && strictIssue(view.confirmed, edit);
  if (issue) {
    find("#conflict p").textContent = "Strict mode · " + issue;
    find("#mine").hidden = true;
  } else if (
    edit &&
    (("action" in edit && (edit.action === "reverse" || edit.action === "partySize" || edit.action === "removeMany" || edit.action === "update")) ||
      (!("action" in edit) && !view.confirmed.members.some((m) => m.id === edit.member)))
  ) {
    find("#conflict p").textContent = "The shared run changed. This edit can no longer be applied.";
    find("#mine").hidden = true;
  } else if (edit && "action" in edit && edit.action === "log") {
    const catchEntry = edit.entry.kind === "catch";
    find("#conflict p").textContent =
      edit.entry.step +
      " changed. " +
      (catchEntry
        ? "Keep " + edit.entry.species + " as an extra catch or discard it and its edits."
        : "Review the shared timeline before logging again.");
    find("#mine").hidden = !catchEntry;
    find("#mine").textContent = "Keep in box";
    keepConflict = () => client().resolve(view.run.id, edit.id, true, "");
  } else if (edit && "action" in edit && edit.action === "moves") {
    const current = view.confirmed.members.find((m) => m.id === edit.member);
    const label = (raw: string) => moveName(raw, rosterGen(view.run));
    const shared = moveList(current?.details).map(label).join(", ") || "None";
    const mine =
      moveList({ ...current?.details, ...edit.values })
        .map(label)
        .join(", ") || "None";
    find("#conflict p").textContent = current
      ? current.species + " · Moves · Shared: " + shared + ". Yours: " + mine + "."
      : "This Pokémon is no longer available.";
    find("#mine").hidden = !current;
    if (current)
      keepConflict = () =>
        client().resolve(view.run.id, edit.id, true, moveBase(current, edit.values));
  } else if (edit && "action" in edit && edit.action === "box") {
    const box = view.confirmed.boxes.find((b) => b.id === edit.boxId);
    find("#conflict p").textContent = box
      ? "Box · Shared: " + boxDescription(box) + ". Yours: " + boxDescription(edit) + "."
      : "Could not save box “" + edit.name + "”.";
    find("#mine").hidden = !box;
    keepConflict = () => client().resolve(view.run.id, edit.id, true, box!.version);
  } else if (edit && "action" in edit && edit.action === "duplicate") {
    find("#conflict p").textContent = "This Pokémon can’t be copied. It’s gone, or the roster is full.";
    find("#mine").hidden = true;
  } else if (edit && "action" in edit && edit.action === "order" && "deathId" in edit) {
    find("#conflict p").textContent = "The shared timeline changed. Check the order before moving this death again.";
    find("#mine").hidden = true;
  } else if (edit && "action" in edit && (edit.action === "remove" || edit.action === "order")) {
    const { confirmed } = view;
    const row =
      "member" in edit
        ? confirmed.members.find((m) => m.id === edit.member)
        : confirmed.boxes.find((b) => b.id === edit.boxId);
    const base = row && ("species" in row ? row.versions.slot : row.version);
    find("#conflict p").textContent = !row
      ? "The shared run changed. This edit can no longer be applied."
      : row.name + " moved or changed. " + (edit.action === "remove" ? "Delete it anyway?" : "Move it anyway?");
    // A new place next to something that has gone can't be reached.
    find("#mine").hidden = base === undefined || (edit.action === "order" && !canOrder(confirmed, edit));
    find("#mine").textContent = edit.action === "remove" ? "Delete" : "Move";
    keepConflict = () => client().resolve(view.run.id, edit.id, true, base!);
  } else if (edit && "action" in edit && edit.action === "trainer") {
    // Pictures are too long to read, so they're counted.
    const show = (value = "") => (edit.key === "pictures" && value ? String(value.split("\n").length) : value || "Empty");
    const shared = show(view.confirmed.trainer?.[edit.key]);
    find("#conflict p").textContent =
      trainerFields[edit.key][0] + " · Shared: " + shared + "\nYours: " + show(edit.value);
    find("#mine").hidden = false;
    keepConflict = () =>
      client().resolve(view.run.id, edit.id, true, view.confirmed.trainerVersions?.[edit.key] ?? "");
  } else if (edit && "action" in edit && edit.action === "rules") {
    find("#conflict p").textContent =
      "Rules · Shared: " +
      describeRules(view.confirmed.rules) +
      "\nYours: " +
      describeRules(edit.rules);
    find("#mine").hidden = false;
    keepConflict = () =>
      client().resolve(view.run.id, edit.id, true, view.confirmed.rulesVersion ?? "");
  } else if (edit && "action" in edit && edit.action === "game") {
    find("#conflict p").textContent =
      "Game Version · Shared: " +
      describeGame(view.confirmed) + (view.confirmed.strict ? " (Strict)" : "") +
      ". Yours: " +
      describeGame(edit) + (edit.strict ? " (Strict)" : "") +
      ".";
    find("#mine").hidden = false;
    keepConflict = () =>
      client().resolve(view.run.id, edit.id, true, view.confirmed.gameVersion);
  } else if (edit && "action" in edit && edit.action === "rename") {
    find("#conflict p").textContent =
      "Title · Shared: " + view.confirmed.title + ". Yours: " + edit.title + ".";
    find("#mine").hidden = false;
    keepConflict = () =>
      client().resolve(view.run.id, edit.id, true, view.confirmed.titleVersion);
  } else if (edit && !("action" in edit)) {
    const current = view.confirmed.members.find((m) => m.id === edit.member)!;
    const label = (v: string | number) =>
      edit.field === "slot" ? place(view.confirmed, v) : !showHiddenStats() && isHiddenStat(edit.field) ? "Hidden" : String(v);
    const taken = occupied(view.confirmed, edit);
    find("#conflict p").textContent =
      current.species +
      " · " +
      (edit.field === "slot"
        ? "Location"
        : edit.field === "cause"
          ? "Cause of death"
          : isDetail(edit.field)
            ? labels[edit.field]
            : edit.field) +
      ". Shared: " +
      label(
        edit.field === "slot"
          ? locationOf(current)
          : fieldValue(view.confirmed, current, edit.field),
      ) +
      ". Yours: " +
      label(edit.value) +
      (taken ? " (occupied)." : ".");
    find("#mine").hidden = taken;
    keepConflict = () =>
      client().resolve(view.run.id, edit.id, true, current.versions[edit.field] ?? "");
  }
  if (edit) {
    if (find("#mine").hidden) keepConflict = undefined;
    find("#mine").onclick = keepConflict ?? null;
    find("#theirs").onclick = () => client().resolve(view.run.id, edit.id, false, "");
  }
  if (newConflict) find("#conflict").scrollIntoView({ block: "nearest" });
  return keepConflict;
}
