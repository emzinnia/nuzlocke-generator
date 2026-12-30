import { ApiError } from "../api-input.ts";
import { rosterNames } from "../dex.ts";
import { schemaFor } from "../game-schema.ts";
import { maxCause } from "../journey.ts";
import type { Member, Run } from "../run.ts";
import { element, previewIcon } from "../save-preview.ts";
import { maxLevel, maxName, memberLabel } from "../utils/pokemon.ts";
import type { Tracker } from "./controller.ts";
import { field } from "./live-panel.ts";
import { maxScreenText, onScreen, type ScreenDraft, type screenReview } from "./screen.ts";
import { screenPicker } from "./screen-picker.ts";
import "./screen.css";

const hint = (text: string) => element("p", "tracking-help", text);
const message = (error: unknown) => error instanceof ApiError ? error.message : "Couldn’t review this team.";
function rowFields(row: ScreenDraft["rows"][number], members: Map<string, Member>, n: number) {
  const card = element("article", "screen-row");
  const head = element("div", "screen-observation");
  const portrait = element("span", "");
  head.append(portrait, element("strong", "", row.text));
  if (row.possibleLoss) head.append(element("b", "screen-faint", "Possible faint"));
  card.append(head);
  const match = element("select", "");
  match.ariaLabel = "Match " + n;
  match.add(new Option("Skip this line", ""));
  match.add(new Option("Add a new Pokémon", "new"));
  for (const m of members.values()) {
    const place = m.slot ? "Party " + m.slot : m.details?.met || "Boxed";
    match.add(new Option(memberLabel(m) + " · " + place, m.id));
  }
  match.value = row.member || (row.species ? "new" : "");
  const level = element("input", "");
  level.type = "number";
  level.ariaLabel = "Level " + n;
  level.min = "1";
  level.max = String(maxLevel);
  level.value = String(row.level);
  const fields = element("div", "screen-pair");
  fields.append(field("Match", match), field("Level", level));
  const add = element("div", "screen-pair screen-new");
  const species = element("input", "");
  species.setAttribute("list", "screen-species");
  species.maxLength = maxName;
  species.ariaLabel = "Species " + n;
  species.value = row.species || "";
  const name = element("input", "");
  name.ariaLabel = "Nickname " + n;
  name.placeholder = "Optional";
  name.maxLength = maxName;
  name.value = row.name || "";
  add.append(field("Species", species), field("Nickname", name));
  const loss = element("input", "");
  loss.type = "checkbox";
  loss.ariaLabel = "Record death " + n;
  const check = element("label", "tracking-option");
  check.append(loss, "Record this death");
  const cause = element("input", "");
  cause.maxLength = maxCause;
  cause.ariaLabel = "Cause " + n;
  cause.placeholder = "Cause of death (optional)";
  cause.hidden = true;
  loss.onchange = () => cause.hidden = !loss.checked;
  function show() {
    const m = members.get(match.value);
    const s = species.value.trim();
    const icon = m || (match.value === "new" && s && { name: s, species: s, level: Number(level.value), details: {} });
    portrait.replaceChildren(...(icon ? [previewIcon(icon, false)] : []));
    level.min = String(m?.level ?? 1);
    level.disabled = check.hidden = !match.value;
    add.hidden = match.value !== "new";
  }
  match.onchange = () => {
    loss.checked = false;
    cause.value = "";
    cause.hidden = true;
    show();
  };
  species.onchange = show;
  show();
  if (row.warning) card.append(element("p", "screen-caution", row.warning));
  card.append(fields, add, check, cause);
  const read = () => {
    if (!match.value) return [];
    const nickname = name.value.trim();
    const reason = cause.value.trim();
    const identity = match.value === "new"
      ? { species: species.value.trim(), ...(nickname && { name: nickname }) }
      : { member: match.value };
    return [{ ...identity, level: Number(level.value), ...(loss.checked && { loss: true, ...(reason && { cause: reason }) }) }];
  };
  return { card, read };
}

function results(plan: ReturnType<typeof screenReview>) {
  const box = element("section", "screen-results");
  box.append(element("h3", "", "Check the changes"));
  for (const m of plan.items) {
    const row = element("div", "screen-result");
    row.append(previewIcon(m, false));
    const label = element("div", "");
    const name = m.name === m.species ? m.name : m.name + " (" + m.species + ")";
    const level = m.before && m.before !== m.level ? "Lv. " + m.before + " → " + m.level : "Lv. " + m.level;
    const kind = !m.before ? "New" : m.level === m.before && !m.loss ? "Unchanged" : "Updated";
    const location = m.loss ? "Dead" : m.slot ? "Party " + m.slot : "Boxed";
    const cause = plan.command?.deaths.find((d) => d.member === m.member)?.cause;
    label.append(element("b", "", name), element("small", "", [kind, level, cause].filter(Boolean).join(" · ")));
    row.append(label, element("strong", m.loss ? "screen-faint" : "", location));
    box.append(row);
  }
  box.append(hint(plan.command ? "All other Pokémon stay in place. You can undo these changes together." :
    "Everything here matches the current run."));
  return box;
}

function roster(run: Run) {
  return new Map(run.members.filter((m) => onScreen(run, m)).sort((a, b) =>
    (a.slot || Infinity) - (b.slot || Infinity) || a.name.localeCompare(b.name)).map((m) => [m.id, m]));
}

