import { evolutionLine } from "./evolutions.ts";
import { areasFor } from "./areas.ts";
import { isDead, type Box } from "./box.ts";
import { detailIssues, fixedGender, schemaFor, strictIssue } from "./game-schema.ts";
import { isCarriedDeath, isGuided, journeyFor, splitForm, validEntry, validJournal, validTeam, type Winner, type Entry } from "./journey.ts";
import { copyInOrder, memberById, memberPosition } from "./positions.ts";
import { isDetail, validDetails, type DetailKey, type Details } from "./profile.ts";
import { apply, deathFor, locationOf, isUUID, record, valid, type Run } from "./run.ts";
import { maxBoxes } from "./save.ts";
import { validTrainerField, type TrainerKey } from "./trainer.ts";
import { isLevel, isSlot, maxPartySize, maxRoster, partyLimit, validName } from "./utils/pokemon.ts";

// Many changes to a run as one edit, so they apply, conflict and undo together.
export type Values = Partial<Record<DetailKey, string>> & {
  name?: string;
  species?: string;
  level?: number;
  // A party slot, or a box's ID.
  slot?: number | string;
};
export type Added = { id: string; species: string; name: string; level: number; slot: number; box?: string; details?: Details };
export type UpdateParts = {
  boxes?: Pick<Box, "id" | "name">[];
  members?: { id: string; values: Values; base: string }[];
  added?: Added[];
  entries?: Entry[];
  teams?: { win: string; team: Winner[] }[];
  catches?: { skip: string; member: string; species: string; method: string; level: number }[];
  trainer?: { key: TrainerKey; value: string; base: string }[];
};
export type Update = { action: "update"; id: string; runId: string; bulk?: string; tracking?: string; speciesEdit?: true } & UpdateParts;

// Server revisions change when offline edits are acknowledged. Compare the versions
// the player actually reviewed instead. Keep the marker small even for a full PC.
// This is a change detector. Access, field versions and destinations are checked separately.
export function trackingBase(run: Run) {
  const versions = (items: Record<string, string> = {}) => Object.entries(items).filter(([, id]) => id).sort();
  const data = JSON.stringify([
    run.titleVersion, run.gameVersion, run.rulesVersion, run.partyVersion, versions(run.trainerVersions),
    run.boxes.map((b) => [b.id, b.version]), run.members.map((m) => [m.id, versions(m.versions)]),
    run.journal?.map((e) => e.id) ?? [], run.activity[0]?.id,
  ]);
  let a = 0x811c9dc5, b = 0;
  for (let i = 0; i < data.length; i++) {
    a = Math.imul(a ^ data.charCodeAt(i), 0x01000193);
    b = (Math.imul(b, 31) + data.charCodeAt(i)) | 0;
  }
  return [run.id, a >>> 0, b >>> 0].join("/");
}

// A reviewed destination may have changed its name or role while offline.
// Only guard the places the edit uses. Other boxes can change independently.
export function bulkBase(run: Run, members: NonNullable<Update["members"]>) {
  const locations = new Set(members.map((m) => m.values.slot).filter((v) => v !== undefined));
  const destinations = new Map(run.boxes.map((b) => [b.id, b.version]));
  const versions = [...locations].map((id) => typeof id === "string" ? destinations.get(id) : run.partyVersion);
  // Never auto-rename a member who gained a species-matching nickname since review.
  const followsSpecies = members.filter(({ values }) => values.species !== undefined && values.name === undefined)
    .map(({ id }) => {
      const m = memberById(run, id);
      return m && m.name === m.species;
    });
  return JSON.stringify([versions, followsSpecies]);
}

export const valuesBase = (run: Run, id: string, values: Values) => {
  const versions: Record<string, string | undefined> = memberById(run, id)?.versions ?? {};
  return Object.keys(values).map((key) => versions[key] ?? "").join(",");
};
const lists = ["boxes", "members", "added", "entries", "catches", "teams", "trainer"] as const;
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const uuidOrNone = (id: string) => id === "" || isUUID(id);

