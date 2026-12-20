import { displayMember, hpDV, schemaFor, strictIssue } from "./game-schema.ts";
import { streamPanel } from "./stream-panel.ts";
import { editorApi } from "./editor-api.ts";
import { editHistory } from "./edit-history.ts";
import { moveBase, moveList } from "./moves.ts";
import { boxDescription } from "./box.ts";
import { redGuide } from "./red/guide.ts";
import "./ui/tooltip.ts";
import { pokemonSuggestions } from "./pokemon-suggestions.ts";
import { pokemonDetails } from "./pokemon-details.ts";
import { labels, isDetail } from "./profile.ts";
import { maxLevel, maxName, memberLabel } from "./utils/pokemon.ts";
import { sidebar } from "./sidebar.ts";
import { addPokemon } from "./add-pokemon.ts";
import { artFor } from "./appearance.ts";
import { memberPosition } from "./positions.ts";
import { locations } from "./locations.ts";
import { themeSettings } from "./ui/theme.ts";
import { moveName } from "./move-catalog.ts";
import { describeGame, rosterGen } from "./games.ts";
import { trainerFields } from "./trainer.ts";
import { describeRules } from "./rulesets.ts";
import { gamePanel } from "./game-panel.ts";
import { manager } from "./manager.ts";
import credits from "../reference/credits.json";
import { releases } from "./releases.ts";
import { navigation } from "./navigation.ts";
import { session, type View } from "./sync.ts";
import { maxCause } from "./red/journey.ts";
import {
  canRecordCause,
  fieldValue,
  locationOf,
  place,
  occupied,
  valid,
  type Field,
  type Member,
} from "./run.ts";
import { stylePanel } from "./themes/panel.ts";
import { preview, downloadPortrait } from "./result.ts";

const find = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const name = find<HTMLInputElement>("#name");
const level = find<HTMLInputElement>("#level");
const status = find("#status");
const panels = { details: sidebar("details"), timeline: sidebar("timeline") };
const viewport = navigation(find("#viewport"));
const edits = editHistory(() => client);
const style = stylePanel(preview(find("#stage"), viewport.size), edits.local);

const appearance = themeSettings(find<HTMLDialogElement>("#settings"));
for (const id of ["settings", "credits"]) {
  find("#open-" + id).onclick = () => {
    find("#menu").hidePopover();
    find("#menu-button").focus();
    find<HTMLDialogElement>("#" + id).showModal();
  };
}

const contributors = find<HTMLDetailsElement>("#credits details");
contributors.ontoggle = () => {
  const list = find("#credits ul");
  if (!contributors.open || list.childElementCount) return;
  for (const { name, role, link } of [...credits.dev, ...credits.art]) {
    const item = document.createElement("li");
    if (link.startsWith("https://")) {
      const artist = document.createElement("a");
      artist.href = link;
      artist.target = "_blank";
      artist.rel = "noopener noreferrer";
      artist.textContent = name;
      item.append(artist);
    } else item.append(name);
    item.append(" · " + role);
    list.append(item);
  }
};
find<HTMLDialogElement>("#credits").onclose = () => {
  contributors.open = false;
  find("#credits > div").scrollTop = 0;
};

const version = find("#version");
const releaseDialog = find<HTMLDialogElement>("#releases");
const releaseList = find("#releases nav");
const releaseButtons = releases.map(({ version }, index) => {
  const button = document.createElement("button");
  button.textContent = "v" + version;
  button.onclick = () => selectRelease(index);
  releaseList.append(button);
  return button;
});

function selectRelease(index: number) {
  releaseButtons.forEach((button, i) => {
    button.ariaCurrent = i === index ? "true" : null;
  });
  find("#releases article h2").textContent = releaseButtons[index].textContent;
  const list = find("#releases ul");
  list.replaceChildren(
    ...releases[index].notes.map((note) => {
      const item = document.createElement("li");
      item.textContent = note;
      return item;
    }),
  );
  list.scrollTop = 0;
}

version.textContent = releaseButtons[0].textContent;
version.ariaLabel = version.textContent;
version.dataset.short = "β" + releases[0].version.split(".").at(-1);
version.onclick = () => {
  selectRelease(0);
  releaseDialog.showModal();
  releaseList.scrollTop = 0;
};

