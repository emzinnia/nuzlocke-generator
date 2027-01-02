import { learnDialog } from "./learn-dialog.ts";
import { areasDialog } from "./areas-dialog.ts";
import { checkpointDialog } from "./checkpoint-export.ts";
import { checkpointsDialog } from "./checkpoints-dialog.ts";
import { typesDialog } from "./types-dialog.ts";
import "./team-types.css";
import { showdownDialog } from "./showdown-dialog.ts";
import { rosterGroups } from "./spreadsheet.ts";
import { find } from "./editor-dom.ts";
import { rosterController } from "./roster-controller.ts";
import { editorDialogs } from "./editor-dialogs.ts";
import { initHiddenStats, statsVisibility, visibleMember } from "./hidden-stats.ts";
import { showConflict } from "./conflict-panel.ts";
import { derived, schemaFor, strictIssue } from "./game-schema.ts";
import { streamPanel } from "./stream-panel.ts";
import { streamWindow } from "./stream-window.ts";
import { eventPanel } from "./tracking/event-panel.ts";
import { gameProfiles } from "./game-profiles/panel.ts";
import { gameTracker, type Tracker } from "./tracking/controller.ts";
import { trackingPanel } from "./tracking/panel.ts";
import { editorApi } from "./editor-api.ts";
import { editHistory } from "./edit-history.ts";
import { journeyGuide } from "./red/guide.ts";
import "./ui/tooltip.ts";
import { pokemonSuggestions } from "./pokemon-suggestions.ts";
import { pokemonDetails } from "./pokemon-details.ts";
import { maxLevel, maxName, maxRoster, openPartySlot } from "./utils/pokemon.ts";
import { sidebar } from "./sidebar.ts";
import { addPokemon } from "./add-pokemon.ts";
import { shortcuts } from "./shortcuts.ts";
import { themeSettings } from "./ui/theme.ts";
import { gamePanel } from "./game-panel.ts";
import { manager } from "./manager.ts";
import { navigation } from "./navigation.ts";
import { session, type Person, type Role, type Scope, type View } from "./sync.ts";
import { hosted, ownerKey } from "./owner-key.ts";
import { sharePanel } from "./share-panel.ts";
import { peoplePanel } from "./people.ts";
import { cursors } from "./cursors.ts";
import { backupPanel } from "./backup-panel.ts";
import { gameSaveArchive } from "./game-save-backups.ts";
import { isSoulLink, linkedSecret, soulSecret } from "./share-client.ts";
import { soulLink } from "./partner.ts";
import { joinPanel } from "./join-panel.ts";
import { memberById } from "./positions.ts";
import { fallen, partnerOf, withPartnerNames } from "./links.ts";
import { maxCause } from "./journey.ts";
import {
  canRecordCause,
  fieldValue,
  occupied,
  valid,
  type Field,
  locationOf,
} from "./run.ts";
import { stylePanel } from "./themes/panel.ts";
import { preview, downloadPortrait } from "./result.ts";

const name = find<HTMLInputElement>("#name");
const level = find<HTMLInputElement>("#level");
const status = find("#status");
const panels = { details: sidebar("details"), timeline: sidebar("timeline") };
const viewport = navigation(find("#viewport"), {
  over: async (point) => !!fromResult(await result.memberAt(point)),
  tap: async (point) => {
    const id = fromResult(await result.memberAt(point));
    if (id) showInEditor(id);
  },
});
const edits = editHistory(() => client);
const result = preview(find("#stage"), viewport.size, (face) => style.showFace(face));
const style = stylePanel((run, theme) => result.draw(run, theme, links.duo(run)), edits.local, () => client, result.flip);
find("#style-timeline").onclick = () => {
  panels.details.collapse(false);
  find("#style-tab").click();
  find("#details").scrollTop = 0;
  find("#style-tab").focus({ preventScroll: true });
  find("#style-face").scrollIntoView({ block: "nearest" });
};

const appearance = themeSettings(find<HTMLDialogElement>("#settings"));
initHiddenStats();
editorDialogs();

const download = find<HTMLButtonElement>("#download");
download.onclick = async () => {
  const error = find("#export-error");
  error.hidden = true;
  download.disabled = true;
  try {
    await downloadPortrait(shown(), style.current, links.duo(view.run), result.face);
  } catch {
    error.hidden = false;
  } finally {
    download.disabled = false;
  }
};