export function validUpdate(change: Update) {
  if (!isUUID(change.id) || !isUUID(change.runId) && change.runId !== "red") return false;
  if (!lists.every((key) => change[key] === undefined || (Array.isArray(change[key]) && change[key].every((item) => !!item && typeof item === "object")))) return false;
  const { boxes = [], members = [], added = [], entries = [], trainer = [] } = change;
  if (!lists.some((key) => change[key]?.length) || added.length > maxRoster || members.length > maxRoster) return false;
  if (change.speciesEdit !== undefined) {
    const values = members[0]?.values;
    if (change.speciesEdit !== true || change.tracking !== undefined || change.bulk !== undefined ||
        members.length !== 1 || lists.some((key) => key !== "members" && change[key] !== undefined) ||
        !values || Object.keys(values).length !== 2 || !Object.hasOwn(values, "species") || !Object.hasOwn(values, "gender")) return false;
  }
  if (change.tracking !== undefined && (typeof change.tracking !== "string" || change.tracking.length > 100 ||
    change.bulk !== undefined || change.catches !== undefined)) return false;
  if (change.bulk !== undefined && (typeof change.bulk !== "string" || !members.length ||
    lists.some((key) => key !== "members" && change[key] !== undefined))) return false;
  if (!unique([...boxes, ...members, ...added].map((x) => x.id)) || !unique(trainer.map((t) => t.key))) return false;
  return (
    boxes.every((b) => isUUID(b.id) && valid({ id: change.id, member: b.id, field: "name", value: b.name, base: "" })) &&
    members.every(({ id, values, base }) => {
      const fields = values && typeof values === "object" ? (Object.entries(values) as [keyof Values, string | number][]) : [];
      return (
        fields.length > 0 &&
        typeof base === "string" &&
        base.split(",").length === fields.length &&
        base.split(",").every(uuidOrNone) &&
        fields.every(([field, value]) =>
          (isDetail(field) || ["name", "species", "level", "slot"].includes(field)) &&
          // Links belong to two Pokémon, so they change on their own.
          field !== "linkedTo" &&
          (field !== "slot" || value !== "party") &&
          (field === "slot" && value === "0" || valid({ id: change.id, runId: change.runId, member: id, field, value, base: "" })),
        )
      );
    }) &&
    added.every((m) =>
      isUUID(m.id) && validName(m.species) && validName(m.name) && isLevel(m.level) && isSlot(m.slot, maxPartySize) &&
      (m.box === undefined || (!m.slot && isUUID(m.box))) &&
      (m.details === undefined || (validDetails(m.details) && !m.details.linkedId)),
    ) &&
    unique((change.teams ?? []).map((t) => t.win)) &&
    (change.teams ?? []).every((t) => isUUID(t.win) && validTeam(t.team)) &&
    unique((change.catches ?? []).flatMap((c) => [c.skip, c.member])) &&
    (change.catches ?? []).every((c) => isUUID(c.skip) && isUUID(c.member) &&
      validName(c.species) && validName(c.method) && isLevel(c.level)) &&
    entries.every((e) => e.kind !== "death" || (change.tracking !== undefined && !isCarriedDeath(e))) &&
    validJournal(entries, new Set([...members, ...added].map((m) => m.id).concat(entries.filter((e) => e.kind === "catch").map((e) => e.id)))) &&
    trainer.every((t) => validTrainerField(t.key, t.value) && typeof t.base === "string" && uuidOrNone(t.base))
  );
}

