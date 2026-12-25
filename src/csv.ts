import { displayMember } from "./game-schema.ts";
import { labels, type DetailKey } from "./profile.ts";
import type { Run } from "./run.ts";
import { memberTypes } from "./search.ts";
import { rosterGroups } from "./spreadsheet.ts";

// A spreadsheet runs a cell starting with one of these as a formula, so mark it as text.
const risky = /^[=+\-@\t\r]/;
function cell(value: string | number) {
  let text = String(value);
  if (risky.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) || text !== text.trim() ? '"' + text.replaceAll('"', '""') + '"' : text;
}
// The party, then each box, with a column for every detail this run uses.
export function rosterCsv(run: Run) {
  const rows = rosterGroups(run).flatMap(({ name, members }) =>
    members.map((m) => ({ location: name, member: displayMember(run, m) })));
  const typed: DetailKey[] = ["type1", "type2", "linkedId"];
  const keys = (Object.keys(labels) as DetailKey[]).filter(
    (key) => !typed.includes(key) && rows.some(({ member }) => member.details?.[key]));
  const table = [
    ["Location", "Name", "Species", "Level", labels.type1, labels.type2, ...keys.map((key) => labels[key])],
    ...rows.map(({ location, member }) => {
      const [first = "", second = ""] = memberTypes(run, member);
      const { name, species, level, details } = member;
      const flag = (key: DetailKey) => (details?.[key] === "1" && ["shiny", "alpha", "egg", "gift", "mvp", "hidden"].includes(key) ? "Yes" : details?.[key] ?? "");
      return [location, name, species, level, first, second, ...keys.map(flag)];
    }),
  ];
  return table.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
