import { sheetFields, type SheetSort } from "./spreadsheet.ts";

export function sheetControls(picker: HTMLElement, reorder: () => void) {
  const toggle = document.querySelector<HTMLButtonElement>("#sheet")!;
  const bar = document.getElementById("sheet-sort")!;
  const reset = document.getElementById("sheet-reset")!;
  const status = bar.querySelector("span")!;
  let sort: SheetSort | null = null;
  const columns = sheetFields.map((by) => {
    const button = bar.querySelector<HTMLButtonElement>(`[data-by="${by}"]`)!;
    button.onclick = () => {
      const descending = sort?.by === by && sort.direction === "asc";
      setSort({ by, direction: descending ? "desc" : "asc" });
    };
    return { button, by };
  });
  reset.onclick = () => {
    if (sort) setSort(null);
  };
  function update() {
    reset.ariaDisabled = String(!sort);
    for (const { button, by } of columns) {
      const direction = sort?.by === by ? sort.direction : "";
      button.ariaPressed = String(!!direction);
      button.dataset.direction = direction;
      button.dataset.tooltip = "Sort " + (direction === "asc" ? "descending" : "ascending");
      button.ariaDescription = direction === "asc" ? "Ascending" : direction ? "Descending" : null;
    }
    status.textContent = sort
      ? "Sorted by " + sort.by + ", " + (sort.direction === "asc" ? "ascending" : "descending")
      : "Original party and box order";
  }
  function mode(enabled: boolean) {
    bar.hidden = !enabled;
    picker.classList.toggle("sheet", enabled);
    toggle.ariaPressed = String(enabled);
    toggle.ariaLabel = enabled ? "Box Mode" : "Spreadsheet Mode";
    toggle.querySelector("span")!.textContent = toggle.ariaLabel;
  }
  function setSort(next: SheetSort | null) {
    sort = next;
    if (bar.hidden) mode(true);
    update();
    reorder();
    picker.scrollTop = 0;
  }
  const panel = document.getElementById("roster-panel")!;
  const dialog = document.createElement("dialog");
  dialog.id = "sheet-dialog";
  dialog.setAttribute("aria-label", "Spreadsheet Mode");
  panel.before(dialog);
  toggle.setAttribute("aria-haspopup", "dialog");
  dialog.oncancel = (event) => {
    event.preventDefault();
    toggle.click();
  };
  toggle.onclick = () => {
    if (dialog.open) {
      dialog.close();
      dialog.after(panel);
      mode(false);
      toggle.focus();
    } else {
      mode(true);
      dialog.append(panel);
      dialog.showModal();
      toggle.focus();
    }
    if (sort) reorder();
    picker.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
  };
  update();
  return {
    setSort,
    get sort() { return sort; },
    get active() { return bar.hidden ? null : sort; },
  };
}
