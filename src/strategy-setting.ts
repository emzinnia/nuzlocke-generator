// A local opt-in. Keep the battle code out of the editor's startup bundle.
const key = "nuzlocke-show-optimal-strategy";
export const strategyVisibility = new EventTarget();
let visible = false;

function apply(enabled: boolean) {
  if (visible === enabled) return;
  visible = enabled;
  strategyVisibility.dispatchEvent(new Event("change"));
}

export function showOptimalStrategy(enabled?: boolean) {
  if (enabled !== undefined) {
    try {
      localStorage.setItem(key, String(enabled));
    } catch {
      // Keep the choice in this tab when storage is blocked.
    }
    apply(enabled);
  }
  return visible;
}

export function initStrategySetting() {
  try {
    apply(localStorage.getItem(key) === "true");
  } catch {
    // Reading a preference should never prevent the editor from opening.
  }
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) apply(event.newValue === "true");
  });
}
