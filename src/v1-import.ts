import { createRun, type Change, type Create } from "./library.ts";
import { savePreview } from "./save-preview.ts";
import type { Run } from "./run.ts";
import { readV1, type Converted } from "./v1-save.ts";
import { hasHiddenStats, showHiddenStats, statsOption } from "./hidden-stats.ts";
import { games } from "./games.ts";

export type Host = {
  add: (change: Create) => unknown;
  open: (id: string) => void;
  // The open run, which a newer save can update.
  current: () => Run | undefined;
  update: (change: Change) => boolean;
  folder: { any: () => boolean; select: (el: HTMLSelectElement) => void; move: (id: string, folder: string) => void };
};
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = "") => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

// Lists the runs in a v1 backup with what will change in each, and creates the chosen ones.
export function importV1(text: string, host: Host) {
  const { runs, skipped } = readV1(text);
  const dialog = document.querySelector<HTMLDialogElement>("#v1-import")!;
  const list = dialog.querySelector("#v1-runs")!;
  const option = dialog.querySelector("#v1-stats-option")!;
  option.replaceChildren();
  const game = runs.length === 1 && runs[0].change.game;
  const stats = runs.some(({ change }) => change.copy?.members.some(hasHiddenStats)) &&
    statsOption(option, game ? games[game].gen : undefined);
  const folder = dialog.querySelector<HTMLSelectElement>("#v1-folder")!;
  const [cancel, submit] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");
  const picks: [HTMLInputElement, Converted][] = [];
  const count = () => {
    const n = picks.filter(([box]) => box.checked).length;
    submit.textContent = n === 1 ? "Import 1 run" : `Import ${n} runs`;
    submit.disabled = !n;
  };
  list.replaceChildren(
    ...runs.map((run) => {
      const row = el("li");
      const label = el("label");
      const box = el("input");
      box.type = "checkbox";
      box.checked = true;
      box.onchange = count;
      picks.push([box, run]);
      const name = el("span", run.title);
      label.append(box, name);
      row.append(label, savePreview(createRun(run.change), runs.length > 1));
      if (run.notes.length) {
        const details = el("details");
        details.open = runs.length === 1;
        const notes = el("ul");
        notes.append(...run.notes.map((note) => el("li", note)));
        details.append(el("summary", run.notes.length === 1 ? "1 thing to know" : run.notes.length + " things to know"), notes);
        row.append(details);
      }
      return row;
    }),
    ...skipped.map(({ title, reason }) => {
      const row = el("li", "", "skipped");
      row.append(el("strong", title + " can’t be imported. "), reason);
      return row;
    }),
  );
  folder.parentElement!.hidden = !host.folder.any();
  host.folder.select(folder);
  count();
  cancel.onclick = dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  dialog.querySelector("form")!.onsubmit = (event) => {
    event.preventDefault();
    let first: string | undefined;
    for (const [box, { change }] of picks) {
      if (!box.checked || !host.add(change)) continue;
      first ??= change.id;
      if (folder.value) host.folder.move(change.id, folder.value);
    }
    if (first && stats) showHiddenStats(stats.input.checked);
    dialog.close();
    if (first) host.open(first);
  };
  dialog.showModal();
  (runs.length ? submit : cancel).focus({ preventScroll: true });
  dialog.scrollTop = 0;
}
