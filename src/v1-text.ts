import type { Run } from "./run.ts";
import { importV1 } from "./v1-import.ts";
import type { Host } from "./v1-import.ts";
import { writeV1 } from "./v1-write.ts";
import { hasHiddenStats, showHiddenStats, statsVisibility } from "./hidden-stats.ts";

const dialog = document.querySelector<HTMLDialogElement>("#v1-text")!;
const field = dialog.querySelector("textarea")!;
const error = dialog.querySelector<HTMLElement>("[role=alert]")!;
const [copy, submit] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");

function open(title: string, about: string, notes: string[], text: string, action: string, run: () => void, containsStats = false) {
  dialog.querySelector("h2")!.textContent = title;
  function preview() {
    field.hidden = containsStats && !showHiddenStats();
    field.value = field.hidden ? "" : text;
    dialog.querySelector("p")!.textContent = field.hidden
      ? "This preview is hidden. Copies and downloads still include hidden stats."
      : about;
  }
  preview();
  if (containsStats) statsVisibility.addEventListener("change", preview);
  dialog.querySelector("ul")!.replaceChildren(
    ...notes.map((note) => Object.assign(document.createElement("li"), { textContent: note })),
  );
  error.textContent = "";
  field.readOnly = !!text;
  copy.hidden = !text;
  copy.textContent = "Copy";
  submit.textContent = action;
  submit.disabled = !text;
  field.oninput = () => {
    error.textContent = "";
    submit.disabled = !field.value.trim();
  };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  dialog.querySelector("form")!.onsubmit = (event) => {
    event.preventDefault();
    run();
  };
  // A whole run can be a lot of text to keep around.
  dialog.onclose = () => {
    statsVisibility.removeEventListener("change", preview);
    field.value = "";
  };
  dialog.showModal();
  field.scrollTop = 0;
  (text ? submit : field).focus();
}

export function exportV1(run: Run) {
  const { text, notes } = writeV1(run);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "Copied";
    } catch {
      if (field.hidden) {
        error.textContent = "Copying is blocked here. Download the file instead.";
        return;
      }
      field.select();
      error.textContent = "Copying is blocked here. The text is selected, so copy it yourself.";
    }
  };
  open(
    "Export for v1",
    "In the original generator, select Import Data and choose this file or paste its text. It opens as a new run there.",
    notes,
    text,
    "Download nuzlocke.json",
    () => {
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      link.href = url;
      link.download = "nuzlocke.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      dialog.close();
    },
    run.members.some(hasHiddenStats),
  );
}

export function pasteV1(host: Host) {
  open(
    "Paste a v1 save",
    "In the original generator, select Export Data and copy the text. Nothing is added until you’ve seen what’s in it.",
    [],
    "",
    "Continue",
    () => {
      const text = field.value;
      try {
        importV1(text, host);
        dialog.close();
      } catch (problem) {
        error.textContent = (problem as Error).message.replace("This file isn’t complete JSON. It may have been cut off while downloading.", "This isn’t complete JSON. Check that you copied all of it.");
      }
    },
  );
}