// The run as it would be. The one given isn't touched.
export function applyUpdate(current: Run, change: Update): Run {
  const { id: version, boxes = [], members = [], added = [], entries = [], trainer = [] } = change;
  const run = { ...current, activity: current.activity.slice() };
  if (boxes.length) run.boxes = [...run.boxes, ...boxes.map(({ id, name }) => ({ id, name, version: "" }))];
  if (members.length || added.length) run.members = added.length ? current.members.slice() : copyInOrder(current.members);
  // Everyone leaves their place before anyone takes one, so two can trade.
  for (const { id, values } of members) {
    const at = memberPosition(current.members, id);
    if (at < 0) continue;
    const m = (run.members[at] = structuredClone(current.members[at]));
    if (values.slot === undefined) continue;
    m.slot = 0;
    delete m.box;
  }
  for (const { id, values } of members) {
    const at = memberPosition(current.members, id);
    if (at < 0) continue;
    const m = run.members[at];
    for (const [field, value] of Object.entries(values) as [keyof Values, string | number][]) {
      if (field !== "slot") apply(run, { id: version, runId: run.id, member: id, field, value, base: "" });
      else if (typeof value === "number") m.slot = value;
      else if (value !== "0") m.box = value;
      m.versions[field] = version;
    }
  }
  for (const { id, species, name, level, slot, box, details } of added)
    run.members.push({
      id,
      species,
      name,
      level,
      slot,
      ...(box && { box }),
      ...(details && Object.keys(details).length && { details: { ...details } }),
      versions: { name: "", level: "", slot: "", species: "" },
    });
  // Replace the skip in place. A catch shares its ID with its existing roster member.
  if (change.catches?.length) {
    const fixes = new Map(change.catches.map((c) => [c.skip, c]));
    run.journal = run.journal?.map((entry) => {
      const fix = fixes.get(entry.id);
      if (!fix || entry.kind !== "skip") return entry;
      const { member, species, level, method } = fix;
      return { ...entry, id: member, kind: "catch", species, level, method };
    });
  }
  if (change.teams?.length) {
    const teams = new Map(change.teams.map((t) => [t.win, t.team]));
    run.journal = run.journal?.map((e) => {
      const team = teams.get(e.id);
      return team && e.kind === "win" && !e.team ? { ...e, team: structuredClone(team) } : e;
    });
  }
  if (entries.length) run.journal = [...(run.journal ?? []), ...structuredClone(entries)];
  if (change.tracking !== undefined) {
    for (const e of entries) for (const id of e.deaths ?? []) {
      const m = memberById(run, id);
      // Only rows owned by this edit can be marked dead.
      if (m && m !== memberById(current, id)) m.versions.cause = version;
    }
  }
  if (trainer.length) {
    run.trainer = { ...run.trainer };
    run.trainerVersions = { ...run.trainerVersions };
    for (const { key, value } of trainer) {
      if (value) run.trainer[key] = value;
      else delete run.trainer[key];
      run.trainerVersions[key] = version;
    }
    if (!Object.keys(run.trainer).length) delete run.trainer;
  }
  if (change.speciesEdit) return run; // The species edit already recorded the evolution.
  run.activity = current.activity.slice();
  const parts = [members.length && `${members.length} updated`, added.length && `${added.length} added`].filter(Boolean);
  record(run, version, parts.length ? "Pokémon: " + parts.join(", ") : "Updated the run");
  return run;
}

