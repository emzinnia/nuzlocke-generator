import { displayMember } from "./game-schema.ts";
import { gameName, rosterGen } from "./games.ts";
import { typesIn } from "./hacks.ts";
import { moveList } from "./moves.ts";
import { flags, type DetailKey } from "./profile.ts";
import type { Member, Run } from "./run.ts";

// Search the roster: words match a name or species, and field:value matches a detail.
export const maxQuery = 200;
type Test = (member: Member) => boolean;
export class QueryError extends Error {}

// Letters and digits only, so "farfetchd" finds Farfetch'd and "ho-oh" finds Ho-Oh.
const plain = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f'’.]/g, "").toLowerCase().replace(/[^\p{L}\p{N}*?]+/gu, " ").trim();
const lower = (text: string) => text.toLowerCase().trim();

const text: Record<string, DetailKey> = {
  tera: "teraType", gender: "gender", item: "item", ability: "ability", nature: "nature", form: "form", met: "met",
  method: "method", ball: "ball", notes: "notes", status: "status", linked: "linkedTo",
};
const numbers: Record<string, DetailKey | "level"> = { level: "level", metlevel: "metLevel", friendship: "friendship" };
const others = ["name", "species", "type", "move", "box", "game"];
export const searchFields = [...others, ...Object.keys(text), ...Object.keys(numbers), ...Object.keys(flags)];
const aliases: Record<string, string> = {
  nickname: "name", types: "type", moves: "move", teratype: "tera", sex: "gender", lvl: "level", lv: "level",
  forme: "form", gameoforigin: "game", location: "box", area: "met", happiness: "friendship",
};

// "*" is any run of characters and "?" is one. Walks the text once per star, so no pattern can stall it.
function glob(pattern: string, value: string) {
  let p = 0, v = 0, star = -1, mark = 0;
  while (v < value.length) {
    if (pattern[p] === "*") [star, mark] = [p++, v];
    else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === value[v])) p++, v++;
    else if (star >= 0) [p, v] = [star + 1, ++mark];
    else return false;
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}
// Without wildcards, the start of any word counts.
function matcher(value: string) {
  const wanted = plain(value);
  if (!/[\p{L}\p{N}]/u.test(wanted)) {
    // Nothing but wildcards means any value at all. A name such as ":)" is matched as written.
    if (/^\*+$/.test(value)) return (found: string) => !!found;
    return (found: string) => lower(found).includes(lower(value));
  }
  if (/[*?]/.test(wanted)) return (found: string) => glob(wanted, plain(found));
  return (found: string) => (" " + plain(found)).includes(" " + wanted);
}

