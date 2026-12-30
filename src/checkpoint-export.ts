import { zipSync } from "fflate";
import { ApiError } from "./api.ts";
import { find } from "./editor-dom.ts";
import { downloadFile, portraitPng } from "./result.ts";
import type { Run } from "./run.ts";
import { encodeSave } from "./save.ts";
import type { Duo } from "./themes/soul-link.ts";
import type { Theme } from "./themes/theme.ts";
import { timelinePng } from "./themes/timeline.ts";

const key = (id: string) => "checkpoint-number:" + id;
export function nextCheckpointName(id: string) {
  try {
    const next = localStorage.getItem(key(id));
    if (next && /^\d{1,64}$/.test(next)) return next;
  } catch {
    // Downloads also work without persistent browser storage.
  }
  return "01";
}

function nameError(name: string) {
  if (typeof name !== "string" || !name.trim()) return "Enter a checkpoint name.";
  if (name.length > 64) return "Use at most 64 characters.";
  if (/[\\/:*?"<>|\x00-\x1f\p{Surrogate}]/u.test(name) || name.endsWith("."))
    return "Use a filename without slashes, special punctuation or a final dot.";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(name))
    return "Choose a different filename. This one is reserved.";
  return "";
}

const filenames = (name: string) => [name + "-team.png", name + "-timeline.png", name + ".nuz"];

export async function checkpointZip(name: string, run: Run, shown: Run, style: Theme, duo?: Duo) {
  if (typeof name === "string") name = name.trim();
  const error = nameError(name);
  if (error) throw new ApiError(error, 422);
  const [team, timeline, save] = filenames(name);
  // Freeze all three exports before rendering. Use the original save, including
  // pending edits, and the displayed partner names only for the images.
  const bytes = encodeSave(run);
  const snapshot = structuredClone({ shown, style, duo });
  const image = await portraitPng(snapshot.shown, snapshot.style, snapshot.duo);
  const history = await timelinePng({ ...snapshot.shown, style: snapshot.style });
  const zip = zipSync({
    [team]: new Uint8Array(await image.arrayBuffer()),
    [timeline]: new Uint8Array(await history.arrayBuffer()),
    [save]: bytes,
  }, { level: 0 });
  return new File([zip], name + ".zip", { type: "application/zip" });
}

export function checkpointDialog(current: () => string, makeZip: (name: string) => Promise<File>) {
  const dialog = find<HTMLDialogElement>("#checkpoint-export");
  const form = dialog.querySelector("form")!;
  const name = dialog.querySelector("input")!;
  const files = dialog.querySelectorAll("dd");
  const submit = dialog.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const error = dialog.querySelector('[role="alert"]')!;
  let runId: string;
  let generation = 0;

  function preview() {
    const stem = name.value.trim();
    const problem = nameError(stem);
    error.textContent = problem;
    submit.disabled = !!problem;
    filenames(stem).forEach((file, i) => files[i].textContent = problem ? "—" : file);
  }
  function open() {
    if (find("#menu").matches(":popover-open")) {
      find("#menu").hidePopover();
      find("#menu-button").focus();
    }
    generation++;
    runId = current();
    name.value = nextCheckpointName(runId);
    name.readOnly = false;
    submit.textContent = "Download ZIP";
    preview();
    dialog.showModal();
    name.select();
  }
  find("#export-checkpoint").onclick = find("#download-checkpoint").onclick = open;
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('button[type="button"]'))
    button.onclick = () => dialog.close();
  name.oninput = preview;
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    if (current() !== runId) {
      error.textContent = "The open run changed. Reopen this dialog to download it.";
      return;
    }
    const stem = name.value.trim();
    const job = generation;
    submit.disabled = name.readOnly = true;
    submit.textContent = "Preparing…";
    error.textContent = "";
    try {
      const file = await makeZip(stem);
      if (job !== generation || !dialog.open) return;
      downloadFile(file, file.name);
      if (/^\d+$/.test(stem)) {
        const next = String(BigInt(stem) + 1n).padStart(stem.length, "0");
        try {
          localStorage.setItem(key(runId), next);
        } catch {
          // The ZIP is already on its way.
        }
      }
      dialog.close();
    } catch {
      if (job !== generation) return;
      error.textContent = "Couldn’t prepare all three files. Try again.";
      submit.disabled = name.readOnly = false;
      submit.textContent = "Download ZIP";
    }
  };
}