export function updateConflicts(run: Run, change: Update) {
  const { boxes = [], members = [], added = [], entries = [], trainer = [] } = change;
  if (run.deleted) return true;
  if (change.tracking !== undefined && change.tracking !== trackingBase(run)) return true;
  if (change.bulk !== undefined && change.bulk !== bulkBase(run, members)) return true;
  if (members.some((m) => !memberById(run, m.id) || valuesBase(run, m.id, m.values) !== m.base)) return true;
  if (trainer.some((t) => (run.trainerVersions?.[t.key] ?? "") !== t.base)) return true;
  if (added.some((m) => memberById(run, m.id)) || run.members.length + added.length > maxRoster) return true;
  if (boxes.some((b) => run.boxes.some((other) => other.id === b.id)) || run.boxes.length + boxes.length > maxBoxes) return true;
  const next = applyUpdate(run, change);
  const known = new Set(next.boxes.map((b) => b.id));
  const slots = next.members.map((m) => m.slot).filter(Boolean);
  if (slots.some((slot) => slot > partyLimit(next)) || new Set(slots).size !== slots.length || next.members.some((m) => m.box && !known.has(m.box))) return true;
  if (change.tracking !== undefined) {
    const losses = entries.flatMap((e) => e.deaths ?? []);
    const fallen = new Set(next.boxes.filter(isDead).map((b) => b.id));
    const moved = new Set([
      ...members.filter((m) => fallen.has(String(m.values.slot))).map((m) => m.id),
      ...added.filter((m) => !m.slot && fallen.has(m.box ?? "0")).map((m) => m.id),
    ]);
    if (!unique(losses) || moved.size !== losses.length || losses.some((id) => {
      const old = memberById(run, id);
      return !moved.has(id) || deathFor(run, id) || (old && fallen.has(locationOf(old)));
    })) return true;
  }
  if (!entries.length && !change.catches?.length && !change.teams?.length) return false;
  // A save can supply a new or missing team and add its Pokémon in the same edit.
  const incompatible = ({ member, species }: Winner) => {
    const m = memberById(next, member);
    return !m || !evolutionLine(m.species, run).has(species);
  };
  if (entries.some((e) => e.team?.some(incompatible))) return true;
  for (const { win, team } of change.teams ?? []) {
    const entry = run.journal?.find((e) => e.id === win);
    if (entry?.kind !== "win" || entry.team || entry.opponent || team.some(incompatible)) return true;
  }
  for (const fix of change.catches ?? []) {
    const member = memberById(run, fix.member);
    const skip = run.journal?.find((e) => e.id === fix.skip);
    const caught = next.journal?.find((e) => e.id === fix.member);
    if (!member || skip?.kind !== "skip" || !caught || !validEntry(caught, run) ||
      !evolutionLine(member.species, run).has(splitForm(fix.species).species)) return true;
  }
  if (!isGuided(run) && change.tracking === undefined) return true;
  let areas: Set<string> | undefined;
  if (!entries.every((e) => {
    if (e.kind === "death" || (isGuided(run) && journeyFor(run).known.has(e.step))) return true;
    if (change.tracking === undefined) return false;
    const extra = e.kind === "note" || !!e.opponent;
    if (extra && e.step === "Run") return true;
    if (!extra && e.kind !== "miss" && e.kind !== "catch") return false;
    areas ??= new Set(areasFor(run).filter((a) => !a.hidden).map((a) => a.name));
    return areas.has(e.step);
  })) return true;
  return !validJournal(next.journal!, new Set(next.members.map((m) => m.id)));
}

// What a strict run's game doesn't allow, checked on each Pokémon as it would end up.
export function updateIssue(run: Run, change: Update): string | undefined {
  const schema = schemaFor(run);
  // An evolution can change the available abilities. Only check the two
  // edited fields, just as for an ordinary change of species.
  if (change.speciesEdit) {
    const { id, values } = change.members![0];
    if (fixedGender(schema, values.species!) !== values.gender) return "Check the new species and its gender.";
    return strictIssue(run, { id: change.id, runId: run.id, member: id, field: "species", value: values.species!, base: "" });
  }
  if (!schema) return;
  if (change.bulk !== undefined) {
    // Check the edited fields against the final row. Swapping moves or EVs can
    // temporarily exceed the limit, and untouched legacy fields must survive.
    const next = applyUpdate(run, change);
    for (const { id, values } of change.members!) {
      const member = memberById(next, id);
      const original = memberById(run, id);
      if (!member || !original) continue;
      const fields = new Set(Object.keys(values) as (keyof Values)[]);
      if ((fields.has("species") || fields.has("form") || fields.has("gender")) &&
          member.details?.ability && schema.fields.includes("ability")) fields.add("ability");
      for (const field of fields) {
        if (field === "slot" || field === "name") continue;
        const value = field === "ability" ? member.details?.ability ?? "" : values[field]!;
        let state = next;
        if (isDetail(field) && (field.endsWith(" EV") || field === "form" || field === "gender")) {
          const details = { ...member.details, [field]: original.details?.[field] };
          state = { ...next, members: [{ ...member, details }] };
        }
        const issue = strictIssue(state, { id: change.id, runId: run.id, member: id, field, value, base: "" });
        if (issue) return original.name + " · " + issue;
      }
    }
    return;
  }
  const ids = new Set([...(change.members ?? []), ...(change.added ?? [])].map((m) => m.id));
  for (const m of applyUpdate(run, change).members) {
    if (!ids.has(m.id)) continue;
    if (!schema.species.includes(m.species)) return m.species + " isn’t available in this game.";
    if (m.level > schema.maxLevel) return "Level must be between 1 and 100.";
    const { issues } = detailIssues(run, m.species, m.level, m.details ?? {});
    if (issues.length) return m.name + ": " + issues[0];
  }
}
