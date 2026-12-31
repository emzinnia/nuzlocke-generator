import "./catch-dialog.css";
import natures from "../data/core/natures.json" with { type: "json" };
import { find } from "./editor-dom.ts";
import { gameName } from "./games.ts";
import { catchAbilities, detailIssues, fixedGender, schemaFor, schemaMoves } from "./game-schema.ts";
import { selectGender } from "./gender-options.ts";
import { catchMoves } from "./level-moves.ts";
import { movePatch } from "./moves.ts";
import { type Details, limit, validDetails } from "./profile.ts";
import { sprite } from "./red/icons.ts";
import type { Run } from "./run.ts";
import { clubNote, leagueClub, tradeLabel, type Trade } from "./trades.ts";
import { isLevel, maxLevel, maxName, validName } from "./utils/pokemon.ts";

const preference = "nuzlocke-catch-prompt";
export function catchPrompt(enabled?: boolean) {
  if (enabled !== undefined) localStorage.setItem(preference, String(enabled));
  return localStorage.getItem(preference) !== "false";
}

export type CatchProfile = { name: string; level: number; details: Details };
type Encounter = {
  run: Run;
  species: string;
  form?: string;
  level?: number;
  levels?: number[];
  trade?: Trade;
  skip?: () => boolean;
  save: (profile: CatchProfile) => boolean;
};

