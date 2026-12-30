import { ApiError } from "../api-input.ts";
import { areasFor, carriedOver } from "../areas.ts";
import { checkpointsFor } from "../checkpoints.ts";
import { rosterNames } from "../dex.ts";
import { familyRoot } from "../evolutions.ts";
import { schemaFor } from "../game-schema.ts";
import { isGuided, journeyFor, splitForm } from "../journey.ts";
import { classicRules } from "../rulesets.ts";
import { deathFor, type Run } from "../run.ts";
import { element, previewIcon } from "../save-preview.ts";
import { encounterMethod, tradeLabel } from "../trades.ts";
import { trackingBase } from "../update.ts";
import { memberLabel, partyMembers } from "../utils/pokemon.ts";
import { battlePanel } from "./battle-panel.ts";
import { field } from "./live-panel.ts";
import "./event.css";

const help = (s: string) => element("p", "tracking-help", s);
function text(label: string, limit = 32, placeholder = "") {
  const input = element("input", "");
  input.maxLength = limit;
  input.autocomplete = "off";
  input.placeholder = placeholder;
  input.ariaLabel = label;
  return input;
}
function number(label: string, placeholder = "") {
  const input = text(label, 3, placeholder);
  input.type = "number";
  input.min = "1";
  input.max = "255";
  return input;
}

// Use the guide's own tables. Hand entry stays available for custom areas
// and house rules, and the shared command checks strict encounters again.
function catchFields(run: Run, where: HTMLSelectElement, fields: HTMLElement) {
  const journey = journeyFor(run);
  const rules = (run.rules ?? classicRules).enabled;
  const past = carriedOver(run);
  const owned = new Map(run.members.filter((m) => rules.includes("dupeChamps") || !past(m))
    .map((m) => [familyRoot(m.species, run.game), m.species]));
  const name = text("Catch nickname", 32, "Optional");
  const species = text("Caught species"), level = number("Catch level"), method = text("Encounter method", 60, "Other");
  const suggestions = element("datalist", "");
  suggestions.id = "event-species";
  for (const s of rosterNames(run.game, schemaFor(run))) suggestions.append(new Option(s, s));
  species.setAttribute("list", suggestions.id);
  const grid = element("div", "event-grid");
  const hint = element("div", "event-catch-hint");
  fields.append(grid, suggestions, hint);
  const methods = element("select", ""), choices = element("select", ""), levels = element("select", "");
  methods.ariaLabel = "Encounter method";
  choices.ariaLabel = "Caught species";
  levels.ariaLabel = "Catch level";
  const active = () => methods.value ? [choices, levels, methods] : [species, level, method];
  function preview() {
    hint.replaceChildren();
    const [caught, at] = active();
    if (!caught.value.trim()) return;
    const mon = splitForm(caught.value.trim());
    const duplicate = rules.includes("dupes") && owned.get(familyRoot(mon.species, run.game));
    const offer = methods.value && encounterMethod(methods.value, journey.trades[where.value]).offers?.[caught.value];
    const rate = methods.value && journey.rates?.[where.value]?.[methods.value]?.[caught.value];
    const label = [offer && tradeLabel(offer), rate && rate + "% encounter rate",
      duplicate && "Dupes clause · Already caught " + duplicate].filter(Boolean);
    if (methods.value) hint.append(previewIcon({
      species: mon.species, name: mon.species, level: Number(at.value), details: mon.form ? { form: mon.form } : {},
    }, false));
    if (label.length || methods.value) hint.append(help(label.join(" · ") || caught.value));
  }
  function choose() {
    const allowed = journey.encounters[where.value][methods.value][choices.value];
    levels.replaceChildren(...allowed.map((n) => new Option("Lv. " + n, String(n))));
    preview();
  }
  function layout() {
    grid.replaceChildren();
    if (methods.options.length) grid.append(field("Method", methods));
    if (methods.value) {
      choices.replaceChildren(...Object.keys(journey.encounters[where.value][methods.value]).map((s) => new Option(s)));
      grid.append(field("Species", choices), field("Level", levels));
      choose();
    } else {
      method.ariaLabel = methods.options.length ? "Custom method" : "Encounter method";
      grid.append(field("Species", species), field("Level", level), field(method.ariaLabel, method));
      preview();
    }
    grid.append(field("Nickname", name));
  }
  function location() {
    methods.replaceChildren();
    if (isGuided(run) && Object.hasOwn(journey.encounters, where.value)) {
      for (const m of Object.keys(journey.encounters[where.value]))
        methods.add(new Option(encounterMethod(m, journey.trades[where.value]).label, m));
      if (!run.strict) methods.add(new Option("Enter manually", ""));
    }
    layout();
  }
  species.oninput = preview;
  choices.onchange = choose;
  methods.onchange = layout;
  where.onchange = location;
  location();
  return () => {
    const [s, n, m] = active();
    return {
      species: s.value.trim(), level: Number(n.value),
      ...(name.value.trim() && { name: name.value.trim() }), ...(m.value.trim() && { method: m.value.trim() }),
    };
  };
}