// A /#share= link opens this page as a guest of one run.
const secret = linkedSecret();
// Pasting a Soul Link into an open tab only changes the hash, so start over with it.
window.addEventListener("hashchange", () => {
  if (isSoulLink() && soulSecret()) location.reload();
});
let role: Role | undefined;
if (secret) document.body.dataset.guest = "editor";
function joined(scope: Scope) {
  if (scope.role === "owner") return;
  role = scope.role;
  document.body.dataset.guest = role;
  if (view) display(view);
}

// Owners see everyone on this run, including other owner tabs. Guests see
// whoever the server lists for their run.
function present(people: Person[], runId: string) {
  return people.filter((p) => !p.run || p.run === runId);
}

let selected = 0;
let view: View;
let client: Awaited<ReturnType<typeof session>>;
let people: ReturnType<typeof peoplePanel> | undefined;
let pointers: ReturnType<typeof cursors> | undefined;
const cause = find<HTMLInputElement>("#cause");
cause.maxLength = maxCause;
name.maxLength = maxName;
level.max = String(maxLevel);
const learn = learnDialog(() => client);
const profile = pokemonDetails(() => client, (value) => update("gender", value));
const fields = new Map<Field, HTMLInputElement | HTMLTextAreaElement>(profile.controls);
fields.set("name", name);
fields.set("level", level);
fields.set("cause", cause);
const links = soulLink({
  current: () => view,
  client: () => client,
  own: (id) => library.views.get(id)?.run,
  identity: () => people?.identity,
  select: selectMember,
  viewing: () => !!secret,
  changed: () => view && display(view),
});
// The run as drawn, with each partner under their current nickname.
const shown = () => withPartnerNames(view.run, links.current?.run);
pokemonSuggestions(fields, () => ({
  run: view.run,
  member: view.run.members[selected],
  partner: links.current?.run,
}));
const roster = rosterController(() => client, selectMember);
const { picker } = roster;
const editor = gamePanel(() => client);
let tracker: Tracker | undefined;
const showGuide = journeyGuide(() => client, selectMember, (member) => {
  const other = links.current;
  const partner = links.of(view.run, member);
  if (!other || !partner || fallen(other.run, partner)) return;
  return { ...partner, owner: other.name };
}, (step) => links.area(view.run, step), () => tracker);
const showAdd = addPokemon(
  () => view.run,
  () => view.run.members[selected],
  (species) => update("species", species),
  (species, destination, profile) => {
    const id = crypto.randomUUID();
    if (!client.change({ action: "add", id, runId: view.run.id, species, destination, ...profile }))
      return false;
    selectMember(id);
    roster.reveal(id);
    return true;
  },
);

showdownDialog({
  run: () => view.run,
  add: ({ species, name, level, details }, destination) => {
    const id = crypto.randomUUID();
    return client.change({ action: "add", id, runId: view.run.id, species, name, level, details, destination }) ? id : undefined;
  },
  select: (id) => {
    selectMember(id);
    roster.reveal(id);
  },
});

const showAreas = areasDialog(() => client, selectMember, (step) => {
  panels.timeline.collapse(false);
  showGuide.visit(step);
});
const showCheckpoints = checkpointsDialog(() => client);
const showTypes = typesDialog(() => client);
let teamTypes: ReturnType<typeof import("./team-types-dialog.ts").teamTypesDialog> | undefined;
find("#picker").addEventListener("click", async (event) => {
  if (!(event.target as Element).closest("#team-types")) return;
  event.preventDefault();
  // The type charts and move data load the first time someone opens this.
  const [{ teamTypesDialog }, { loadEngine }] = await Promise.all([import("./team-types-dialog.ts"), import("./battle/engine.ts")]);
  await loadEngine(view.run.game);
  const dialog = find<HTMLDialogElement>("#team-types-dialog");
  if (dialog.open || view.run.deleted) return;
  teamTypes ??= teamTypesDialog(dialog, () => client);
  teamTypes.open(view.run);
});

function selectMember(id: string) {
  editor.roster();
  roster.select(id);
  display(view);
}

// A Pokémon clicked in the image. A Soul Link partner's leads to the one linked to it.
function fromResult(id?: string) {
  if (!view || !id || memberById(view.run, id)) return id;
  const other = links.current?.run;
  const theirs = other && memberById(other, id);
  return theirs && partnerOf(other, theirs, view.run)?.id;
}
function showInEditor(id: string) {
  panels.details.collapse(false);
  selectMember(id);
  roster.showInBoxes(id);
  // Keep the reader's place in the fields, so clicking through a team compares
  // the same ones. Scroll only when they're mostly out of sight.
  const form = find("#member-form");
  const [fields, panel] = [form, find("#details")].map((el) => el.getBoundingClientRect());
  const visible =
    Math.min(fields.bottom, panel.bottom, innerHeight) - Math.max(fields.top, panel.top, 0);
  if (visible < Math.min(200, fields.height)) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    form.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  }
}

