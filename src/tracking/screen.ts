import { ApiError, command, object } from "../api.ts";
import { isDead } from "../box.ts";
import { rosterNames } from "../dex.ts";
import { schemaFor } from "../game-schema.ts";
import { splitForm, validCause } from "../journey.ts";
import { deathFor, locationOf, type Member, type Run } from "../run.ts";
import { trackingBase, type Added, type UpdateParts } from "../update.ts";
import { cut, isLevel, maxName, openPartySlot, searchKey, validName } from "../utils/pokemon.ts";
import { trackCommand, type Loss } from "./command.ts";

const levelMark = /(?:^|\s)(?:level|lvl?|l\s+v)\s*[.:]?\s*(\d{1,3})(?!\d)/i;
const health = /(?:^|\s)(?:hp\s*[:.]?\s*)?(\d{1,4})\s*\/\s*(\d{1,4})(?!\d)/i;
const condition = /(?:^|\s)(?:fnt|fainted|0\s*hp)(?:$|\s)/i;
const statusOnly = /^(?:(?:hp\s*[:.]?\s*)?\d{1,4}\s*\/\s*\d{1,4}|fnt|fainted|0\s*hp)$/i;

export const maxScreenText = 4096;
export const onScreen = (run: Run, m: Member) => !m.details?.hidden && !deathFor(run, m.id) &&
  !run.boxes.some((b) => b.id === locationOf(m) && isDead(b));

type Suggestion = { member?: string; species?: string; name?: string; level?: number; warning?: string };
function match(run: Run, names: string[], label: string, level: number): Suggestion {
  const key = searchKey(label);
  const species = names.filter((s) => key && searchKey(s) === key);
  const matches = run.members.filter((m) => key && (searchKey(m.name) === key || searchKey(m.species) === key));
  const [member] = matches;
  // Don't guess between copies, or confuse one Pokémon's nickname with a
  // different species. Even a single match still goes through review.
  if (matches.length > 1 || species.length > 1 ||
    (member && species.length && searchKey(member.species) !== key))
    return { warning: "More than one possible match. Choose a Pokémon." };
  if (member) {
    if (!onScreen(run, member)) return { warning: "Check this match. A hidden or fallen Pokémon can’t be updated." };
    return {
      member: member.id,
      ...(member.level > level && { warning: "Read Lv. " + level + ". Keeping Lv. " + member.level + ".", level: member.level }),
    };
  }
  if (species.length) return { species: species[0] };
  return { name: cut(label, maxName), warning: "Choose a Pokémon or enter a new species." };
}

