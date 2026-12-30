import type { Details } from "./profile.ts";
import type { Member } from "./run.ts";

// A local display choice. Always keep the complete run for matching, analysis and sync.
const key = "nuzlocke-show-hidden-stats";
let visible = true;
export const statsVisibility = new EventTarget();

function apply(value: boolean) {
  if (visible === value) return;
  visible = value;
  statsVisibility.dispatchEvent(new Event("change"));
}

export function initHiddenStats() {
  try {
    apply(localStorage.getItem(key) !== "false");
  } catch {
    // Storage may be unavailable. Keep the choice for this tab.
  }
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) apply(event.newValue !== "false");
  });
  // An open dialog must not undo a change made in another tab or through the API.
  statsVisibility.addEventListener("change", () => {
    for (const input of document.querySelectorAll<HTMLInputElement>("dialog[open] input[name=showHiddenStats]")) {
      input.checked = visible;
      input.dispatchEvent(new Event("change"));
    }
  });
}

export function showHiddenStats(enabled?: boolean) {
  if (enabled !== undefined && enabled !== visible) {
    try {
      localStorage.setItem(key, String(enabled));
    } catch {
      // A blocked write shouldn't interrupt an import.
    }
    apply(enabled);
  }
  return visible;
}

export const isHiddenStat = (field: string) => field === "friendship" || / (IV|EV)$/.test(field);
export const hasHiddenStats = (member: { details?: Details }) =>
  !!member.details && Object.keys(member.details).some(isHiddenStat);

export function visibleMember(member: Member): Member {
  if (visible || !member.details) return member;
  const details = Object.fromEntries(Object.entries(member.details).filter(([field]) => !isHiddenStat(field)));
  return { ...member, details };
}

export function statNames(gen?: number) {
  if (gen === 1) return "DVs and stat experience";
  if (gen === 2) return "DVs, stat experience and friendship";
  return "IVs, EVs and friendship";
}

// Import dialogs stage the choice alongside the file. Cancel leaves it alone.
export function statsOption(container: Element, gen?: number) {
  const label = document.createElement("label");
  label.className = "catch-check hidden-stats";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.name = "showHiddenStats";
  input.checked = visible;
  input.ariaLabel = "Show hidden stats";
  const text = document.createElement("span");
  text.textContent = input.ariaLabel;
  const hint = document.createElement("small");
  hint.id = container.id + "-hint";
  input.setAttribute("aria-describedby", hint.id);
  const describe = (gen?: number) => {
    hint.textContent = statNames(gen) + " for all runs on this device. Change in Settings.";
  };
  describe(gen);
  text.append(hint);
  label.append(input, text);
  container.replaceChildren(label);
  return { input, describe };
}
