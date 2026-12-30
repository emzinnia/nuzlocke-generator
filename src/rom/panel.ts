import { matchGameBuild, type RomOptions } from "./reader.mjs";
import { inspectGameRom, romReader } from "./integration.ts";
import type { GameDefinition } from "../game-definition.ts";
import { games } from "../games.ts";
import { action, el, group, hint, text } from "../creator/fields.ts";

function offset(s: string) {
  if (!s) return undefined;
  if (/^off$/i.test(s)) return false;
  if (!/^(?:\d+|0x[\da-f]+)$/i.test(s)) throw Error("Use a decimal or hex file offset, or off to skip this table.");
  return Number(s);
}

export function romPicker(dialog: HTMLDialogElement, serial: () => number, begin: () => void, load: (draft: GameDefinition) => void,
  match: (result: Awaited<ReturnType<typeof matchGameBuild>>) => void) {
  const host = dialog.querySelector<HTMLElement>("#definition-rom")!;
  const status = el("div", "", "rom-read-status");
  status.setAttribute("role", "status");
  const picker = el("input");
  picker.type = "file";
  picker.id = "definition-cartridge";
  picker.accept = ".gba";
  picker.ariaLabel = "GBA game file";
  picker.hidden = true;
  const choose = action("Choose GBA file…", () => picker.click());
  const block = el("details");
  const tweaks = el("details");
  const info = el("details");
  let levels = "", evolutions = "";
  tweaks.append(el("summary", "Optional table offsets"), hint(
    "Leave blank to try the original layouts. Use decimal or hexadecimal file positions, or type off. Choose the file again after changing them."),
    group(text("Level moves", "", s => levels = s, "Auto"), text("Evolutions", "", s => evolutions = s, "Auto")));
  block.append(el("summary", "Read a local GBA file · Experimental"),
    hint("English Emerald, FireRed or LeafGreen layouts, 16–32 MiB. Only the Pokédex and moves are read. Expanded games can use different tables."),
    hint("The file and fingerprint stay on this device. Using the game shares the reviewed tables with anyone who can see your run."),
    tweaks, choose, picker);
  host.replaceChildren(block, status);
  let ticket = 0;
  function reset() {
    ticket++;
    status.replaceChildren();
    choose.disabled = false;
  }
  picker.onchange = async () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    begin();
    const start = serial(), current = ticket;
    const fresh = () => start === serial() && ticket === current && dialog.open;
    try {
      if (file.size < romReader.minBytes || file.size > romReader.maxBytes) throw Error("Choose a 16–32 MiB .gba file.");
      const options: RomOptions = { levels: offset(levels), evolutions: offset(evolutions) };
      choose.disabled = true;
      status.textContent = "Checking local tables…";
      const bytes = await file.arrayBuffer();
      if (!fresh()) return;
      const data = new Uint8Array(bytes);
      const found = await matchGameBuild(data);
      if (!fresh()) return;
      if (found.games.length) {
        choose.disabled = false;
        block.open = false;
        status.replaceChildren();
        match(found);
        return;
      }
      const result = await inspectGameRom(data, options);
      if (!fresh()) return;
      const { definition, base, code, revision, fingerprint, addresses, warnings } = result;
      load(definition);
      choose.disabled = false;
      block.open = false;
      info.open = false;
      info.replaceChildren(el("summary", "Local file details"),
        el("p", "SHA-256 · " + fingerprint), el("p", Object.entries(addresses)
          .map(([key, n]) => key + " 0x" + n.toString(16).toUpperCase()).join(" · ")));
      status.replaceChildren(el("strong", games[base].name + " layout · " + code + " · revision " + revision),
        el("p", "Check the tables below. Choose Edit game to set the hack name and version before sharing."),
        ...warnings.map(s => el("p", s, "rom-warning")), info);
    } catch (e) {
      if (!fresh()) return;
      choose.disabled = false;
      status.replaceChildren(el("p", e instanceof Error ? e.message : "Couldn’t read this file.", "rom-warning"));
      status.scrollIntoView({ block: "nearest" });
    }
  };
  return reset;
}
