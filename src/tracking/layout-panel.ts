import { action, el, field, group, hint } from "../creator/fields.ts";
import { gameName } from "../games.ts";
import { backupFailure, backupSuccess } from "../game-save-backups.ts";
import { downloadFile } from "../result.ts";
import { hexAddress, layoutPair } from "./layout-pair.ts";
import { checkLayout, decodeLayout, exampleLayout, exampleMemoryLayout, exampleSample, layoutFormat, type ByteField, type PartyLayout, type SlotField } from "../rom/layout.mjs";
import type { Tracker } from "./controller.ts";
import "./layout.css";

type FormField = () => Record<string, string> | undefined;
const slotNames: [SlotField, string][] = [
  ["id", "Unique ID"], ["species", "Species"], ["level", "Level"], ["owner", "Original trainer"],
  ["hp", "HP"], ["maxHp", "Max HP"], ["item", "Item"], ["move1", "Move 1"], ["move2", "Move 2"],
  ["move3", "Move 3"], ["move4", "Move 4"],
];
const value = (raw?: string | number) => {
  const input = el("input");
  input.type = "text";
  input.spellcheck = false;
  input.value = raw === undefined ? "" : String(raw);
  return input;
};
function options(initial: string, names: string[][]) {
  const select = el("select");
  for (const [key, name] of names) select.add(new Option(name ?? key, key));
  select.value = initial;
  return select;
}

const section = (label: string, help: string) => {
  const box = el("details");
  box.append(el("summary", label), hint(help));
  return box;
};
function row(box: HTMLElement, name: string, f?: ByteField, required = false): FormField {
  const at = value(f?.at);
  const size = options(String(f?.width ?? 1), [["1"], ["2"], ["4"]]);
  const mask = value(f?.mask === undefined ? "" : "0x" + f.mask.toString(16));
  at.placeholder = required ? "Required" : "Off";
  mask.placeholder = "All bits";
  at.ariaLabel = name + " offset";
  size.ariaLabel = name + " width";
  mask.ariaLabel = name + " mask";
  const line = el("div", "", "layout-row");
  line.append(el("span", name + (required ? " *" : "")), at, size, mask);
  box.append(line);
  return () => {
    if (!at.value.trim() && !required && !mask.value.trim()) return;
    return { at: at.value.trim(), width: size.value, ...(mask.value.trim() && { mask: mask.value.trim() }) };
  };
}

function labels(box: HTMLElement, title: string, input?: PartyLayout["species"]) {
  const table = el("textarea");
  table.rows = 4;
  table.spellcheck = false;
  table.value = Object.entries(input ?? {}).map(([id, label]) =>
    id + " = " + (typeof label === "string" ? label : label.name + " | " + label.form)).join("\n");
  table.placeholder = "1 = " + (title === "Species IDs" ? "Mudkip" : title === "Move IDs" ? "Tackle" : "Potion");
  box.append(field(title, table));
  return () => {
    const entries = new Map<string, unknown>();
    for (const line of table.value.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const match = line.match(/^\s*(\d+|0x[\da-f]+)\s*=\s*([^|]+?)(?:\s*\|\s*(.+?))?\s*$/i);
      if (!match) throw Error(title + " · use one ID = name per line.");
      const [, key, name, form] = match;
      if (entries.has(key)) throw Error(title + " · duplicate ID " + key + ".");
      entries.set(key, form ? { name, form } : name);
    }
    return entries.size ? Object.fromEntries(entries) : undefined;
  };
}

function slotHeader(box: HTMLElement) {
  const header = el("div", "", "layout-row layout-columns");
  header.append(...["Field", "Offset", "Bytes", "Mask"].map(n => el("span", n)));
  box.append(header);
}