const download = find<HTMLButtonElement>("#download");
download.onclick = async () => {
  const error = find("#export-error");
  error.hidden = true;
  download.disabled = true;
  try {
    await downloadPortrait(view.run, style.current);
  } catch {
    error.hidden = false;
  } finally {
    download.disabled = false;
  }
};

let selected = 0;
let selectedId = "";
let view: View;
let client: Awaited<ReturnType<typeof session>>;
const cause = find<HTMLInputElement>("#cause");
cause.maxLength = maxCause;
name.maxLength = maxName;
level.max = String(maxLevel);
const profile = pokemonDetails(() => client, (value) => update("gender", value));
const fields = new Map<Field, HTMLInputElement | HTMLTextAreaElement>(profile.controls);
fields.set("name", name);
fields.set("level", level);
fields.set("cause", cause);
pokemonSuggestions(fields, () => ({ run: view.run, member: view.run.members[selected] }));
const buttons: HTMLButtonElement[] = [];
const picker = locations(buttons, () => client);
const editor = gamePanel(() => client);
const showGuide = redGuide(() => client, selectMember);
const showAdd = addPokemon(
  () => view.run,
  () => view.run.members[selected],
  (species) => update("species", species),
  (species, destination) => {
    const id = crypto.randomUUID();
    if (!client.change({ action: "add", id, runId: view.run.id, species, destination }))
      return false;
    selectMember(id);
    buttons[selected].scrollIntoView({ block: "nearest" });
    return true;
  },
);

function selectMember(id: string) {
  editor.roster();
  selectedId = id;
  display(view);
}

function rosterButton(id: string, species: string) {
  const button = document.createElement("button");
  button.dataset.member = id;
  const image = new Image();
  image.alt = species;
  const speciesCell = document.createElement("span");
  speciesCell.ariaHidden = "true";
  speciesCell.dataset.value = species;
  button.append(image, speciesCell);
  button.dataset.species = species;
  button.onclick = () => selectMember(id);
  return button;
}

function refreshButton(i: number, member: Member) {
  const { id, species } = member;
  if (buttons[i]?.dataset.member !== id || buttons[i].dataset.species !== species)
    buttons[i] = rosterButton(id, species);
  const button = buttons[i];
  const image = button.querySelector("img")!;
  const src = artFor(species, member.details).icon;
  if (image.getAttribute("src") !== src) image.src = src;
  const label = memberLabel(member);
  if (button.dataset.tooltip !== label) {
    button.dataset.tooltip = label;
    button.dataset.label = member.name;
    button.dataset.level = "Lv. " + member.level;
  }
}

