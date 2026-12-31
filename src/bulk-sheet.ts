import { bulkFields, bulkGender, bulkLevel, type BulkField, type BulkRow } from "./api-bulk.ts";
import { schemaFor } from "./game-schema.ts";
import { isHiddenStat } from "./hidden-stats.ts";
import { flags, isDetail, labels, stats } from "./profile.ts";
import { fieldValue, locationOf, type Member, type Run } from "./run.ts";
import { memberById } from "./positions.ts";

export type Column = BulkField | "slot";
export const heading = (key: Column) => isDetail(key) ? labels[key] :
  { name: "Nickname", species: "Species", level: "Level", slot: "Location" }[key];
export const flag = (key: Column) => Object.hasOwn(flags, key);

export function groupsFor(run: Run, showHidden = true) {
  const schema = schemaFor(run);
  const groups: [string, Column[]][] = [
    ["Basics", ["name", "species", "level", "slot", "gender", "shiny", "mvp", "hidden"]],
    ["Battle", ["ability", "nature", "item", "friendship", "teraType"]],
    ["Moves", ["move1", "move2", "move3", "move4", "extraMoves"]],
    ["Stats", stats.map((s) => `${s} Stat` as const)],
    [schema?.ivLabel ? schema.ivLabel + "s" : "IVs", stats.map((s) => `${s} IV` as const)],
    [schema && schema.evLabel !== "EV" ? schema.evLabel : "EVs", stats.map((s) => `${s} EV` as const)],
    ["Encounter", ["met", "metLevel", "method", "ball", "metDate", "gift", "egg"]],
    ["Appearance", ["form", "sprite", "type1", "type2", "shiny", "alpha"]],
    ["Run", ["status", "origin", "tradedFor", "badges", "checkpoints", "notes"]],
  ];
  return groups.flatMap(([name, fields]) => {
    const keys = fields.filter((key) => !isDetail(key) ||
      ((showHidden || !isHiddenStat(key)) && bulkFields.includes(key) && (!schema || schema.fields.includes(key))));
    return keys.length ? [{ name, keys }] : [];
  });
}

export const savedValue = (run: Run, m: Member, key: Column) =>
  key === "slot" ? locationOf(m) : String(fieldValue(run, m, key));

export const choicesFor = (run: Run, key: Column): [string, string][] | undefined => {
  if (key === "slot") return [["party", "Party"], ...run.boxes.map((b): [string, string] => [b.id, b.name])];
  if (key === "gender") return [["", "None"], ["Male", "Male"], ["Female", "Female"], ["Genderless", "Neutral"]];
  if (flag(key)) return [["1", "Yes"], ["", "No"]];
};

// Leave the run intact until a single Save. Store raw text so an incomplete
// cell remains editable across filtering, paging and switching column groups.
export class Draft {
  run: Run;
  changes = new Map<string, Map<Column, string>>();
  constructor(run: Run) {
    this.run = run;
  }
  private defaultValue(m: Member, key: Column) {
    if (key === "gender") return bulkGender(this.run, m, this.changes.get(m.id)?.get("species")?.trim());
    return savedValue(this.run, m, key);
  }
  read(m: Member, key: Column) {
    return this.changes.get(m.id)?.get(key) ?? this.defaultValue(m, key);
  }
  write(m: Member, key: Column, value: string) {
    const row = this.changes.get(m.id) ?? new Map<Column, string>();
    if (value === this.defaultValue(m, key)) row.delete(key);
    else row.set(key, value);
    if (key === "species" && !row.has("species") && row.get("gender") === bulkGender(this.run, m)) row.delete("gender");
    if (row.size) this.changes.set(m.id, row);
    else this.changes.delete(m.id);
  }
  fill(members: Member[], key: Column, value: string) {
    const steps = key === "level" && /^[+-]\d+$/.test(value);
    const values = members.map((m) => {
      if (steps) return String(bulkLevel(this.run, m, value, this.level(m, this.read(m, key))));
      if (key === "level") this.level(m, value);
      return value;
    });
    members.forEach((m, i) => this.write(m, key, values[i]));
  }
  private level(m: Member, text: string) {
    return bulkLevel(this.run, m, /^\d+$/.test(text) ? Number(text) : NaN);
  }
  rows(): BulkRow[] {
    return [...this.changes].map(([id, cells]) => {
      const row: BulkRow = { id, values: {} };
      for (const [key, value] of cells) {
        if (key === "slot") row.destination = value;
        else row.values![key] = key === "level" ? this.level(memberById(this.run, id)!, value.trim()) : value.trim();
      }
      return row;
    });
  }
  // Validate the entire rectangle before changing any cells. A box name is
  // accepted only when unambiguous, and a paste never wraps into another column.
  paste(members: Member[], columns: Column[], start: number, column: number, text: string) {
    const lines = text.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
    if (lines.length > members.length - start) throw Error("The paste extends past the last matching Pokémon.");
    const edits: [Member, Column, string][] = [];
    for (const [i, line] of lines.entries()) {
      const values = line.split("\t");
      if (values.length > columns.length - column) throw Error("The paste extends past the last column.");
      for (const [j, raw] of values.entries()) {
        const key = columns[column + j], member = members[start + i];
        let value = raw.trim();
        const choices = choicesFor(this.run, key);
        if (choices) {
          if (flag(key) && /^(0|false|no)$/i.test(value)) value = "";
          if (flag(key) && /^(true|yes)$/i.test(value)) value = "1";
          const matches = choices.filter(([id, label]) => id === value || label.toLowerCase() === value.toLowerCase());
          if (matches.length !== 1) throw Error(member.name + " · Check " + heading(key) + " in the pasted cells.");
          value = matches[0][0];
        }
        if (key === "level") this.level(member, value);
        edits.push([member, key, value]);
      }
    }
    for (const edit of edits) this.write(...edit);
    return edits.length;
  }
}