function layoutForm(root: HTMLElement, base: PartyLayout, blank: boolean, setup: HTMLButtonElement) {
  const name = value(base.name);
  const version = value(base.version);
  const platform = options(base.platform, ["GB", "GBC", "GBA", "DS", "Other"].map(s => [s]));
  const source = options(base.source, [["file", "Save file"], ["ewram", "mGBA · EWRAM"], ["iwram", "mGBA · IWRAM"]]);
  const code = value(base.code);
  code.placeholder = "TEST";
  const address = value(base.address && hexAddress(base.address));
  const order = options(base.order, [["le", "Little endian"], ["be", "Big endian"]]);
  const bytes = value(blank ? undefined : base.bytes), start = value(blank ? undefined : base.start);
  const stride = value(blank ? undefined : base.stride), limit = value(base.limit);
  const first = value(blank ? undefined : base.boxes?.start), slots = value(blank ? undefined : base.boxes?.slots);
  const file = section("Source and party", "Use decimal numbers or 0x hex. Offsets start at zero within the file or selected range. Leave both PC fields empty for just the party.");
  file.open = blank;
  const size = field("File size in bytes", bytes);
  const memory = el("div");
  const range = hint("");
  memory.append(group(field("GBA game code", code), field("Start address", address)), range);
  function showSource() {
    const live = source.value !== "file";
    memory.hidden = setup.hidden = !live;
    if (live) {
      platform.value = "GBA";
      const [first, last] = layoutFormat.regions[source.value as "ewram" | "iwram"];
      address.placeholder = hexAddress(first);
      range.textContent = "Choose up to 4,096 bytes within " + hexAddress(first) + "–" + hexAddress(last) + ".";
    }
    platform.disabled = live;
    const label = live ? "Window size in bytes" : "File size in bytes";
    bytes.ariaLabel = label;
    size.querySelector("span")!.textContent = label;
  }
  source.onchange = () => { showSource(); file.open = true; };
  showSource();
  file.append(group(field("Platform", platform), field("Byte order", order)),
    group(size, field("Party start", start)), group(field("Bytes per slot", stride), field("Max party", limit)),
    group(field("PC start", first), field("PC slots", slots)));
  const header = section("Header fields", "Offsets from the start of the sample. A signature checks a known value. Badge flag 1 starts at the lowest bit.");
  slotHeader(header);
  const count = row(header, "Party count", blank ? undefined : base.count, true);
  const trainer = row(header, "Trainer ID", blank ? undefined : base.trainer);
  const badges = row(header, "Badge flags", blank ? undefined : base.badges);
  const check = row(header, "Signature", blank ? undefined : base.check);
  const expected = value(blank ? undefined : base.check?.value);
  header.append(field("Expected signature", expected));
  const slot = section("Pokémon fields", "Offsets within each record. * Required. Use a persistent ID, never the party position. Leave optional offsets blank to omit them.");
  slotHeader(slot);
  const fields = slotNames.map(([key, title]) => [key, row(slot, title, blank ? undefined : base.fields[key],
    ["id", "species", "level"].includes(key))] as const);
  const tables = section("Species, items and moves", "Use one ID = name per line. For a form, use ID = species | form. Zero means empty.");
  const species = labels(tables, "Species IDs", blank ? undefined : base.species);
  const items = labels(tables, "Item IDs", blank ? undefined : base.items);
  const moves = labels(tables, "Move IDs", blank ? undefined : base.moves);
  root.replaceChildren(group(field("Game name", name), field("Version", version)), field("Data source", source), memory, file, header, slot, tables);
  return () => {
    const signature = check();
    const input = {
      format: layoutFormat.format, schema: layoutFormat.schema, source: source.value, name: name.value.trim(),
      ...(source.value !== "file" && { address: address.value.trim(), code: code.value.trim().toUpperCase() }),
      version: version.value.trim(), order: order.value, platform: platform.value, bytes: bytes.value.trim(),
      start: start.value.trim(), stride: stride.value.trim(), limit: limit.value.trim(), count: count(),
      ...(signature || expected.value.trim() ? { check: { ...signature, value: expected.value.trim() } } : {}),
      trainer: trainer(), badges: badges(),
      ...(first.value.trim() || slots.value.trim() ? { boxes: { start: first.value.trim(), slots: slots.value.trim() } } : {}),
      fields: Object.fromEntries(fields.flatMap(([key, get]) => {
        const f = get();
        return f ? [[key, f]] : [];
      })),
      species: species(), items: items(), moves: moves(),
    };
    return checkLayout(input);
  };
}