let keepConflict: (() => void) | undefined;
const changes = new EventTarget();
function display(next: View) {
  const previous = view?.run;
  const oldSelection = selected;
  if (previous?.id !== next.run.id) {
    selectedId = next.run.members.find((m) => m.slot === 1)?.id ?? next.run.members[0]?.id ?? "";
    if (view) find("#zoom-reset").click();
  }
  view = next;
  selected = Math.max(0, memberPosition(view.run.members, selectedId));
  buttons.length = view.run.members.length;
  let locationsChanged = previous?.members.length !== buttons.length;
  let namesChanged = locationsChanged;
  // changedRun copies only edited members. Unchanged rows need no DOM reads,
  // even on a transition from optimistic to locally saved to confirmed.
  for (let i = 0; i < buttons.length; i++) {
    const member = view.run.members[i];
    const old = previous?.members[i];
    if (member !== old || previous?.strict !== view.run.strict) {
      namesChanged ||= old?.id !== member.id || old.name !== member.name;
      locationsChanged ||=
        old?.id !== member.id ||
        old.species !== member.species ||
        old.slot !== member.slot ||
        old.box !== member.box;
      refreshButton(i, displayMember(view.run, member));
    } else if (selected === oldSelection || (i !== oldSelection && i !== selected)) continue;
    const pressed = String(i === selected);
    if (buttons[i].ariaPressed !== pressed) buttons[i].ariaPressed = pressed;
  }
  editor.show(view.run);
  showGuide(view.run, namesChanged);
  showAdd(view.run);
  const member = view.run.members[selected];
  status.textContent = view.status;
  status.dataset.state = view.status;
  find("main").inert = view.status === "Save failed";
  find("#retry").hidden = view.status !== "Save failed";
  find("#presence").hidden = !view.count;
  find("#count").textContent = String(view.count);
  find("#member-form").toggleAttribute("hidden", !member);
  find("#species").hidden = !member;
  if (member?.id !== previous?.members[oldSelection]?.id || previous?.strict !== view.run.strict)
    find("#strict-error").hidden = true;
  if (member) {
    find("#species").textContent = member.species;
    find("#cause-field").hidden = !canRecordCause(view.run, member);
    const schema = schemaFor(view.run);
    level.max = String(schema?.maxLevel ?? maxLevel);
    profile.show(view.run, member);
    for (const [key, input] of fields) {
      const value = schema && key === "HP IV"
        ? hpDV(member.details ?? {})
        : String(fieldValue(view.run, member, key));
      if (input instanceof HTMLInputElement && input.type === "checkbox")
        input.checked = value === "1";
      else if (document.activeElement !== input && input.value !== value) input.value = value;
    }

    find<HTMLButtonElement>("#down").disabled = member.level <= 1;
    find<HTMLButtonElement>("#up").disabled = member.level >= Number(level.max);
  }
  picker.show(view.run, member, locationsChanged);
  const entries = view.run.activity.map((change) => change.text);
  if (entries.length < 12) entries.push("Run started");
  find("ol").replaceChildren(
    ...entries.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
  const edit = view.conflict;
  const newConflict = edit && find("#conflict").hidden;
  if (newConflict) panels.details.collapse(false);
  keepConflict = undefined;
  find("#conflict").hidden = !edit;
  find("#mine").textContent = "Use mine";
  const issue = edit && strictIssue(view.confirmed, edit);
  if (issue) {
    find("#conflict p").textContent = "Strict mode · " + issue;
    find("#mine").hidden = true;
  } else if (
    edit &&
    (("action" in edit && edit.action === "reverse") ||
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
    keepConflict = () => client.resolve(view.run.id, edit.id, true, "");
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
        client.resolve(view.run.id, edit.id, true, moveBase(current, edit.values));
  } else if (edit && "action" in edit && edit.action === "box") {
    const box = view.confirmed.boxes.find((b) => b.id === edit.boxId);
    find("#conflict p").textContent = box
      ? "Box · Shared: " + boxDescription(box) + ". Yours: " + boxDescription(edit) + "."
      : "Could not save box “" + edit.name + "”.";
    find("#mine").hidden = !box;
    keepConflict = () => client.resolve(view.run.id, edit.id, true, box!.version);
  } else if (edit && "action" in edit && edit.action === "trainer") {
    const shared = view.confirmed.trainer?.[edit.key] ?? "Empty";
    find("#conflict p").textContent =
      trainerFields[edit.key][0] + " · Shared: " + shared + "\nYours: " + (edit.value || "Empty");
    find("#mine").hidden = false;
    keepConflict = () =>
      client.resolve(view.run.id, edit.id, true, view.confirmed.trainerVersions?.[edit.key] ?? "");
  } else if (edit && "action" in edit && edit.action === "rules") {
    find("#conflict p").textContent =
      "Rules · Shared: " +
      describeRules(view.confirmed.rules) +
      "\nYours: " +
      describeRules(edit.rules);
    find("#mine").hidden = false;
    keepConflict = () =>
      client.resolve(view.run.id, edit.id, true, view.confirmed.rulesVersion ?? "");
  } else if (edit && "action" in edit && edit.action === "game") {
    find("#conflict p").textContent =
      "Game Version · Shared: " +
      describeGame(view.confirmed) + (view.confirmed.strict ? " (Strict)" : "") +
      ". Yours: " +
      describeGame(edit) + (edit.strict ? " (Strict)" : "") +
      ".";
    find("#mine").hidden = false;
    keepConflict = () =>
      client.resolve(view.run.id, edit.id, true, view.confirmed.gameVersion);
  } else if (edit && "action" in edit && edit.action === "rename") {
    find("#conflict p").textContent =
      "Title · Shared: " + view.confirmed.title + ". Yours: " + edit.title + ".";
    find("#mine").hidden = false;
    keepConflict = () =>
      client.resolve(view.run.id, edit.id, true, view.confirmed.titleVersion);
  } else if (edit && !("action" in edit)) {
    const current = view.confirmed.members.find((m) => m.id === edit.member)!;
    const label = (v: string | number) =>
      edit.field === "slot" ? place(view.confirmed, v) : String(v);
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
      client.resolve(view.run.id, edit.id, true, current.versions[edit.field] ?? "");
  }
  if (edit) {
    if (find("#mine").hidden) keepConflict = undefined;
    find("#mine").onclick = keepConflict ?? null;
    find("#theirs").onclick = () => client.resolve(view.run.id, edit.id, false, "");
  }
  if (newConflict) find("#conflict").scrollIntoView({ block: "nearest" });
  style.show(view.run);
  edits.show(view);
  queueMicrotask(() => changes.dispatchEvent(new Event("change")));
}
function update(field: Field, value: string | number, base?: string) {
  if (!client) return;
  const member = view.run.members[selected];
  const edit = {
    id: crypto.randomUUID(),
    runId: view.run.id,
    member: member.id,
    field,
    value,
    base: base ?? member.versions[field] ?? "",
  };
  const issue = strictIssue(view.run, edit);
  const message = find("#strict-error");
  message.hidden = !issue;
  message.textContent = issue ?? "";
  if (!issue && valid(edit) && fieldValue(view.run, member, field) !== value && !occupied(view.run, edit))
    client.change(edit);
  else display(view);
}
for (const [key, input] of fields) {
  if (input instanceof HTMLInputElement && input.type === "checkbox") {
    input.onchange = () => update(key, input.checked ? "1" : "");
    continue;
  }
  let base = "",
    original = "",
    owner = "",
    runId = "";
  input.onfocus = () => {
    if (!view) return;
    const member = view.run.members[selected];
    owner = member.id;
    runId = view.run.id;
    base = member.versions[key] ?? "";
    original = input.value;
  };
  input.onkeydown = (event: KeyboardEvent) => {
    if (event.isComposing || event.defaultPrevented) return;
    if (event.key === "Escape") input.value = original;
    if (
      event.key === "Escape" ||
      (event.key === "Enter" && !(input instanceof HTMLTextAreaElement))
    ) {
      event.preventDefault();
      input.blur();
    }
  };
  input.onblur = () => {
    if (
      !view ||
      view.run.deleted ||
      runId !== view.run.id ||
      owner !== view.run.members[selected]?.id
    )
      return;
    if (input.value === original) display(view);
    else update(key, key === "level" ? level.valueAsNumber : input.value.trim(), base);
  };
}
find("#member-form").onsubmit = (e) => e.preventDefault();
find("#up").onclick = () => update("level", view.run.members[selected].level + 1);
find("#down").onclick = () => update("level", view.run.members[selected].level - 1);
find("#retry").onclick = () => (client ? client.retry() : location.reload());
find("main").inert = true;
const library = manager(() => client, display, edits.local);
function waitingForStorage() {
  status.textContent = "Close older v2 tabs";
  find("#retry").hidden = false;
}
// A request queued behind an already blocked upgrade gets no blocked event.
const startupTimer = window.setTimeout(waitingForStorage, 3000);
session(library.refresh, edits.record, waitingForStorage)
  .then((value) => {
    clearTimeout(startupTimer);
    client = value;
    window.nuzlocke = {
      v1: editorApi({
        library, style, viewport, panels, picker, appearance, edits, client, changes,
        current: () => view,
        keep: () => keepConflict,
      }),
    };
    streamPanel(() => view, style, changes);
    find<HTMLButtonElement>("#open-stream").disabled = false;
    window.dispatchEvent(new Event("nuzlocke:ready"));
    find("main").inert = false;
  })
  .catch(() => {
    clearTimeout(startupTimer);
    status.textContent = "Storage unavailable";
    find("#retry").hidden = false;
  });
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/offline.js").catch(() => {
    status.dataset.tooltip = status.ariaDescription = "Offline reload unavailable";
  });
}
