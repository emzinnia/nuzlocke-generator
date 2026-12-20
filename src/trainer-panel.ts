import { autocomplete } from "./ui/autocomplete.ts";
import { trainerFields, portraits, validTrainerField, type TrainerKey } from "./trainer.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";

const images = import.meta.glob<string>(
  "./img/{brendan,dawn,ethan,leaf,lyra,may,moon,nate,red,rosa}.jpg",
  { eager: true, import: "default" },
);
const choices = portraits.map((value) => ({
  value,
  icon: images["./img/" + value.toLowerCase() + ".jpg"],
}));

export function trainerPanel(client: () => Client) {
  const portrait = document.querySelector<HTMLButtonElement>("#trainer-portrait")!;
  const image = portrait.querySelector("img")!;
  const picker = document.querySelector<HTMLInputElement>("#trainer-image")!;
  const error = document.getElementById("trainer-error")!;
  autocomplete(picker, () => choices);
  autocomplete(document.querySelector<HTMLInputElement>("#trainer-expShareStatus")!, () => [
    "On",
    "Off",
  ]);
  let run: Run;
  let approved = "";
  function preview(value: string) {
    const local = choices.find((c) => c.value.toLowerCase() === value.toLowerCase());
    // Shared and imported URLs should not contact a third party on their own.
    const src = local?.icon || (value === approved ? value : "");
    const remote = !!value && !src;
    portrait.querySelector("span")!.hidden = !remote;
    portrait.querySelector("svg")!.style.display = remote ? "none" : "";
    portrait.ariaLabel = remote ? "Load external portrait" : "Choose portrait";
    portrait.onclick = () => {
      if (remote) {
        approved = value;
        preview(value);
      } else {
        picker.focus();
        picker.select();
      }
    };
    if (src && image.getAttribute("src") !== src) {
      image.hidden = true;
      image.src = src;
    } else if (!src) {
      image.hidden = true;
      image.removeAttribute("src");
    }
  }
  image.onload = () => {
    image.hidden = false;
  };
  image.onerror = () => {
    image.hidden = true;
    error.textContent = "Couldn’t load this portrait.";
    error.hidden = false;
  };

  const update = (Object.keys(trainerFields) as TrainerKey[]).map((key) => {
    const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
      "#trainer-" + key,
    )!;
    input.maxLength = trainerFields[key][1];
    let draft: { id: string; value: string; base: string } | undefined;
    const current = () => run.trainer?.[key] ?? "";
    input.oninput = () => {
      error.hidden = true;
    };
    input.onfocus = () => {
      draft = { id: run.id, value: current(), base: run.trainerVersions?.[key] ?? "" };
    };
    input.onkeydown = (e) => {
      if (e.isComposing || e.defaultPrevented) return;
      if (e.key === "Escape") {
        draft = undefined;
        input.value = current();
        error.hidden = true;
      } else if (e.key !== "Enter" || key === "notes") return;
      e.preventDefault();
      input.blur();
    };
    input.onblur = () => {
      const previous = draft;
      draft = undefined;
      if (!previous || previous.id !== run.id) return;
      const value = input.value.trim();
      if (value !== previous.value && value !== current()) {
        if (!validTrainerField(key, value)) {
          error.textContent =
            key === "image"
              ? "Choose a portrait or enter an HTTP or HTTPS image URL."
              : "Remove special control characters.";
          error.hidden = false;
          input.value = current();
          return;
        }
        if (key === "image") approved = value;
        client().change({
          action: "trainer",
          id: crypto.randomUUID(),
          runId: run.id,
          key,
          value,
          base: previous.base,
        });
      }
      input.value = current();
    };
    return (switched: boolean) => {
      if (switched) draft = undefined;
      if (!draft) input.value = current();
    };
  });
  return (next: Run) => {
    const switched = next.id !== run?.id;
    if (switched) approved = "";
    if (switched || next.trainer?.image !== run.trainer?.image) {
      error.hidden = true;
      preview(next.trainer?.image ?? "");
    }
    run = next;
    for (const show of update) show(switched);
  };
}