function field(run: Run, typed: string, op: string, value: string): Test {
  const key = typed.toLowerCase();
  const name = aliases[key] ?? key;
  if (!searchFields.includes(name)) {
    const near = [...searchFields, ...Object.keys(aliases)].find((f) => f.startsWith(key) || (key.length > 2 && distance(f, key) < 2));
    throw new QueryError(`There’s no “${typed}” field.` + (near ? ` Try ${aliases[near] ?? near}.` : ""));
  }
  if (!value) throw new QueryError(`Add a value after ${typed}${op}`);
  if (Object.hasOwn(numbers, name)) {
    const source = numbers[name];
    const [, from, to] = value.match(/^(\d{1,3})(?:\.\.(\d{1,3}))?$/) ?? [];
    if (!from || (to && !/^[:=]$|^!=$/.test(op))) throw new QueryError(`Use a number for ${name}, such as ${name}>=20 or ${name}:10..20.`);
    const [low, high] = [Number(from), Number(to ?? from)];
    return (m) => {
      const found = source === "level" ? m.level : Number(m.details?.[source] || NaN);
      if (Number.isNaN(found)) return false;
      if (op === ">") return found > low;
      if (op === ">=") return found >= low;
      if (op === "<") return found < low;
      if (op === "<=") return found <= low;
      return (found >= low && found <= high) === (op !== "!=");
    };
  }
  if (/[<>]/.test(op)) throw new QueryError(`${name} isn’t a number. Use ${name}:${value}.`);
  const not = op === "!=";
  if (Object.hasOwn(flags, name)) {
    const wanted = /^(yes|true|y|1)$/i.test(value) ? true : /^(no|false|n|0)$/i.test(value) ? false : undefined;
    if (wanted === undefined) throw new QueryError(`Use ${name}:yes or ${name}:no.`);
    return (m) => !!m.details?.[name as DetailKey] === (wanted !== not);
  }
  const values = reader(run, name);
  const matches = matcher(value);
  return (m) => values(m).some((v) => !!v && matches(v)) !== not;
}
function reader(run: Run, name: string): (m: Member) => (string | undefined)[] {
  const gen = rosterGen(run);
  if (name === "name") return (m) => [m.name];
  if (name === "species") return (m) => [m.species];
  if (name === "type") return (m) => memberTypes(run, m, gen);
  if (name === "move") return (m) => moveList(m.details);
  if (name === "game") return (m) => [m.details?.origin || gameName(run)];
  if (name === "box") {
    const boxes = new Map(run.boxes.map((b) => [b.id, b.name]));
    return (m) => [m.slot ? "Party" : boxes.get(m.box ?? "0")];
  }
  return (m) => [m.details?.[text[name]]];
}
export function memberTypes(run: Run, { species, details }: Member, gen = rosterGen(run)) {
  const [first, second] = typesIn(run.game, species, gen, details?.form);
  const types = [details?.type1 || first, details?.type2 || second];
  return [...new Set(types.filter((t): t is string => !!t && t !== "None"))];
}
// Edits between two short words, for spelling suggestions.
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// Adjacent terms all have to match, "|" or OR gives a choice, and "!", "-" or NOT excludes.
function parse(run: Run, query: string): Test {
  let at = 0;
  const skip = () => { while (/\s/.test(query[at] ?? "")) at++; };
  const word = (w: string) => {
    skip();
    if (!new RegExp(`^${w}(?=[\\s(]|$)`).test(query.slice(at))) return false;
    at += w.length;
    return true;
  };
  const char = (c: string) => (skip(), query[at] === c && !!++at);
  function value() {
    skip();
    if (query[at] !== '"') {
      const [found] = query.slice(at).match(/^[^\s()|"]*/)!;
      at += found.length;
      return found;
    }
    const end = query.indexOf('"', at + 1);
    if (end < 0) throw new QueryError("Close the quote.");
    const found = query.slice(at + 1, end);
    at = end + 1;
    return found;
  }
  function one(): Test {
    if (char("!") || char("-") || word("NOT")) {
      const inner = one();
      return (m) => !inner(m);
    }
    if (char("(")) {
      const inner = either();
      if (!char(")")) throw new QueryError("Close the parenthesis.");
      return inner;
    }
    skip();
    const [head, name, op] = query.slice(at).match(/^([a-z]+)(:|!=|>=|<=|>|<|=)/i) ?? [];
    if (head) {
      at += head.length;
      return field(run, name, op, value());
    }
    const start = at;
    const wanted = value();
    if (at === start || !wanted.trim()) throw new QueryError(query[at] ? `“${query[at]}” isn’t expected here.` : "Finish the search.");
    const matches = matcher(wanted);
    return (m) => matches(m.name) || matches(m.species);
  }
  function all(): Test {
    const tests = [one()];
    for (;;) {
      if (word("AND")) { tests.push(one()); continue; }
      const back = at;
      if (at >= query.length || char("|") || word("OR") || char(")")) { at = back; break; }
      tests.push(one());
    }
    return tests.length === 1 ? tests[0] : (m) => tests.every((t) => t(m));
  }
  function either(): Test {
    const tests = [all()];
    while (char("|") || word("OR")) tests.push(all());
    return tests.length === 1 ? tests[0] : (m) => tests.some((t) => t(m));
  }
  const test = either();
  skip();
  if (at < query.length) throw new QueryError(`“${query[at]}” isn’t expected here.`);
  return test;
}

export function searchRoster(run: Run, query: string) {
  if (query.length > maxQuery) throw new QueryError(`Keep the search under ${maxQuery} characters.`);
  const trimmed = query.trim();
  if (!trimmed) return run.members.map((m) => m.id);
  const test = parse(run, trimmed);
  return run.members.filter((m) => test(displayMember(run, m))).map((m) => m.id);
}