export function layoutPanel(dialog: HTMLDialogElement, body: HTMLElement, actions: HTMLElement, tracker: Tracker, restored?: PartyLayout) {
  const { api } = tracker;
  const run = tracker.current()!.run;
  const target = [run.id, run.gameVersion].join(":");
  const title = el("div", "", "tracking-intro");
  title.append(el("h3", "Custom party layout"), hint("Read plain, fixed-size records from a file or mGBA. Choose a layout for " +
    gameName(run) + ". All bytes stay on this device. Only reviewed changes sync."));
  const host = el("div", "", "layout-editor");
  const form = el("div", "", "layout-form");
  const status = el("div", "", "layout-status");
  status.setAttribute("role", "status");
  const backup = el("p", "", "tracking-help");
  backup.hidden = true;
  let backupId: string | null | undefined;
  const preview = el("div", "", "layout-preview");
  const pairing = el("div", "", "layout-pair");
  const setup = action("Set up mGBA", () => guard(() => layoutPair(pairing, read(), tracker)));
  const open = el("input"), sample = el("input");
  open.type = sample.type = "file";
  open.ariaLabel = "Layout JSON";
  sample.ariaLabel = "Sample bytes";
  open.accept = ".json,application/json";
  open.hidden = sample.hidden = true;
  let serial = 0;
  let bytes: Uint8Array | undefined;
  let demo = false;
  let read: () => PartyLayout;
  let checked: PartyLayout | undefined;
  const refresh = action("Preview bytes", () => guard(inspect));
  const review = action("Review changes", () => guard(() => {
    if (checked && bytes && !demo) tracker.connectLayout(bytes, checked, backupId);
  }));
  review.className = "primary";
  function clear() {
    serial++;
    checked = undefined;
    pairing.replaceChildren();
    preview.replaceChildren();
    status.textContent = "";
    review.disabled = true;
    refresh.disabled = !bytes;
  }
  function guard(fn: () => void) {
    try {
      const r = tracker.current()?.run;
      if (!r || [r.id, r.gameVersion].join(":") !== target) throw Error("Reopen the layout for the current game.");
      fn();
    } catch (e) {
      clear();
      status.textContent = (e as Error).message;
      status.scrollIntoView({ block: "nearest" });
    }
  }
  function inspect() {
    clear();
    if (!bytes) return;
    const layout = read();
    const decoded = demo ? decodeLayout(bytes, layout) : api.readLayout(bytes, layout);
    const { fields: rows, frame, trainerId } = decoded;
    const badges = frame.badges;
    const heading = [demo ? "Example only" : "Sample", bytes.length + " bytes",
      trainerId && "ID " + trainerId, Array.isArray(badges) && badges.length + " badges"].filter(Boolean).join(" · ");
    const team = el("div", "", "layout-party");
    for (const m of frame.party) {
      const card = el("div");
      card.append(el("strong", m.species + (m.form ? " · " + m.form : "")),
        el("span", "Lv. " + m.level + (m.hp === undefined ? "" : " · " + m.hp + "/" + m.maxHp + " HP")));
      if (m.hp === 0) card.append(el("small", "Check possible loss"));
      team.append(card);
    }
    const details = section("Decoded bytes", "The sample offset, raw bytes and value after applying the mask.");
    const table = el("table");
    const header = table.createTHead().insertRow();
    for (const text of ["Field", "Offset", "Bytes", "Value"]) header.append(el("th", text));
    const data = table.createTBody();
    for (const row of rows) {
      const line = data.insertRow();
      for (const value of [row.name, "0x" + row.at.toString(16), row.hex, String(row.value)])
        line.insertCell().textContent = value;
    }
    details.append(table);
    preview.append(el("strong", heading), team);
    if (frame.bench) preview.append(hint(frame.bench.length + " in PC · Stored together in Boxed."));
    if (demo) preview.append(hint("Try changing a field. Choose your own sample to review a run update."));
    preview.append(details);
    checked = layout;
    review.disabled = demo;
    preview.scrollIntoView({ block: "nearest" });
  }
  function load(layout: PartyLayout, blank = false) {
    backup.hidden = true;
    backupId = undefined;
    bytes = undefined;
    demo = false;
    clear();
    read = layoutForm(form, layout, blank, setup);
  }
  function example(live = false) {
    load(live ? exampleMemoryLayout() : exampleLayout());
    bytes = exampleSample();
    demo = true;
    inspect();
  }
  function save() {
    const profile = read();
    const raw = new Blob([JSON.stringify(profile, null, 2) + "\n"], { type: "application/json" });
    downloadFile(raw.size <= layoutFormat.maxBytes ? raw : new Blob([JSON.stringify(profile)], { type: "application/json" }),
      "party.layout.json");
  }
  function choose(input: HTMLInputElement, profile: boolean) {
    input.onchange = async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file) return;
      backup.hidden = true;
      backupId = undefined;
      bytes = undefined;
      demo = false;
      clear();
      const at = serial;
      const active = () => serial === at && dialog.open && host.isConnected;
      try {
        if (file.size > (profile ? layoutFormat.maxBytes : layoutFormat.maxSample))
          throw Error(profile ? "Choose a layout up to 512 KiB." : "Choose a file up to 16 MiB.");
        const b = new Uint8Array(await file.arrayBuffer());
        const id = profile ? undefined : await tracker.keepSample(b, file.name);
        if (!active()) return;
        if (id !== undefined) {
          backupId = id;
          backup.hidden = false;
          backup.role = id ? "status" : "alert";
          backup.textContent = id ? backupSuccess : backupFailure;
        }
        guard(() => {
          if (profile) load(checkLayout(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(b))));
          else { bytes = b; inspect(); }
        });
      } catch (e) {
        if (active()) guard(() => { throw e; });
      }
    };
  }
  choose(open, true);
  choose(sample, false);
  form.oninput = clear;
  const blank = () => load({ ...exampleLayout(), name: gameName(run), version: run.customGame?.definition?.version ?? "1.0" }, true);
  const duplicate = () => {
    const old = read();
    load({ ...old, name: old.name.slice(0, 57).trimEnd() + " (copy)" });
  };
  const tools = group(action("Start blank", blank), action("Example", () => guard(example)),
    action("mGBA example", () => guard(() => example(true))),
    action("Open layout…", () => open.click()), action("Duplicate", () => guard(duplicate)),
    action("Download layout", () => guard(save)));
  const readTools = group(action("Choose sample…", () => sample.click()), refresh, setup);
  tools.classList.add("layout-tools");
  readTools.classList.add("layout-tools");
  host.append(tools, form, open, sample, readTools, backup, status, preview, pairing);
  body.append(title, host);
  actions.append(review);
  if (restored) load(restored);
  else blank();
  return () => { serial++; bytes = undefined; };
}
