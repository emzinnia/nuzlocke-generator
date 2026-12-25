import { artFor } from "./appearance.ts";
import type { Member, Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { partyMembers } from "./utils/pokemon.ts";
import { tint } from "./utils/type-color.ts";
import { candidates, swapMoves, teamTypes, weakSpots, type Row } from "./team-types.ts";
import "./team-types.css";

const text = (n: number | null) => (n === null ? "?" : n === 0.5 ? "½" : n === 0.25 ? "¼" : n === 0.125 ? "⅛" : String(n));
const words = (n: number | null) => (n === null ? "Unknown" : n === 0 ? "No damage" : n + " times damage");

export function teamTypesDialog(dialog: HTMLDialogElement, client: () => Client) {
  const [party, boxes] = dialog.querySelectorAll<HTMLElement>(".team-row");
  const table = dialog.querySelector("table")!;
  const summary = dialog.querySelector<HTMLElement>("#types-summary")!;
  const note = dialog.querySelector<HTMLElement>("#types-note")!;
  const useAbilities = dialog.querySelector("input")!;
  const [reset, save] = dialog.querySelectorAll<HTMLButtonElement>(".form-actions button");
  let run: Run;
  let proposed: string[] = [];
  const find = (id: string) => run.members.find((m) => m.id === id);
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, label = "") => {
    const node = document.createElement(tag);
    node.textContent = label;
    return node;
  };

  function chip(member: Member, label: string, pressed: boolean) {
    const button = el("button");
    button.type = "button";
    button.dataset.member = member.id;
    button.ariaPressed = String(pressed);
    button.ariaLabel = `${label} ${member.name}`;
    const icon = new Image();
    icon.src = artFor(member.species, member.details).icon;
    icon.alt = "";
    button.append(icon, el("span", member.name));
    button.onclick = () => {
      proposed = pressed ? proposed.filter((id) => id !== member.id) : [...proposed, member.id];
      paint();
      dialog.querySelector<HTMLElement>(`[data-member="${member.id}"]`)?.focus();
    };
    return button;
  }
  function paint() {
    const now = partyMembers(run.members);
    const current = teamTypes(run, now, useAbilities.checked);
    const team = proposed.flatMap((id) => find(id) ?? []);
    const changes = swapMoves(run, proposed);
    const next = changes.length ? teamTypes(run, team, useAbilities.checked) : current;
    party.replaceChildren(...team.map((m) => chip(m, "Take out", true)));
    if (!team.length) party.append(el("small", "Pick Pokémon from your boxes."));
    // Anyone taken out waits here too, ready to go back.
    const rest = [...now, ...candidates(run)].filter((m) => !proposed.includes(m.id));
    boxes.replaceChildren(...rest.map((m) => chip(m, "Bring in", false)));
    if (!rest.length) boxes.append(el("small", "No one else is available."));
    for (const button of boxes.querySelectorAll("button")) button.disabled = proposed.length >= 6;

    const spots = weakSpots(next).slice(0, 3);
    summary.textContent = !team.length
      ? "Your party is empty."
      : spots.length
        ? "Watch out for " + spots.map((r) => `${r.type} (${r.weak} weak, ${r.resist + r.immune} safe)`).join(", ") + "."
        : "No type hits more of this team than can take it.";
    const guessed = next.members.filter((m) => m.estimatedMoves).map((m) => m.name);
    note.textContent = guessed.length ? `No moves are recorded for ${guessed.join(", ")}, so their likely level-up moves are used.` : "";

    const head = el("tr");
    const heading = (label: string) => {
      const cell = el("th", label);
      cell.scope = "col";
      return cell;
    };
    head.append(heading("Attack"), ...team.map((m) => {
      const cell = heading("");
      const icon = new Image();
      icon.src = artFor(m.species, m.details).icon;
      icon.alt = m.name;
      icon.title = m.name;
      cell.append(icon);
      return cell;
    }), heading("Weak"), heading("Safe"), heading("Best hit back"));
    const thead = el("thead");
    thead.append(head);
    const body = el("tbody");
    body.append(...next.rows.map((row, i) => {
      const line = el("tr");
      const type = el("th");
      type.scope = "row";
      const pill = el("span", row.type);
      pill.className = "type-tag";
      tint(pill, row.type);
      type.append(pill);
      const before = current.rows[i];
      const safe = (r: Row) => r.resist + r.immune;
      const change = (cell: HTMLElement, by: number, good: boolean) => {
        if (!by) return cell;
        const mark = el("small", (by > 0 ? "+" : "−") + Math.abs(by));
        mark.className = good ? "better" : "worse";
        cell.append(mark);
        return cell;
      };
      const best = el("td", row.best ? text(row.best.factor) + "× " : "None");
      if (row.best) best.append(el("small", row.best.move));
      best.className = "best" + (!row.best || row.best.factor < 1 ? " poor" : row.best.factor > 1 ? " strong" : "");
      line.append(type, ...row.factors.map((n, at) => {
        const cell = el("td", n === 1 ? "" : text(n));
        cell.className = n === null || n === 1 ? "" : n === 0 ? "immune" : n > 2 ? "awful" : n > 1 ? "weak" : "resist";
        cell.ariaLabel = `${team[at].name}: ${words(n)}`;
        return cell;
      }), change(el("td", String(row.weak)), row.weak - before.weak, row.weak < before.weak),
      change(el("td", String(safe(row))), safe(row) - safe(before), safe(row) > safe(before)), best);
      return line;
    }));
    table.replaceChildren(thead, body);
    reset.disabled = save.disabled = !changes.length;
    save.textContent = changes.length ? "Use this team" : "No changes";
  }
  useAbilities.onchange = paint;
  reset.onclick = () => {
    proposed = partyMembers(run.members).map((m) => m.id);
    paint();
  };
  save.onclick = () => {
    for (const { member, value, base } of swapMoves(run, proposed))
      if (!client().change({ id: crypto.randomUUID(), runId: run.id, field: "slot", member, value, base })) break;
    dialog.close();
  };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  return {
    open(next: Run) {
      run = next;
      proposed = partyMembers(run.members).map((m) => m.id);
      paint();
      dialog.showModal();
    },
    // Keep up with edits made elsewhere. A changed party starts the proposal over.
    show(next: Run) {
      if (!dialog.open || next === run) return;
      if (next.id !== run.id || next.deleted) return dialog.close();
      const ids = (r: Run) => partyMembers(r.members).map((m) => m.id).join();
      const moved = ids(run) !== ids(next);
      run = next;
      if (moved) proposed = partyMembers(run.members).map((m) => m.id);
      else proposed = proposed.filter((id) => find(id));
      paint();
    },
  };
}
