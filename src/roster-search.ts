import type { Run } from "./run.ts";
import { QueryError, maxQuery, searchRoster } from "./search.ts";
import "./roster-search.css";

const examples = ["type:water", "level>=30 box:party", 'move:"ice beam"', "type:fire | type:ground", "!box:dead", "shiny:yes", "char*"];

export function rosterSearch(picker: HTMLElement, buttons: ReadonlyMap<string, HTMLButtonElement>, select: (id: string) => void) {
  const bar = document.querySelector<HTMLElement>("#roster-search")!;
  const input = bar.querySelector("input")!;
  const status = bar.querySelector("output")!;
  const help = document.querySelector<HTMLElement>("#search-help")!;
  input.maxLength = maxQuery;
  let run: Run | undefined;
  let found: Set<string> | undefined;

  function refresh() {
    if (!run) return;
    found = undefined;
    let note = "";
    let wrong = false;
    if (input.value.trim()) {
      try {
        found = new Set(searchRoster(run, input.value));
        note = `${found.size} of ${run.members.length}`;
      } catch (error) {
        if (!(error instanceof QueryError)) throw error;
        // Mid-typing or misspelled: say so, and leave everyone visible.
        note = error.message;
        wrong = true;
      }
    }
    status.textContent = note;
    bar.classList.toggle("wrong", wrong);
    picker.classList.toggle("searching", !!found);
    for (const [id, button] of buttons) button.classList.toggle("miss", !!found && !found.has(id));
    for (const row of picker.querySelectorAll("[data-location]"))
      row.classList.toggle("no-match", !!found && !row.querySelector("button[data-member]:not(.miss)"));
  }
  input.oninput = refresh;
  input.onkeydown = (event) => {
    if (event.key === "Escape" && input.value) {
      event.preventDefault();
      event.stopPropagation();
      input.value = "";
      refresh();
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Go to the first match on screen, then the next on each press.
      const rows = [...picker.querySelectorAll<HTMLButtonElement>("button[data-member]:not(.miss)")];
      if (!found || !rows.length) return;
      const next = rows[(rows.findIndex((b) => b.ariaPressed === "true") + 1) % rows.length];
      select(next.dataset.member!);
      next.closest("details")!.open = true;
      next.scrollIntoView({ block: "nearest" });
    }
  };
  // Open under the button, kept on screen.
  help.addEventListener("beforetoggle", (event) => {
    if ((event as ToggleEvent).newState !== "open") return;
    const { left, top, bottom } = bar.getBoundingClientRect();
    const below = innerHeight - bottom;
    const under = below > 260 || below > top;
    help.style.left = Math.max(12, Math.min(left, innerWidth - 342)) + "px";
    help.style.inset = under ? `${bottom + 6}px auto auto ${help.style.left}` : `auto auto ${innerHeight - top + 6}px ${help.style.left}`;
    help.style.maxHeight = (under ? below : top) - 18 + "px";
  });
  help.querySelector("div")!.append(
    ...examples.map((text) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.onclick = () => {
        input.value = text;
        help.hidePopover();
        refresh();
        input.focus();
      };
      return button;
    }),
  );
  return (next: Run) => {
    if (run && run.id !== next.id) input.value = "";
    const changed = run !== next;
    run = next;
    if (changed && (input.value || found || status.textContent)) refresh();
  };
}
