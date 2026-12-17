import { locationOf, type Member, type Run } from "./run.ts";
import { maxBoxes, validBoxName } from "./save.ts";
import type { Client } from "./sync.ts";
import { boxedMembers, partyMembers } from "./utils/pokemon.ts";

export function locations(buttons: HTMLButtonElement[], client: () => Client) {
  const picker = document.querySelector<HTMLElement>("#picker")!;
  const select = document.querySelector<HTMLSelectElement>("#slot")!;
  const dialog = document.querySelector<HTMLDialogElement>("#box-dialog")!;
  const form = dialog.querySelector("form")!;
  const input = form.querySelector("input")!;
  const boxSelect = form.querySelector("select")!;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  let run: Run, member: Member;
  let previous = "";

  function move(destination: string, base = member.versions.slot) {
    client().change({
      id: crypto.randomUUID(),
      runId: run.id,
      field: "slot",
      member: member.id,
      value: destination === "0" ? 0 : destination,
      base,
    });
  }

  select.onchange = () => {
    const value = select.value;
    select.value = locationOf(member);
    if (value !== "new" && value !== "rename") return move(value);
    const renaming = value === "rename";
    const { boxes, id: runId } = run;
    const base = member.versions.slot;
    dialog.querySelector("h2")!.textContent = renaming ? "Rename box" : "New box";
    boxSelect.closest("label")!.hidden = !renaming;
    boxSelect.replaceChildren(...boxes.map((box) => new Option(box.name, box.id)));
    boxSelect.value = member.box ?? "0";
    submit.textContent = renaming ? "Save" : "Create and move";
    function fill() {
      input.value = renaming ? boxes[boxSelect.selectedIndex].name : "";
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
      if (!renaming) move(id, base);
      dialog.close();
    };
    dialog.showModal();
    input.select();
  };
  form.querySelector<HTMLButtonElement>('[type="button"]')!.onclick = () => dialog.close();

  return (next: Run, selected: Member) => {
    run = next;
    member = selected;
    const signature = JSON.stringify([run.boxes, run.members.map((m) => [m.slot, m.box])]);
    if (signature !== previous) {
      previous = signature;
      const options = run.boxes.map((box) => new Option(box.name, box.id));
      if (run.boxes.length < maxBoxes) options.push(new Option("New box…", "new"));
      options.push(new Option("Rename box…", "rename"));
      select.replaceChildren(new Option("Party", "party"), ...options);
      const groups = document.createDocumentFragment();
      const byMember = new Map(run.members.map((m, i) => [m, buttons[i]]));
      const boxed = boxedMembers(run.members);
      function group(name: string, members: Member[]) {
        if (!members.length) return;
        const heading = document.createElement("h2");
        heading.textContent = name;
        groups.append(heading);
        for (const m of members) groups.append(byMember.get(m)!);
      }
      group("Party", partyMembers(run.members));
      for (const box of run.boxes) group(box.name, boxed.get(box.id) ?? []);
      picker.replaceChildren(groups);
    }
    select.value = locationOf(member);
  };
}
