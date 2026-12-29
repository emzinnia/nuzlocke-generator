import { wallpapers, styles, validStyle, type BoxStyle } from "./box.ts";
import { bulkDialog } from "./bulk-dialog.ts";
import { partyDialog } from "./party-dialog.ts";
import { rosterDrag } from "./roster-drag.ts";
import { memberPosition } from "./positions.ts";
import { sheetControls } from "./sheet-controls.ts";
import { sheetGroups } from "./spreadsheet.ts";
import { locationOf, type Member, type Run } from "./run.ts";
import { maxBoxes, validBoxName } from "./save.ts";
import type { Client } from "./sync.ts";
import { openPartySlot } from "./utils/pokemon.ts";

const art = import.meta.glob<string>("./assets/img/box/*.png", { eager: true, import: "default" });
function wallpaper(key: string) {
  const url = art["./assets/img/box/" + key + ".png"] ?? key;
  return 'url("' + url + '")';
}

export function locations(buttons: ReadonlyMap<string, HTMLButtonElement>, client: () => Client) {
  const picker = document.querySelector<HTMLElement>("#picker")!;
  const addBox = document.querySelector<HTMLButtonElement>("#add-box")!;
  const sheet = sheetControls(picker, reorder);
  const party = partyDialog(client);
  const bulk = bulkDialog(client, picker, sheet);
  const select = document.querySelector<HTMLSelectElement>("#slot")!;
  const form = document.querySelector<HTMLFormElement>("#box-form")!;
  const background = form.querySelector<HTMLSelectElement>("#box-background")!;
  const inherit = form.querySelector<HTMLSelectElement>("#box-style")!;
  const url = form.querySelector<HTMLInputElement>("#box-url")!;
  for (const [key, name] of Object.entries(wallpapers)) background.add(new Option(name, key));
  background.add(new Option("Image URL…", "url"));
  for (const name of styles) inherit.add(new Option(name));
  function preview() {
    const custom = background.value === "url";
    url.closest("label")!.hidden = url.disabled = !custom;
    url.required = custom;
    form.style.setProperty("--preview", custom ? "none" : wallpaper(background.value));
  }
  background.onchange = preview;
  url.oninput = () => url.setCustomValidity("");
  const home = document.createComment("box editor");
  form.before(home);
  let inlineId: string | undefined;
  function resetEditor() {
    const trigger = picker.querySelector<HTMLElement>('summary a[aria-expanded="true"]');
    if (trigger) trigger.ariaExpanded = "false";
    inlineId = undefined;
    form.hidden = true;
    home.after(form);
    addBox.ariaExpanded = "false";
    return trigger ?? addBox;
  }
  function close() {
    resetEditor().focus({ preventScroll: true });
  }
  form.onkeydown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };
  const input = form.querySelector("input")!;
  const boxSelect = form.querySelector("select")!;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  let run: Run, member: Member;

  function move(destination: string, source = member, base = source.versions.slot) {
    if (destination === "party" && !openPartySlot(run.members, run.partySize)) return false;
    return client().change({
      id: crypto.randomUUID(),
      runId: run.id,
      field: "slot",
      member: source.id,
      value: destination === "0" ? 0 : destination,
      base,
    });
  }

  const cancelDrag = rosterDrag(picker, (button, destination) => {
    const source = run.members[memberPosition(run.members, button.dataset.member!)];
    if (source && !run.deleted && move(destination, source)) {
      button.click();
      button.scrollIntoView({ block: "nearest" });
    }
  }, place, () => !!sheet.active);
  function place(button: HTMLButtonElement, before: string | null) {
    const id = button.dataset.member!;
    const source = run.members[memberPosition(run.members, id)];
    if (!source || run.deleted || before === id) return;
    // Already there: the next one along, or already last.
    if ((button.nextElementSibling as HTMLElement | null)?.dataset.member === (before ?? undefined)) return;
    const base = source.versions.slot;
    if (client().change({ action: "order", id: crypto.randomUUID(), runId: run.id, member: id, before, base }))
      buttons.get(id)!.focus({ preventScroll: true });
  }
  picker.addEventListener("keydown", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[data-member]");
    const back = ["ArrowLeft", "ArrowUp"].includes(event.key);
    if (!button || !event.altKey || sheet.active || !(back || ["ArrowRight", "ArrowDown"].includes(event.key))) return;
    event.preventDefault();
    const sibling = back ? button.previousElementSibling : button.nextElementSibling;
    if (!(sibling instanceof HTMLElement)) return;
    const next = back ? sibling : sibling.nextElementSibling;
    place(button, next instanceof HTMLElement ? next.dataset.member! : null);
  });

  select.onchange = () => {
    const value = select.value;
    select.value = locationOf(member);
    if (value !== "new" && value !== "rename") return move(value);
    editBox(value === "rename" ? "rename" : "move");
  };
  addBox.onclick = () => (form.hidden || inlineId ? editBox("empty") : close());

  // Moving or deleting the box being edited. The first box always stays first.
  const boxActions = form.querySelector<HTMLElement>("#box-actions")!;
  const [boxUp, boxDown, boxDelete] = boxActions.querySelectorAll("button");
  const boxNote = boxActions.querySelector("small")!;
  const clearBox = form.querySelector<HTMLButtonElement>("#clear-box")!;
  clearBox.onclick = () => bulk.clear(boxSelect.value, close);
  function paintActions(id?: string) {
    const at = run.boxes.findIndex((b) => b.id === id);
    boxActions.hidden = at < 1;
    clearBox.hidden = at < 0;
    clearBox.disabled = !run.members.some((m) => locationOf(m) === id);
    boxUp.disabled = at < 2;
    boxDown.disabled = at === run.boxes.length - 1;
    boxDelete.textContent = "Delete box";
    boxNote.textContent = "";
  }
  function orderBox(step: -1 | 1) {
    const at = run.boxes.findIndex((b) => b.id === boxSelect.value);
    if (at < 1) return;
    const { id, version } = run.boxes[at];
    const before = run.boxes[step < 0 ? at - 1 : at + 2]?.id ?? null;
    client().change({ action: "order", id: crypto.randomUUID(), runId: run.id, boxId: id, before, base: version });
    paintActions(id);
    const button = step < 0 ? boxUp : boxDown;
    (button.disabled ? (step < 0 ? boxDown : boxUp) : button).focus();
    form.scrollIntoView({ block: "nearest" });
  }
  boxUp.onclick = () => orderBox(-1);
  boxDown.onclick = () => orderBox(1);
  boxDelete.onclick = () => {
    const box = run.boxes.find((b) => b.id === boxSelect.value);
    if (!box) return;
    if (boxDelete.textContent === "Delete box") {
      const count = run.members.filter((m) => m.box === box.id).length;
      boxDelete.textContent = "Confirm delete";
      boxNote.textContent = count ? `Its ${count} Pokémon will move to ${run.boxes[0].name}.` : "This box is empty.";
      return;
    }
    close();
    client().change({ action: "remove", id: crypto.randomUUID(), runId: run.id, boxId: box.id, base: box.version });
  };
  boxDelete.onblur = () => paintActions(boxSelect.value);

  function editBox(mode: "empty" | "move" | "rename", row?: HTMLDetailsElement) {
    resetEditor();
    if (row) {
      inlineId = row.dataset.location;
      row.open = true;
      row.querySelector("a")!.ariaExpanded = "true";
      row.querySelector("summary")!.after(form);
    }
    const { boxes, id: runId } = run;
    const source = mode === "move" ? member : undefined;
    boxSelect.closest("label")!.hidden = !!source || !!row;
    boxSelect.replaceChildren(
      new Option("New box", "new"),
      ...boxes.map((box) => new Option(box.name, box.id)),
    );
    boxSelect.value = mode === "rename" ? (inlineId ?? member?.box ?? "0") : "new";
    const current = () => boxes.find((b) => b.id === boxSelect.value);
    let initialName = "";
    if (mode === "empty") {
      const names = new Set(boxes.map((box) => box.name.toLowerCase()));
      let n = boxes.length + 1;
      while (names.has("box " + n)) n++;
      initialName = "Box " + n;
    }
    function fill() {
      const box = current();
      paintActions(box?.id);
      input.value = box?.name ?? initialName;
      submit.textContent = box ? "Save" : source ? "Create and move" : "Create box";
      const key = box?.style?.background ?? (box ? "route-1" : "grass-meadow");
      background.value = Object.hasOwn(wallpapers, key) ? key : "url";
      url.value = background.value === "url" ? key : "";
      url.setCustomValidity("");
      inherit.value =
        box?.style?.inheritFrom ?? (box?.name.toLowerCase() === "dead" ? "Dead" : "Boxed");
      preview();
      input.setCustomValidity("");
    }
    fill();
    boxSelect.onchange = fill;
    input.oninput = () => input.setCustomValidity("");
    form.onsubmit = (event) => {
      event.preventDefault();
      if (run.id !== runId || run.deleted) return close();
      const name = input.value.trim();
      const box = current();
      const style: BoxStyle = {
        background: background.value === "url" ? url.value.trim() : background.value,
        inheritFrom: inherit.value as BoxStyle["inheritFrom"],
      };
      if (!validStyle(style)) {
        url.setCustomValidity("Use an HTTP or HTTPS image URL without credentials.");
        url.reportValidity();
        return;
      }
      if (!validBoxName(name)) input.setCustomValidity("Enter a box name.");
      else if (
        run.boxes.some((b) => b.id !== box?.id && b.name.toLowerCase() === name.toLowerCase())
      )
        input.setCustomValidity("A box already has this name.");
      else input.setCustomValidity("");
      if (!input.reportValidity()) return;
      const id = crypto.randomUUID();
      if (
        (name !== box?.name ||
          style.background !== box?.style?.background ||
          style.inheritFrom !== box?.style?.inheritFrom) &&
        !client().change({
          action: "box",
          id,
          runId,
          boxId: box?.id,
          assign: source ? { member: source.id, base: source.versions.slot } : undefined,
          style,
          name,
          base: box?.version ?? "",
        })
      )
        return;
      close();
      if (mode === "empty")
        picker
          .querySelector('[data-location="' + (box?.id ?? id) + '"]')
          ?.scrollIntoView({ block: "nearest" });
    };
    form.hidden = false;
    addBox.ariaExpanded = String(!row);
    form.scrollIntoView({ block: "nearest" });
    input.select();
  }
  form.querySelector<HTMLButtonElement>("#box-cancel")!.onclick = () => close();

  // Move the actual buttons so keyboard and reading order follow the sort.
  // Selection and drag use member IDs, never presentation indices.
  function reorder(previous?: Run) {
    const sort = sheet.active;
    if (previous) {
      if (!sort || previous.members === run.members) return;
      if (!run.members.some((m, i) => m[sort.by] !== previous.members[i][sort.by])) return;
    }
    const focus = document.activeElement;
    for (const { members } of sheetGroups(run, sort)) {
      let next: HTMLButtonElement | null = null;
      for (let i = members.length - 1; i >= 0; i--) {
        const member = members[i];
        const index = memberPosition(run.members, member.id);
        const button = buttons.get(member.id)!;
        // For live edits only the changed rows need to move.
        const moved = !previous || !sort || member[sort.by] !== previous.members[index][sort.by];
        if (moved && button.nextElementSibling !== next) {
          cancelDrag();
          button.parentNode!.insertBefore(button, next);
        }
        next = button;
      }
    }
    if (focus instanceof HTMLButtonElement && picker.contains(focus) && document.activeElement !== focus)
      focus.focus({ preventScroll: true });
  }

  function show(next: Run, selected: Member, locationsChanged: boolean) {
    if (run?.id !== next.id || next.deleted) {
      resetEditor();
    }
    const previous = run;
    run = next;
    party.show(run);
    bulk.show(run);
    if (!form.hidden) clearBox.disabled = !run.members.some((m) => locationOf(m) === boxSelect.value);
    member = selected;
    addBox.disabled = run.boxes.length >= maxBoxes;
    // Keep selection, drag targets and folded boxes intact across ordinary edits.
    if (
      previous?.id !== run.id ||
      previous.deleted !== run.deleted ||
      previous.partySize !== run.partySize ||
      locationsChanged ||
      (previous.boxes !== run.boxes &&
        JSON.stringify(previous.boxes) !== JSON.stringify(run.boxes))
    ) {
      cancelDrag();
      const folded = new Set(
        Array.from(
          picker.querySelectorAll<HTMLDetailsElement>("details:not([open])"),
          (row) => row.dataset.location,
        ),
      );
      if (run.id !== picker.dataset.run) folded.clear();
      picker.dataset.run = run.id;
      const options = run.boxes.map((box) => new Option(box.name, box.id));
      if (run.boxes.length < maxBoxes) options.push(new Option("New box…", "new"));
      options.push(new Option("Edit box…", "rename"));
      select.replaceChildren(new Option("Party", "party"), ...options);
      const groups = document.createDocumentFragment();
      function group(id: string, name: string, members: Member[], style?: BoxStyle) {
        const row = document.createElement("details");
        row.open = !folded.has(id);
        row.dataset.location = id;
        if (id === "party" && !openPartySlot(run.members, run.partySize)) row.classList.add("full");
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", name);
        row.classList.toggle("empty", !members.length);
        const heading = document.createElement("h2");
        heading.textContent = name;
        const summary = document.createElement("summary");
        summary.append(heading);
        if (id === "party") {
          const types = document.createElement("a");
          types.href = "#team-types-dialog";
          types.id = "team-types";
          types.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <path d="M12 3l8 3v6c0 5-3.5 7.5-8 9-4.5-1.5-8-4-8-9V6zM12 3v18M4 11h16"/>
          </svg>`;
          types.dataset.tooltip = "Team types";
          types.setAttribute("aria-label", "Team types");
          types.setAttribute("aria-haspopup", "dialog");
          if (!run.deleted) summary.append(party.trigger(members.length));
          summary.append(types);
        }
        if (id !== "party" && !run.deleted) {
          const edit = document.createElement("a");
          edit.href = "#box-form";
          edit.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24"
            fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round">
            <path d="M15 5l4 4M3 21l5-1L21 7a2.83 2.83 0 0 0-4-4L4 16z"/>
          </svg>`;
          edit.dataset.tooltip = "Edit box";
          edit.ariaExpanded = String(inlineId === id);
          edit.setAttribute("aria-controls", "box-form");
          edit.setAttribute("aria-label", `Edit box ${name}`);
          edit.onclick = (event) => {
            event.preventDefault();
            if (inlineId === id && row.open) close();
            else editBox("rename", row);
          };
          summary.append(edit);
        }
        const slots = document.createElement("div");
        slots.className = "slots";
        if (style) {
          row.dataset.style = style.inheritFrom;
          slots.style.setProperty("--wallpaper", wallpaper(style.background));
        }
        for (const m of members) slots.append(buttons.get(m.id)!);
        row.append(summary, slots);
        if (inlineId === id) summary.after(form);
        groups.append(row);
      }
      for (const { id, name, members, style } of sheetGroups(run, sheet.active))
        group(id, name, members, style);
      picker.replaceChildren(groups);
      if (inlineId && !picker.contains(form)) resetEditor();
    } else reorder(previous);
    if (!member) return;
    if (picker.dataset.selection !== member.id + locationOf(member)) {
      picker.dataset.selection = member.id + locationOf(member);
      buttons.get(member.id)!.closest("details")!.open = true;
    }
    const full = !member.slot && !openPartySlot(run.members, run.partySize);
    const option = select.options[0];
    if (option.disabled !== full) {
      option.disabled = full;
      option.text = full ? "Party (full)" : "Party";
    }
    select.value = locationOf(member);
  }
  return { show, sheet };
}