export function screenPanel(dialog: HTMLDialogElement, body: HTMLElement, actions: HTMLElement, tracker: Tracker) {
  const start = tracker.current()!.run;
  const editor = window.nuzlocke.v1;
  const panel = element("div", "screen-panel");
  const review = element("div", "screen-review");
  const team = element("textarea", "");
  team.rows = 4;
  team.ariaLabel = "Team text";
  team.placeholder = "Pikachu Lv. 24 57/57\nEevee Lv. 21 0/50";
  team.maxLength = maxScreenText;
  const parse = element("button", "", "Review team");
  const summary = element("span", "");
  summary.role = "status";
  const progress = element("div", "screen-progress");
  progress.append(summary, parse);
  const error = element("p", "screen-caution");
  error.role = "alert";
  const next = element("button", "primary", "Preview changes");
  const back = element("button", "", "Edit matches");
  const apply = element("button", "primary", "Apply changes");
  const preview = element("div", "screen-preview");
  const refresh = element("button", "", "Recheck against current run");
  refresh.hidden = true;
  function failed(e: unknown) {
    error.textContent = message(e);
    refresh.hidden = !(e instanceof ApiError && e.status === 409);
    error.scrollIntoView({ block: "nearest" });
  }
  function reset() {
    apply.onclick = next.onclick = null;
    panel.hidden = false;
    preview.replaceChildren();
    review.replaceChildren();
    actions.replaceChildren();
    parse.textContent = "Review team";
    summary.textContent = "";
    refresh.hidden = true;
    error.textContent = "";
  }
  function focusReview() {
    error.textContent = "";
    preview.replaceChildren();
    panel.hidden = false;
    actions.replaceChildren(next);
    review.scrollIntoView({ block: "start" });
  }
  back.onclick = focusReview;
  function render() {
    reset();
    try {
      const draft = tracker.api.readTeamScreen({ text: team.value });
      if (!("rows" in draft) || !draft.rows.length)
        throw new ApiError("No level lines found. Try one Pokémon per line, such as Pikachu Lv. 24.");
      const run = tracker.current()!.run;
      const choices = element("datalist", "");
      choices.id = "screen-species";
      for (const s of rosterNames(run, schemaFor(run))) choices.append(new Option(s, s));
      const members = roster(run);
      const rows = draft.rows.map((row, i) => rowFields(row, members, i + 1));
      const fainted = draft.rows.filter((m) => m.possibleLoss).length;
      summary.textContent = rows.length + " Pokémon" + (fainted ? " · " + fainted + (fainted === 1 ? " possible faint" : " possible faints") : "");
      parse.textContent = "Check matches";
      review.append(element("h3", "", "Match the team"), hint(
        "Check each match and level. A possible faint is only a hint. Tick a death to record it. Missing Pokémon stay in place."), choices);
      if (draft.ignored.length) {
        const lines = element("details", "screen-skipped");
        lines.append(element("summary", "", "Skipped lines · " + draft.ignored.length),
          element("p", "", draft.ignored.join("\n")));
        review.append(lines);
      }
      review.append(...rows.map((r) => r.card));
      actions.replaceChildren(next);
      next.onclick = () => {
        error.textContent = "";
        try {
          const plan = tracker.api.readTeamScreen({ base: draft.base, rows: rows.flatMap((r) => r.read()) });
          if (!("command" in plan)) return;
          panel.hidden = true;
          preview.replaceChildren(results(plan));
          const n = plan.command?.deaths.length || 0;
          apply.textContent = n ? "Confirm " + n + (n === 1 ? " death" : " deaths") : plan.command ? "Apply changes" : "Done";
          actions.replaceChildren(back, apply);
          apply.onclick = () => {
            try {
              if (plan.command) editor.command(plan.command);
              dialog.close();
            } catch (e) { failed(e); }
          };
          dialog.scrollTop = 0;
          back.focus({ preventScroll: true });
        } catch (e) { failed(e); }
      };
    } catch (e) { failed(e); }
  }
  const picker = screenPicker(dialog, tracker, () => {
    reset();
    team.disabled = parse.disabled = true;
    team.value = "";
  }, (value, note) => {
    team.disabled = parse.disabled = false;
    team.value = value;
    if (note) error.textContent = note;
    else render();
  });
  const intro = element("div", "tracking-intro");
  intro.append(element("h3", "", "Read a team image · Experimental"),
    hint("Use a clear English party list with names and levels. The image stays on this device. The first read downloads about 7 MB."));
  const input = element("div", "screen-input");
  input.append(field("Team text", team), hint("Correct the text or type one Pokémon per line. Include Lv. and a level."), progress);
  team.oninput = reset;
  parse.onclick = () => {
    if (!review.childElementCount) render();
    if (review.childElementCount) focusReview();
  };
  refresh.onclick = () => { render(); if (review.childElementCount) focusReview(); };
  panel.append(intro, picker.pane, input, review);
  body.append(panel, preview, error, refresh);
  const stop = editor.subscribe(() => {
    const run = tracker.current()?.run;
    if (!run || run.deleted || run.id !== start.id || run.gameVersion !== start.gameVersion) dialog.close();
  });
  return () => {
    stop();
    picker.dispose();
    body.replaceChildren();
    actions.replaceChildren();
  };
}