let keepConflict: (() => void) | undefined;
const changes = new EventTarget();
statsVisibility.addEventListener("change", () => {
  if (view) display(view);
});
function display(next: View) {
  // The panels stay hidden until their first real render, so nothing jumps into place.
  document.body.removeAttribute("data-loading");
  const previous = view?.run;
  const oldSelection = selected;
  if (previous && previous.id !== next.run.id) find("#zoom-reset").click();
  view = next;
  const { namesChanged, locationsChanged, selected: index } = roster.show(view.run);
  selected = index;
  if (client) links.show(view.run.id);
  editor.show(view.run);
  showGuide(view.run, namesChanged);
  showAdd(view.run);
  const member = view.run.members[selected];
  learn.show(view.run, role === "viewer" ? undefined : member);
  const viewing = role === "viewer" && ["Synced", "Offline"].includes(view.status);
  status.textContent = viewing ? (view.status === "Synced" ? "View only" : "Offline · view only") : view.status;
  status.dataset.state = view.status;
  find("main").inert = view.status === "Save failed";
  find("#details").inert = role === "viewer";
  find("#retry").hidden = view.status !== "Save failed";
  const here = view.people.length ? present(view.people, view.run.id) : [];
  const count = view.people.length ? here.length : view.count;
  // Keep the space while offline, so the header doesn't shift on connect.
  find("#presence").toggleAttribute("data-empty", !count);
  people?.show(here);
  pointers?.people(here);
  find("#count").textContent = String(count);
  find("#member-form").toggleAttribute("hidden", !member);
  find("#species").hidden = !member;
  if (member?.id !== previous?.members[oldSelection]?.id || previous?.strict !== view.run.strict)
    find("#strict-error").hidden = true;
  if (member) {
    find("#species").textContent = member.species;
    // Causes belong to a recorded death, so there is nothing to edit before one.
    cause.disabled = !canRecordCause(view.run, member);
    cause.placeholder = cause.disabled ? "Available after a death" : "";
    const schema = schemaFor(view.run);
    level.max = String(schema?.maxLevel ?? maxLevel);
    const partner = links.of(view.run, member);
    profile.show(view.run, member, partner);
    const displayed = visibleMember(member);
    for (const [key, input] of fields) {
      const worked = schema && derived(schema, key, displayed.details);
      const value = worked !== undefined
        ? worked
        : key === "linkedTo" && partner
        ? partner.name
        : String(fieldValue(view.run, displayed, key));
      if (input instanceof HTMLInputElement && input.type === "checkbox")
        input.checked = value === "1";
      else if (document.activeElement !== input && input.value !== value) input.value = value;
    }

    find<HTMLButtonElement>("#copy-member").disabled = view.run.members.length >= maxRoster;
    if (member.id !== previous?.members[oldSelection]?.id) askRemoval(false);
    find<HTMLButtonElement>("#down").disabled = member.level <= 1;
    find<HTMLButtonElement>("#up").disabled = member.level >= Number(level.max);
  }
  picker.show(view.run, member, locationsChanged);
  roster.search(view.run);
  teamTypes?.show(view.run);
  showAreas(view.run);
  showCheckpoints(view.run);
  showTypes(view.run);
  links.paint(view.run, member);
  const entries = view.run.activity.map((change) => change.text);
  if (entries.length < 12) entries.push("Run started");
  find("ol").replaceChildren(
    ...entries.map((text) => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }),
  );
  keepConflict = showConflict(view, () => client, () => panels.details.collapse(false));
  find<HTMLOptionElement>("#soul-layout").disabled = !links.current;
  style.show(shown());
  edits.show(view);
  queueMicrotask(() => changes.dispatchEvent(new Event("change")));
}
function update(field: Field, value: string | number, base?: string) {
  if (!client) return;
  const member = view.run.members[selected];
  const link = field === "linkedTo" ? links.named(view.run, member, String(value)) : undefined;
  const edit = {
    id: crypto.randomUUID(),
    runId: view.run.id,
    member: member.id,
    field,
    value,
    base: base ?? member.versions[field] ?? "",
    ...(link && { link }),
  };
  const issue = strictIssue(view.run, edit);
  const message = find("#strict-error");
  message.hidden = !issue;
  message.textContent = issue ?? "";
  // Clearing a link made by area has nothing to erase, but still records the choice.
  const unlink = field === "linkedTo" && !value && !!links.of(view.run, member);
  const same =
    !unlink &&
    fieldValue(view.run, member, field) === value &&
    (!link || member.details?.linkedId === link);
  if (!issue && valid(edit) && !same && !occupied(view.run, edit)) {
    if (client.change(edit) && view.run.strict && (field === "level" || field === "species"))
      learn.changed(view.run, member, view.run.members[selected]);
  } else display(view);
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
    // A name typed before the runs were linked becomes a real link once confirmed.
    const member = view.run.members[selected];
    const upgrade =
      key === "linkedTo" && !links.of(view.run, member) && links.named(view.run, member, input.value);
    if (input.value === original && !upgrade) display(view);
    else update(key, key === "level" ? level.valueAsNumber : input.value.trim(), base);
  };
}
find("#member-form").onsubmit = (e) => e.preventDefault();
find("#up").onclick = () => update("level", view.run.members[selected].level + 1);
find("#down").onclick = () => update("level", view.run.members[selected].level - 1);
const remove = find<HTMLButtonElement>("#delete-member");
function askRemoval(asking: boolean) {
  remove.querySelector("svg")!.toggleAttribute("hidden", asking);
  remove.querySelector("span")!.hidden = !asking;
  remove.classList.toggle("asking", asking);
  remove.ariaLabel = asking ? "Confirm delete" : "Delete Pokémon";
}
remove.onblur = () => askRemoval(false);
remove.onclick = () => {
  if (!remove.classList.contains("asking")) return askRemoval(true);
  askRemoval(false);
  const { id, versions } = view.run.members[selected];
  // Stay in the same place, on the next one along.
  const group = rosterGroups(view.run).find((g) => g.members.some((m) => m.id === id))!.members;
  const at = group.findIndex((m) => m.id === id);
  const next = group[at + 1] ?? group[at - 1];
  if (next) roster.select(next.id);
  client.change({ action: "remove", id: crypto.randomUUID(), runId: view.run.id, member: id, base: versions.slot });
};
find("#copy-member").onclick = () => {
  const id = crypto.randomUUID();
  if (!client.change({ action: "duplicate", id, runId: view.run.id, member: view.run.members[selected].id })) return;
  selectMember(id);
  roster.reveal(id);
};
const press = (selector: string) => () => {
  // A script can click what a viewer can’t, or what’s hidden while no run is open.
  const button = find<HTMLButtonElement>(selector);
  if (!button.disabled && !button.closest("[inert], main[hidden]")) button.click();
};
const onRun = (act: () => void) => () => {
  if (view && !view.run.deleted && !find("main").hidden) act();
};
const onEdit = (act: () => void) => onRun(() => find("#details").inert || act());
// The next Pokémon on screen, in the order the sidebar lists them.
function step(by: 1 | -1) {
  const shown = [...find("#picker").querySelectorAll<HTMLButtonElement>("button[data-member]:not(.miss)")];
  if (!shown.length) return;
  const at = shown.findIndex((b) => b.dataset.member === view.run.members[selected]?.id);
  const next = shown[at < 0 ? 0 : (at + by + shown.length) % shown.length];
  panels.details.collapse(false);
  selectMember(next.dataset.member!);
  roster.showInBoxes(next.dataset.member!);
}
function shift(by: 1 | -1) {
  const member = view.run.members[selected];
  if (!member || roster.picker.sheet.active) return;
  const group = rosterGroups(view.run).find((g) => g.members.includes(member))!.members;
  const at = group.indexOf(member);
  if (!group[at + by]) return;
  const before = by < 0 ? group[at - 1].id : (group[at + 2]?.id ?? null);
  client.change({ action: "order", id: crypto.randomUUID(), runId: view.run.id, member: member.id, before, base: member.versions.slot });
}
// The party sits above the first box.
function shelve(by: 1 | -1) {
  const member = view.run.members[selected];
  if (!member) return;
  const places = ["party", ...view.run.boxes.map((b) => b.id)];
  const to = places[places.indexOf(locationOf(member)) + by];
  if (!to || (to === "party" && !openPartySlot(view.run.members, view.run.partySize))) return;
  client.change({ id: crypto.randomUUID(), runId: view.run.id, field: "slot", member: member.id, value: to === "0" ? 0 : to, base: member.versions.slot });
  roster.showInBoxes(member.id);
}
const keys = shortcuts({
  previous: onRun(() => step(-1)),
  next: onRun(() => step(1)),
  earlier: onEdit(() => shift(-1)),
  later: onEdit(() => shift(1)),
  up: onEdit(() => shelve(-1)),
  down: onEdit(() => shelve(1)),
  add: press("#add-pokemon"),
  remove: onEdit(() => {
    if (!view.run.members[selected]) return;
    panels.details.collapse(false);
    editor.roster();
    remove.focus();
    remove.click();
  }),
  search: onEdit(() => {
    panels.details.collapse(false);
    editor.roster();
    find("#roster-search input").focus();
  }),
  types: press("#team-types"),
  sheet: press("#sheet"),
  areas: press("#open-areas"),
  timeline: onRun(() => panels.timeline.collapse(!panels.timeline.state.collapsed)),
  sidebars: onRun(() => {
    const open = !panels.details.state.collapsed || !panels.timeline.state.collapsed;
    for (const panel of Object.values(panels)) panel.collapse(open);
  }),
  image: press("#download"),
  save: press("#save-run"),
  import: press("#import-run"),
  export: press("#export-run"),
  create: press("#new-run"),
  library: press("#browse"),
  appearance() {
    const { current } = appearance;
    const dark = current === "dark" || (current === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    appearance.save(dark ? "light" : "dark");
  },
  releases: press("#version"),
  shortcuts: () => keys.open(),
});
find("#open-shortcuts").onclick = () => {
  find("#menu").hidePopover();
  keys.open();
};
find("#retry").onclick = () => (client ? client.retry() : location.reload());
find("main").inert = true;
const gameFiles = gameSaveArchive(!!secret);
const library = manager(() => client, display, edits.local, gameFiles);
// Independent of the editor's own storage, so backups open even when that fails.
const backup = backupPanel({
  gameFiles,
  client: () => client,
  library: () => library,
  current: () => view,
  guest: !!secret,
});
function waitingForStorage() {
  status.textContent = "Close older v2 tabs";
  find("#retry").hidden = false;
}
// A request queued behind an already blocked upgrade gets no blocked event.
const startupTimer = window.setTimeout(waitingForStorage, 3000);
session(
  (views, connection) => {
    library.refresh(views, connection);
    backup.watch(views);
  },
  edits.record,
  waitingForStorage,
  secret
    ? { kind: "share", secret, scope: joined }
    : hosted
      ? { kind: "owner", secret: ownerKey(), scope: joined }
      : undefined,
  () => void links.refresh(),
)
  .then((value) => {
    clearTimeout(startupTimer);
    client = value;
    people = peoplePanel((identity) => {
      client.identify(identity);
      links.identify(identity);
    });
    pointers = cursors(
      (cursor) => client.point(cursor),
      (listener) => client.pointers(listener),
      () => (view?.run.deleted ? undefined : view?.run.id),
    );
    if (view) display(view);
    tracker = gameTracker(() => view, client, changes, !!secret, gameFiles);
    const capture = hosted && !secret ? streamWindow(() => view, changes) : undefined;
    if (!secret) trackingPanel(tracker);
    window.nuzlocke = {
      v1: editorApi({
        tracking: tracker.api, capture, guest: !!secret,
        shortcuts: keys, library, style, result, viewport, panels, picker, appearance, edits, client, changes, people, links, shown, backup,
        current: () => view,
        keep: () => keepConflict,
      }),
    };
    checkpointDialog(() => view.run.id, window.nuzlocke.v1.checkpointZip);
    if (!secret) {
      sharePanel(() => view, changes, !hosted, links);
      streamPanel(() => view, style, changes, capture);
      eventPanel(() => view?.run, window.nuzlocke.v1.command, changes);
      find<HTMLButtonElement>("#report-attempts").hidden = false;
      gameProfiles(() => view?.run, window.nuzlocke.v1.create);
      find<HTMLButtonElement>("#share-button").disabled = false;
    }
    document.body.removeAttribute("data-loading");
    window.dispatchEvent(new Event("nuzlocke:ready"));
    find("main").inert = false;
    const invited = !secret && isSoulLink() && soulSecret();
    if (invited)
      void joinPanel({
        secret: invited, links,
        client: () => client,
        views: () => library.views,
        current: () => view,
        choose: library.choose,
        identity: () => people?.identity,
      });
  })
  .catch(() => {
    clearTimeout(startupTimer);
    document.body.removeAttribute("data-loading");
    status.textContent = "Storage unavailable";
    find("#retry").hidden = false;
  });
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/offline.js").catch(() => {
    status.dataset.tooltip = status.ariaDescription = "Offline reload unavailable";
  });
}
