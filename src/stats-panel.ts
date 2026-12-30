import type { Run } from "./run.ts";
import { reportPanel } from "./report/panel.ts";
import { runStats } from "./run-stats.ts";

export function statsPanel() {
  const list = document.querySelector<HTMLElement>("#run-stats")!;
  const report = reportPanel();
  let shown = "";
  return (run: Run) => {
    report(run);
    const { average, levels, cap, over, causes, types, shiny } = runStats(run);
    const count = ({ name, count }: { name: string; count: number }) => `${name} (${count})`;
    const rows = [
      ["Average level", average === null ? "" : [average, ...(levels.length > 1 ? levels.map((l) => `${l.name} ${l.average}`) : [])].join(" · ")],
      ["Over the cap", cap === null ? "" : over.map((m) => `${m.name} (${m.level})`).join(", ") || "No one"],
      ["Causes of death", causes.slice(0, 5).map(count).join(", ")],
      ["Common types", types.slice(0, 6).map(count).join(", ")],
      ["Shiny", shiny ? String(shiny) : ""],
    ].filter(([, value]) => value);
    if (!rows.length) rows.push(["", "Add a Pokémon to see its numbers."]);
    const key = JSON.stringify(rows);
    if (key === shown) return;
    shown = key;
    list.replaceChildren(...rows.flatMap(([label, value]) => {
      const name = document.createElement("dt");
      name.textContent = label;
      const text = document.createElement("dd");
      text.textContent = value;
      return label ? [name, text] : [text];
    }));
  };
}
