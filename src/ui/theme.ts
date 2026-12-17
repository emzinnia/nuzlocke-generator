// The head script sets the initial mode before the stylesheet loads.
// System mode lets CSS follow changes from the operating system directly.
const key = "nuzlocke-theme";
const root = document.documentElement;

export function themeSettings(dialog: HTMLDialogElement) {
  const field = dialog.querySelector<HTMLSelectElement>("#theme")!;
  const form = dialog.querySelector("form")!;
  let saved = root.dataset.theme ?? "system";
  function apply(value: string) {
    root.dataset.theme = value;
    field.value = value;
  }
  apply(saved);
  field.oninput = () => apply(field.value);
  form.addEventListener("submit", (event) => {
    if ((event.submitter as HTMLButtonElement)?.value !== "save") return;
    saved = field.value;
    if (saved === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
  });
  dialog.addEventListener("close", () => apply(saved));
  window.addEventListener("storage", (event) => {
    if (event.key !== key && event.key !== null) return;
    saved = event.newValue ?? "system";
    if (!dialog.open) apply(saved);
  });
}