export function eventPanel(current: () => Run | undefined, command: (data: unknown) => unknown, changes: EventTarget) {
  const dialog = document.querySelector<HTMLDialogElement>("#manual-event")!;
  const kinds = Array.from(dialog.querySelectorAll<HTMLButtonElement>("#event-kinds button"));
  const fields = dialog.querySelector<HTMLElement>("#event-fields")!;
  const message = dialog.querySelector<HTMLElement>("#event-error")!;
  const submit = dialog.querySelector<HTMLButtonElement>("#event-submit")!;
  const refresh = dialog.querySelector<HTMLButtonElement>("#event-reload")!;
  let run: Run, base = "", kind = "", build: (() => object) | undefined;
  const stale = () => !current() || trackingBase(current()!) !== base;
  function status() {
    const old = stale();
    refresh.hidden = !old;
    submit.disabled = old || !build;
    if (old) message.textContent = "Your run has changed. Refresh to see the latest party and locations.";
  }
  function losses() {
    const party = partyMembers(run.members).filter((m) => !m.details?.hidden && !deathFor(run, m.id));
    const section = element("div", "event-losses");
    section.append(element("strong", "", "Confirmed deaths"), help(party.length ?
      "Check only the Pokémon that died. Unchecked Pokémon stay alive." : "No living Pokémon in the party."));
    const inputs = party.map((m) => {
      const row = element("div", "event-loss");
      const pick = element("input", "");
      pick.type = "checkbox";
      const label = element("label", "");
      label.append(pick, previewIcon(m, false), memberLabel(m));
      const cause = text("Cause of death for " + m.name, 120, "Cause of death (optional)");
      cause.hidden = true;
      pick.onchange = () => {
        cause.hidden = !pick.checked;
        const count = inputs.filter((row) => row.pick.checked).length;
        const phrase = count + (count === 1 ? " death" : " deaths");
        submit.textContent = kind === "battle" ? "Record battle" + (count ? " & " + phrase : "") :
          count ? "Confirm " + phrase : "Record death";
      };
      row.append(label, cause);
      section.append(row);
      return { pick, cause, member: m.id };
    });
    fields.append(section);
    return () => inputs.filter((i) => i.pick.checked).map(({ cause, member }) =>
      ({ member, ...(cause.value.trim() && { cause: cause.value.trim() }) }));
  }
  function render(value: string) {
    kind = value;
    for (const button of kinds) button.ariaPressed = String(button.value === kind);
    fields.replaceChildren();
    message.textContent = "";
    build = undefined;
    if (kind === "battle" || kind === "death") {
      const battle = kind === "battle" ? battlePanel(run, {}, () => {}, true) : undefined;
      if (battle) fields.append(battle.root);
      const selected = losses();
      submit.textContent = battle ? "Record battle" : "Record death";
      build = () => {
        const result = battle?.value();
        if (battle && !result) throw new ApiError("Choose the battle result first.");
        return { kind, ...result, deaths: selected() };
      };
    } else if (kind === "checkpoint") {
      submit.textContent = "Mark as earned";
      const places = checkpointsFor(run).filter((c) => c.custom && !c.earned);
      if (places.length) {
        const place = element("select", "");
        for (const { name } of places) place.add(new Option(name));
        const cap = number("New level cap", "Keep current cap");
        fields.append(field("Checkpoint", place), field("New level cap (optional)", cap),
          help("This marks the checkpoint earned and adds a note. Log a guide battle to earn its badge."));
        build = () => ({ kind, name: place.value, ...(cap.value && { levelCap: Number(cap.value) }) });
      } else fields.append(help("No custom checkpoints left. Add one under Trainer, or log a guide battle to earn a badge."));
    } else {
      submit.textContent = kind === "catch" ? "Record catch" : kind === "miss" ? "Record miss" : "Add note";
      const options = areasFor(run).filter((a) => !a.hidden && (kind === "note" || a.state === "open"));
      const where = element("select", "");
      where.ariaLabel = "Event location";
      where.add(kind === "note" ? new Option("Whole run", "Run") : new Option("Choose an open area", ""));
      for (const a of options) where.add(new Option(a.name));
      if (!options.length && kind !== "note") {
        fields.append(help("No open encounter areas. Add a location in Areas to record a new encounter."));
      } else {
        fields.append(field("Location", where));
        const note = text("Event note", 240, kind === "note" ? "What happened?" : "Optional");
        const data = () => ({ kind, step: where.value, ...(note.value.trim() && { note: note.value.trim() }) });
        if (kind === "catch") {
          const caught = catchFields(run, where, fields);
          build = () => ({ ...data(), ...caught() });
        } else build = data;
        fields.append(field(kind === "note" ? "Note" : "Note (optional)", note));
      }
    }
    status();
  }
  function open(value: string) {
    const next = current();
    if (!next || next.deleted) return;
    run = next;
    base = trackingBase(run);
    render(value);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  for (const button of kinds) button.onclick = () => render(button.value);
  for (const id of ["game-event", "report-event"]) {
    const button = document.getElementById(id)!;
    button.hidden = false;
    button.onclick = () => open("catch");
  }
  submit.onclick = () => {
    status();
    if (!build || submit.disabled) return;
    try { command({ action: "event", event: build() }); dialog.close(); }
    catch (e) { message.textContent = e instanceof ApiError ? e.message : "Could not record the event."; }
  };
  refresh.onclick = () => open(kind);
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  dialog.onclose = () => { fields.replaceChildren(); build = undefined; };
  changes.addEventListener("change", () => {
    if (!dialog.open) return;
    if (current()?.id !== run.id || current()?.deleted) dialog.close();
    else status();
  });
}
