// The head script sets the initial mode before the stylesheet loads.
// System mode lets CSS follow changes from the operating system directly.
const key = "nuzlocke-theme";
const root = document.documentElement;

export function themeSettings(dialog: HTMLDialogElement) {
  const field = dialog.querySelector<HTMLSelectElement>("#theme")!;
  const form = dialog.querySelector("form")!;
  const trigger = document.getElementById("theme-button")!;
  const options = document.getElementById("theme-options")!;
  const choices = options.querySelectorAll("button");
  let saved = root.dataset.theme ?? "system";

  function apply(value: string) {
    root.dataset.theme = value;
    field.value = value;
    for (const choice of choices) {
      const active = choice.value === value;
      choice.ariaPressed = String(active);
      if (active) {
        trigger.ariaLabel = "Theme · " + choice.textContent.trim();
        trigger.replaceChildren(choice.querySelector("svg")!.cloneNode(true));
      }
    }
  }
  function save(value: string) {
    saved = value;
    apply(value);
    if (saved === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, saved);
  }
  apply(saved);
  for (const choice of choices) {
    choice.onclick = () => {
      options.hidePopover();
      trigger.focus();
      save(choice.value);
    };
  }
  field.oninput = () => apply(field.value);
  form.addEventListener("submit", (event) => {
    if ((event.submitter as HTMLButtonElement)?.value === "save") save(field.value);
  });
  dialog.addEventListener("close", () => apply(saved));
  window.addEventListener("storage", (event) => {
    if (event.key !== key && event.key !== null) return;
    saved = event.newValue ?? "system";
    if (!dialog.open) apply(saved);
  });
  return {
    get current() {
      return saved;
    },
    save,
  };
}
