import { rosterDrag } from "./roster-drag.ts";
import { locationOf, type Member, type Run } from "./run.ts";
import { maxBoxes, validBoxName } from "./save.ts";
import type { Client } from "./sync.ts";
import { boxedMembers, partyMembers, openPartySlot } from "./utils/pokemon.ts";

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
  const dialog = document.querySelector<HTMLDialogElement>("#box-dialog")!;
  const form = dialog.querySelector("form")!;
  const input = form.querySelector("input")!;
  const boxSelect = form.querySelector("select")!;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  let run: Run, member: Member;
  let previous = "";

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
  addBox.onclick = () => editBox("empty");

  function editBox(mode: "empty" | "move" | "rename") {
    const renaming = mode === "rename";
    const { boxes, id: runId } = run;
    const source = mode === "move" ? member : undefined;
    dialog.querySelector("h2")!.textContent = renaming ? "Rename box" : "New box";
    boxSelect.closest("label")!.hidden = !renaming;
    boxSelect.replaceChildren(...boxes.map((box) => new Option(box.name, box.id)));
    boxSelect.value = member?.box ?? "0";
    submit.textContent = renaming ? "Save" : source ? "Create and move" : "Create box";
    let initialName = "";
    if (mode === "empty") {
      const names = new Set(boxes.map((box) => box.name.toLowerCase()));
      let n = boxes.length + 1;
      while (names.has("box " + n)) n++;
      initialName = "Box " + n;
    }
    function fill() {
      input.value = renaming ? boxes[boxSelect.selectedIndex].name : initialName;
      input.setCustomValidity("");
    }
    fill();
    boxSelect.onchange = fill;
    input.oninput = () => input.setCustomValidity("");
    form.onsubmit = (event) => {
      event.preventDefault();
      if (run.id !== runId || run.deleted) return dialog.close();
      const name = input.value.trim();
      const box = renaming ? boxes[boxSelect.selectedIndex] : undefined;
      if (!validBoxName(name)) input.setCustomValidity("Enter a box name.");
      else if (
        run.boxes.some((b) => b.id !== box?.id && b.name.toLowerCase() === name.toLowerCase())
      )
        input.setCustomValidity("A box already has this name.");
      else input.setCustomValidity("");
      if (!input.reportValidity()) return;
      const id = crypto.randomUUID();
      if (
        name !== box?.name &&
        !client().change({
          action: "box",
          id,
          runId,
          boxId: box?.id,
          name,
          base: box?.version ?? "",
        })
      )
        return;
      if (source) move(id, source);
      dialog.close();
      if (mode === "empty")
        picker.querySelector('[data-location="' + id + '"]')?.scrollIntoView({ block: "nearest" });
    };
    dialog.showModal();
    input.select();
  }
  form.querySelector<HTMLButtonElement>('[type="button"]')!.onclick = () => dialog.close();

  return (next: Run, selected: Member) => {
    run = next;
    member = selected;
    addBox.disabled = run.boxes.length >= maxBoxes;
    const signature = JSON.stringify([
      run.id,
      run.deleted,
      run.boxes,
      run.members.map((m) => [m.id, m.species, m.slot, m.box]),
    ]);
    if (signature !== previous) {
      cancelDrag();
      const folded = new Set(
        Array.from(
          picker.querySelectorAll<HTMLDetailsElement>("details:not([open])"),
          (row) => row.dataset.location,
        ),
      );
      if (run.id !== picker.dataset.run) folded.clear();
      picker.dataset.run = run.id;
      previous = signature;
      const options = run.boxes.map((box) => new Option(box.name, box.id));
      if (run.boxes.length < maxBoxes) options.push(new Option("New box…", "new"));
      options.push(new Option("Rename box…", "rename"));
      select.replaceChildren(new Option("Party", "party"), ...options);
      const groups = document.createDocumentFragment();
      const byMember = new Map(run.members.map((m, i) => [m, buttons[i]]));
      const boxed = boxedMembers(run.members);
      function group(id: string, name: string, members: Member[]) {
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
        for (const m of members) slots.append(byMember.get(m)!);
        row.append(summary, slots);
        groups.append(row);
      }
      group("party", "Party", partyMembers(run.members));
      for (const box of run.boxes) group(box.id, box.name, boxed.get(box.id) ?? []);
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
