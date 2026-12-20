import { wallpapers, styles, validStyle, type BoxStyle } from "./box.ts";
import { rosterDrag } from "./roster-drag.ts";
import { locationOf, type Member, type Run } from "./run.ts";
import { maxBoxes, validBoxName } from "./save.ts";
import type { Client } from "./sync.ts";
import { boxedMembers, partyMembers, openPartySlot } from "./utils/pokemon.ts";

const art = import.meta.glob<string>("./assets/img/box/*.png", { eager: true, import: "default" });
function wallpaper(key: string) {
  const url = art["./assets/img/box/" + key + ".png"] ?? key;
  return 'url("' + url + '")';
}

export function locations(buttons: HTMLButtonElement[], client: () => Client) {
  const picker = document.querySelector<HTMLElement>("#picker")!;
  const addBox = document.querySelector<HTMLButtonElement>("#add-box")!;
  const sheet = document.querySelector<HTMLButtonElement>("#sheet")!;
  sheet.onclick = () => {
    const enabled = picker.classList.toggle("sheet");
    sheet.ariaPressed = String(enabled);
    sheet.ariaLabel = enabled ? "Box Mode" : "Spreadsheet Mode";
    sheet.querySelector("span")!.textContent = sheet.ariaLabel;
    picker.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  };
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
  function close() {
    form.hidden = true;
    addBox.ariaExpanded = "false";
    addBox.focus({ preventScroll: true });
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
    if (destination === "party" && !openPartySlot(run.members)) return false;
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
    const source = run.members[buttons.indexOf(button)];
    if (source && !run.deleted && move(destination, source)) {
      button.click();
      button.scrollIntoView({ block: "nearest" });
    }
  });

  select.onchange = () => {
    const value = select.value;
    select.value = locationOf(member);
    if (value !== "new" && value !== "rename") return move(value);
    editBox(value === "rename" ? "rename" : "move");
  };
  addBox.onclick = () => (form.hidden ? editBox("empty") : close());

  function editBox(mode: "empty" | "move" | "rename") {
    const { boxes, id: runId } = run;
    const source = mode === "move" ? member : undefined;
    boxSelect.closest("label")!.hidden = !!source;
    boxSelect.replaceChildren(
      new Option("New box", "new"),
      ...boxes.map((box) => new Option(box.name, box.id)),
    );
    boxSelect.value = mode === "rename" ? (member?.box ?? "0") : "new";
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
    addBox.ariaExpanded = "true";
    form.scrollIntoView({ block: "nearest" });
    input.select();
  }
  form.querySelector<HTMLButtonElement>('[type="button"]')!.onclick = () => close();

  return (next: Run, selected: Member, locationsChanged: boolean) => {
    if (run?.id !== next.id || next.deleted) {
      form.hidden = true;
      addBox.ariaExpanded = "false";
    }
    const previous = run;
    run = next;
    member = selected;
    addBox.disabled = run.boxes.length >= maxBoxes;
    // Keep selection, drag targets and folded boxes intact across ordinary edits.
    if (
      previous?.id !== run.id ||
      previous.deleted !== run.deleted ||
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
      const byMember = new Map(run.members.map((m, i) => [m, buttons[i]]));
      const boxed = boxedMembers(run.members);
      function group(id: string, name: string, members: Member[], style?: BoxStyle) {
        const row = document.createElement("details");
        row.open = !folded.has(id);
        row.dataset.location = id;
        if (id === "party" && !openPartySlot(run.members)) row.classList.add("full");
        row.setAttribute("role", "group");
        row.setAttribute("aria-label", name);
        row.classList.toggle("empty", !members.length);
        const heading = document.createElement("h2");
        heading.textContent = name;
        const summary = document.createElement("summary");
        summary.append(heading);
        const slots = document.createElement("div");
        slots.className = "slots";
        if (style) {
          row.dataset.style = style.inheritFrom;
          slots.style.setProperty("--wallpaper", wallpaper(style.background));
        }
        for (const m of members) slots.append(byMember.get(m)!);
        row.append(summary, slots);
        groups.append(row);
      }
      group("party", "Party", partyMembers(run.members));
      for (const box of run.boxes) group(box.id, box.name, boxed.get(box.id) ?? [], box.style);
      picker.replaceChildren(groups);
    }
    if (!member) return;
    if (picker.dataset.selection !== member.id + locationOf(member)) {
      picker.dataset.selection = member.id + locationOf(member);
      buttons[run.members.indexOf(member)].closest("details")!.open = true;
    }
    const full = !member.slot && !openPartySlot(run.members);
    const party = select.options[0];
    if (party.disabled !== full) {
      party.disabled = full;
      party.text = full ? "Party (full)" : "Party";
    }
    select.value = locationOf(member);
  };
}