export function askCatch({ run, species, form, level, levels, trade, skip, save }: Encounter) {
  const dialog = find<HTMLDialogElement>("#catch-dialog");
  const sheet = dialog.querySelector("form")!;
  sheet.reset();
  const field = (name: string) => sheet.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
  const name = field("nickname") as HTMLInputElement;
  name.maxLength = maxName;
  name.placeholder = species;
  const icon = sprite(species, { form });
  const title = form ? species + " (" + form + ")" : species;
  find("#catch-title").replaceChildren(icon, title);
  const request = find("#catch-trade");
  request.hidden = !trade;
  request.textContent = trade ? tradeLabel(trade) + (leagueClub(trade) ? ". " + clubNote : "") : "";
  const error = dialog.querySelector("p[role=alert]")!;
  error.textContent = "";
  const schema = schemaFor(run);
  const suggestions = schema ?? schemaFor({ game: run.game, customGame: run.customGame, strict: true });
  const number = document.createElement(levels && levels.length <= 60 ? "select" : "input");
  number.name = "level";
  number.required = true;
  if (number instanceof HTMLSelectElement) {
    for (const n of levels!) number.add(new Option(String(n)));
  } else {
    number.type = "number";
    number.min = String(levels?.[0] ?? 1);
    number.max = String(levels?.at(-1) ?? schema?.maxLevel ?? maxLevel);
  }
  number.value = level ? String(level) : "";
  find("#catch-level").replaceChildren("Level", number);

  const gender = sheet.querySelector<HTMLFieldSetElement>(".gender")!;
  const selectedGender = () => (sheet.elements.namedItem("gender") as RadioNodeList).value;
  gender.disabled = gender.hidden = !!schema && !schema.fields.includes("gender");
  selectGender(gender.querySelectorAll("input"), fixedGender(schema, species));
  const keys = ["nature", "ball", "shiny"] as const;
  for (const key of keys) {
    const input = field(key);
    input.disabled = !!schema && !schema.fields.includes(key);
    input.closest("label")!.hidden = input.disabled;
  }
  const nature = sheet.querySelector<HTMLSelectElement>("[name=nature]")!;
  if (nature.length === 1) for (const value of natures) nature.add(new Option(value));
  const options = (id: string, list: string[]) =>
    find("#catch-" + id).replaceChildren(...list.map((value) => new Option(value, value)));
  options("balls", suggestions?.balls ?? []);
  const ability = sheet.querySelector<HTMLInputElement>("input[list=catch-abilities]")!;
  const toggles = find<HTMLFieldSetElement>("#catch-ability-options");
  const buttons = toggles.querySelector("div")!;
  buttons.replaceChildren();
  let editedAbility = false;
  ability.oninput = () => { editedAbility = true; };
  function suggest() {
    const member = { species, details: { form, gender: selectedGender() } };
    const { choices, ability: single } = catchAbilities(suggestions, member);
    const strictChoices = !!schema && choices.length > 0;
    toggles.disabled = toggles.hidden = !strictChoices;
    ability.closest("label")!.hidden = ability.disabled = strictChoices || (!!schema && !schema.fields.includes("ability"));
    if (strictChoices) {
      const previous = toggles.querySelector<HTMLInputElement>(":checked")?.value;
      const selected = previous !== undefined && (!previous || choices.includes(previous)) ? previous : single;
      buttons.replaceChildren(...[...choices, ""].map(value => {
        const label = document.createElement("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "ability";
        radio.value = value;
        radio.checked = value === selected;
        label.append(radio, value || "Unknown");
        return label;
      }));
    } else {
      options("abilities", choices);
      if (!editedAbility) ability.value = single;
    }
    options("moves", suggestions ? schemaMoves(suggestions, member).map((m) => m.value) : []);
  }
  suggest();
  gender.onchange = () => {
    suggest();
    fill();
  };
  const shiny = field("shiny") as HTMLInputElement;
  shiny.onchange = () => {
    icon.src = sprite(species, { form, shiny: shiny.checked ? "1" : undefined }).src;
  };

  const moves = Array.from(sheet.querySelectorAll<HTMLInputElement>('input[name^="move"]'));
  const reset = find<HTMLButtonElement>("#catch-reset");
  const source = find("#catch-source");
  const game = gameName(run);
  const edited = new Set<HTMLInputElement>();
  function fill() {
    const at = Number(number.value);
    const valid = isLevel(at) && number.validity.valid;
    const list = valid ? catchMoves(run, species, at, form, selectedGender()) : [];
    moves.forEach((input, i) => {
      if (!edited.has(input)) input.value = list[i] ?? "";
    });
    reset.hidden = !edited.size;
    source.textContent = !valid ? "Enter a level to see moves."
      : !list.length ? "No level-up data for " + game + ". Enter moves manually."
      : game + " · Level " + at + (edited.size ? " · Keeping your edits" : " · Level-up moves");
  }
  for (const input of sheet.querySelectorAll<HTMLInputElement>("input[list]")) input.maxLength = limit("move1");
  for (const input of moves) input.oninput = () => {
    edited.add(input);
    fill();
  };
  reset.onclick = () => {
    edited.clear();
    fill();
  };
  number.oninput = fill;
  fill();

  const cancel = () => dialog.close();
  const later = find<HTMLButtonElement>("#catch-skip");
  later.hidden = !skip;
  later.onclick = () => {
    if (skip?.()) dialog.close();
    else error.textContent = "The run changed. Close and try again.";
  };
  find("#catch-cancel").onclick = cancel;
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = cancel;
  sheet.onsubmit = (event) => {
    event.preventDefault();
    const nickname = name.value.trim() || species;
    const at = Number(number.value);
    const details: Details = movePatch(undefined, moves.map((m) => m.value.trim()).filter(Boolean));
    const data = new FormData(sheet);
    for (const key of ["gender", "ability", ...keys] as const) {
      const value = data.get(key)?.toString().trim();
      if (value) details[key] = value;
    }
    if (!validName(nickname) || !validDetails(details)) {
      error.textContent = "Check the nickname and details.";
      return;
    }
    if (levels && !levels.includes(at)) {
      error.textContent = "Choose an available encounter level.";
      return;
    }
    const issue = detailIssues(run, species, at, { ...details, ...(form && { form }) }).issues[0];
    if (issue) error.textContent = issue;
    else if (save({ name: nickname, level: at, details })) dialog.close();
    else error.textContent = "The run changed or a limit was reached. Close and try again.";
  };
  dialog.showModal();
  name.focus();
}