// A screenshot is partial, noisy evidence. Read only explicit level markers.
// A status on its own line belongs only to the preceding recognized row.
export function screenDraft(run: Run, raw: unknown) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > maxScreenText)
    throw new ApiError("Enter up to 4,096 characters of party text.", 422);
  const lines = raw.split(/\r\n?|\n/).map((s) => s.trim().replace(/[|\t]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const names = rosterNames(run, schemaFor(run));
  const rows = [], ignored: string[] = [];
  for (let n = 0; n < lines.length; n++) {
    let line = lines[n];
    const at = levelMark.exec(line);
    const level = Number(at?.[1]);
    if (!at || !isLevel(level) || rows.length === 6) { ignored.push(line); continue; }
    let label = line.slice(0, at.index).replace(/^[^A-Za-z0-9À-ž]+|[\s:·,]+$/g, "");
    if (!label && n && ignored.at(-1) === lines[n - 1] && validName(lines[n - 1]) &&
      !statusOnly.test(lines[n - 1]) && !levelMark.test(lines[n - 1])) {
      label = ignored.pop()!;
      line = label + " " + line;
    }
    if (!label || label.length > 64) { ignored.push(line); continue; }
    if (!health.test(line) && !condition.test(line) && statusOnly.test(lines[n + 1] ?? ""))
      line += " " + lines[++n];
    const tail = line.slice(line.search(levelMark));
    const stats = health.exec(tail);
    const hp = Number(stats?.[1]), maxHp = Number(stats?.[2]);
    const valid = maxHp > 0 && hp <= maxHp;
    rows.push({
      text: line, label, level, ...(valid && { hp, maxHp }),
      possibleLoss: valid ? hp === 0 : !stats && condition.test(tail),
      ...match(run, names, label, level),
    });
  }
  return { base: trackingBase(run), rows, ignored };
}

export type ScreenDraft = ReturnType<typeof screenDraft>;
type Result = { member: string; name: string; species: string; level: number; before?: number; slot: number; loss: boolean };

// Match only by the IDs explicitly accepted in the review. A crop cannot
// establish the order or completeness of a party, or where someone was met.
export function screenReview(run: Run, base: unknown, rows: unknown) {
  if (trackingBase(run) !== base) throw new ApiError("The run changed. Check the team text again.", 409);
  if (!Array.isArray(rows) || !rows.length || rows.length > 6)
    throw new ApiError("Choose one to six Pokémon.", 422);
  const parts: UpdateParts = {};
  const added: Added[] = [], deaths: Loss[] = [], items: Result[] = [];
  const seen = new Set<string>();
  const names = rosterNames(run, schemaFor(run));
  const box = run.boxes.find((b) => !isDead(b));
  for (const row of rows) {
    object(row, ["member", "species", "name", "level", "loss", "cause"]);
    const { member, species, name, level, loss = false, cause } = row;
    if (!isLevel(level) || typeof loss !== "boolean" || (cause !== undefined && (!loss || !validCause(cause))))
      throw new ApiError("Check the level and cause of death.", 422);
    let id: string;
    if (member !== undefined) {
      if (typeof member !== "string" || seen.has(member) || species !== undefined || name !== undefined)
        throw new ApiError("Choose each existing Pokémon once and leave its identity unchanged.", 422);
      const m = run.members.find((m) => m.id === member);
      if (!m) throw new ApiError("Unknown Pokémon.", 404);
      if (!onScreen(run, m)) throw new ApiError("Can’t update a hidden or fallen Pokémon.", 409);
      if (level < m.level) throw new ApiError("A screenshot can’t lower a recorded level.", 422);
      seen.add(member);
      id = member;
      if (level !== m.level) (parts.members ??= []).push({ id, values: { level }, base: "" });
      items.push({ member, name: m.name, species: m.species, before: m.level, level, slot: m.slot, loss });
    } else {
      if (!validName(species) || (name !== undefined && !validName(name)) || (run.strict && !names.includes(species)))
        throw new ApiError("Check the new species and nickname for this game.", 422);
      const mon = splitForm(species);
      const slot = loss ? 0 : openPartySlot([...run.members, ...added], run.partySize);
      if (!slot && !loss && !box && !parts.boxes) parts.boxes = [{ id: crypto.randomUUID(), name: "Boxed" }];
      const where = box?.id ?? parts.boxes?.[0].id;
      id = crypto.randomUUID();
      const next = { id, slot, name: name ?? mon.species, species: mon.species, level,
        ...(mon.form && { details: { form: mon.form } }), ...(!slot && where && where !== "0" && { box: where }) };
      added.push(next);
      items.push({ member: id, name: next.name, species, level, slot, loss });
    }
    if (loss) deaths.push({ member: id, ...(typeof cause === "string" && { cause }) });
  }
  if (added.length) parts.added = added;
  const edit = added.length || parts.members || deaths.length ? trackCommand(run, parts, deaths) : null;
  if (edit) command(run, structuredClone(edit)); // Exercise the same guards as a real submission.
  return { items, command: edit };
}

export function readScreen(run: Run, data: unknown) {
  if (run.deleted) throw new ApiError("Restore this run before reading a team.", 409);
  object(data, ["text", "rows", "base"]);
  if ("text" in data) {
    object(data, ["text"]);
    return screenDraft(run, data.text);
  }
  return screenReview(run, data.base, data.rows);
}
