import { checkpointsFor, defaultIcon, maxCheckpoint, moveCheckpoint, withCheckpoint, writeCheckpoints, type Checkpoint, type Line } from "./checkpoints.ts";
import { games } from "./games.ts";
import { awardName, isGuided, journeyFor } from "./journey.ts";
import { awardIcon, checkpointIcon, iconNames } from "./red/icons.ts";
import type { Run } from "./run.ts";
import type { Client } from "./sync.ts";
import { validTrainerField } from "./trainer.ts";
import { searchKey } from "./utils/pokemon.ts";
import "./checkpoints.css";

const picture = (run: Run, c: Checkpoint) => (c.badge ? awardIcon(run.game, c.badge) : checkpointIcon(c.icon));
const image = (src: string) => Object.assign(new Image(), { src, alt: "" });
const title = (icon: string) => icon.split("/").at(-1)!.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");

export function checkpointsDialog(client: () => Client) {
  const dialog = document.querySelector<HTMLDialogElement>("#checkpoints")!;
  const strip = document.querySelector<HTMLElement>("#checkpoint-strip")!;
  const list = dialog.querySelector<HTMLElement>("ul")!;
  const form = dialog.querySelector("form")!;
  const input = form.querySelector("input")!;
  const error = dialog.querySelector<HTMLElement>("[role=alert]")!;
  const fill = dialog.querySelector<HTMLButtonElement>("#fill-checkpoints")!;
  input.maxLength = maxCheckpoint;
  let run: Run;
  const status = dialog.querySelector<HTMLElement>("[role=status]")!;
  let choosing = "";
  let shown = "";

  function save(value: string) {
    if (!validTrainerField("checkpoints", value)) {
      error.textContent = "That’s more text than this list can hold.";
      return false;
    }
    error.textContent = "";
    if (value === (run.trainer?.checkpoints ?? "")) return true;
    return client().change({ action: "trainer", id: crypto.randomUUID(), runId: run.id, key: "checkpoints", value, base: run.trainerVersions?.checkpoints ?? "" });
  }
  // Why a name can't be used, or nothing.
  function issue(name: string, except = "") {
    if (!/[\p{L}\p{N}]/u.test(name)) return "Use a name with letters or numbers.";
    const taken = checkpointsFor(run).find((c) => searchKey(c.name) === searchKey(name) && c.name !== except);
    return taken ? taken.name + " is already here." : "";
  }
  const set = (c: Checkpoint, change?: Partial<Line>) => save(withCheckpoint(run, c.name, change));

  function move(c: Checkpoint, to: number) {
    const all = checkpointsFor(run);
    const from = all.findIndex((other) => other.name === c.name);
    to = Math.max(0, Math.min(to, all.length - 1));
    if (from < 0 || to === from || !save(moveCheckpoint(run, c.name, to))) return;
    status.textContent = `${c.name}, ${to + 1} of ${all.length}`;
    grip(c.name)?.scrollIntoView({ block: "nearest" });
  }
  const grip = (name: string) => [...list.querySelectorAll<HTMLElement>(".grip")].find((el) => el.ariaLabel === "Move " + name);

  // Drag by the handle, or use the arrow keys on it.
  function handle(c: Checkpoint, line: HTMLElement) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "grip";
    button.ariaLabel = "Move " + c.name;
    button.title = "Drag, or use the arrow keys";
    button.onkeydown = (e) => {
      const from = checkpointsFor(run).findIndex((other) => other.name === c.name);
      const to = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: Infinity }[e.key];
      if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      move(c, to);
    };
    button.onpointerdown = (start) => {
      if (!start.isPrimary || start.button !== 0) return;
      const rows = [...list.querySelectorAll<HTMLElement>("li:not(.icons)")];
      const from = rows.indexOf(line);
      const top = list.scrollTop;
      let y = start.clientY;
      let to = from;
      let dragging = false;
      button.setPointerCapture(start.pointerId);
      const clear = () => rows.forEach((row) => delete row.dataset.drop);
      const stop = () => {
        dragging = false;
        clear();
        line.classList.remove("dragging");
        line.style.translate = "";
        button.onpointermove = button.onpointerup = button.onlostpointercapture = dialog.oncancel = null;
      };
      const follow = () => {
        line.style.translate = `0 ${y - start.clientY + list.scrollTop - top}px`;
        clear();
        // The row whose middle the pointer has passed.
        const others = rows.filter((row) => row !== line);
        const next = others.findIndex((row) => {
          const box = row.getBoundingClientRect();
          return y < box.top + box.height / 2;
        });
        to = next < 0 ? others.length : next;
        if (to !== from) rows[to].dataset.drop = to < from ? "before" : "after";
      };
      // Near an edge, a long list scrolls under the pointer.
      const scroll = () => {
        if (!dragging || !line.isConnected) return;
        const box = list.getBoundingClientRect();
        const by = y < box.top + 28 ? -6 : y > box.bottom - 28 ? 6 : 0;
        const before = list.scrollTop;
        if (by) list.scrollTop = Math.max(0, Math.min(before + by, height - list.clientHeight));
        if (list.scrollTop !== before) follow();
        requestAnimationFrame(scroll);
      };
      // Measured first, as the dragged row can stretch the list.
      const height = list.scrollHeight;
      button.onpointermove = (e) => {
        if (e.pointerId !== start.pointerId) return;
        y = e.clientY;
        if (!dragging) {
          if (Math.abs(y - start.clientY) < 4) return;
          dragging = true;
          line.classList.add("dragging");
          requestAnimationFrame(scroll);
        }
        follow();
      };
      button.onpointerup = (e) => {
        if (e.pointerId !== start.pointerId) return;
        const moved = dragging && to !== from;
        stop();
        if (moved) move(c, to);
      };
      button.onlostpointercapture = stop;
      // Escape puts it back rather than closing the list.
      dialog.oncancel = (e) => {
        if (!dragging) return;
        e.preventDefault();
        stop();
      };
    };
    return button;
  }
  function icons(c: Checkpoint) {
    const row = document.createElement("li");
    row.className = "icons";
    for (const name of iconNames) {
      const pick = document.createElement("button");
      pick.type = "button";
      pick.ariaLabel = title(name);
      pick.title = title(name);
      pick.ariaPressed = String((c.icon ?? defaultIcon) === name);
      pick.append(image(checkpointIcon(name)));
      pick.onclick = () => {
        choosing = "";
        if (!set(c, { icon: name }) || c.icon === name) paint();
      };
      row.append(pick);
    }
    return row;
  }
  function row(c: Checkpoint) {
    const line = document.createElement("li");
    line.dataset.earned = String(c.earned);
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = c.earned;
    box.ariaLabel = c.name + " earned";
    box.onchange = () => {
      if (!set(c, { earned: box.checked })) box.checked = c.earned;
    };
    line.append(box);
    if (!c.custom) {
      const note = document.createElement("small");
      note.textContent = c.corrected ? "Changed by you" : (c.step ?? "");
      line.append(image(picture(run, c)), Object.assign(document.createElement("span"), { textContent: c.name }), note);
      return [line];
    }
    const pick = document.createElement("button");
    pick.type = "button";
    pick.ariaLabel = "Choose an icon for " + c.name;
    pick.ariaExpanded = String(choosing === c.name);
    pick.append(image(picture(run, c)));
    pick.onclick = () => {
      choosing = choosing === c.name ? "" : c.name;
      paint();
    };
    const name = document.createElement("input");
    name.value = c.name;
    name.maxLength = maxCheckpoint;
    name.ariaLabel = "Name of " + c.name;
    name.onkeydown = (e) => {
      if (e.key === "Enter") name.blur();
    };
    name.onchange = () => {
      const next = name.value.trim();
      error.textContent = issue(next, c.name);
      if (error.textContent || !set(c, { name: next })) name.value = c.name;
      else if (choosing === c.name) choosing = next;
    };
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.ariaLabel = "Remove " + c.name;
    remove.onclick = () => set(c);
    line.append(pick, name, remove, handle(c, line));
    return choosing === c.name ? [line, icons(c)] : [line];
  }
  function paint() {
    const focus = document.activeElement?.ariaLabel;
    const all = checkpointsFor(run);
    list.replaceChildren(...all.flatMap(row));
    if (!all.length) list.textContent = "Add the gyms, bosses or goals you want to track.";
    const { region } = games[run.game];
    fill.hidden = isGuided(run) || !Object.keys(journeyFor(run.game).badges).length || all.length > 0;
    fill.textContent = `Start with ${region}’s`;
    if (focus && !list.contains(document.activeElement))
      [...list.querySelectorAll<HTMLElement>("button, input")].find((el) => el.ariaLabel === focus)?.focus();
  }
  fill.onclick = () => {
    const badges = [...new Set(Object.values(journeyFor(run.game).badges))];
    save(writeCheckpoints(badges.map((badge) => ({ name: awardName(badge), earned: false, icon: iconNames.find((name) => checkpointIcon(name) === awardIcon(run.game, badge)) }))));
  };
  input.oninput = () => (error.textContent = "");
  form.onsubmit = (event) => {
    event.preventDefault();
    const name = input.value.trim();
    if (!name) return;
    error.textContent = issue(name);
    if (!error.textContent && save(withCheckpoint(run, name, { icon: defaultIcon }))) {
      input.value = "";
      list.lastElementChild?.scrollIntoView({ block: "nearest" });
    }
  };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  document.querySelector<HTMLButtonElement>("#edit-checkpoints")!.onclick = () => {
    if (run.deleted) return;
    choosing = error.textContent = status.textContent = "";
    paint();
    dialog.showModal();
  };
  return (next: Run) => {
    if (run && run.id !== next.id && dialog.open) dialog.close();
    run = next;
    const all = checkpointsFor(run);
    const key = JSON.stringify([run.id, run.game, all]);
    if (key === shown) return;
    shown = key;
    strip.replaceChildren(
      ...all.map((c) => {
        const icon = image(picture(run, c));
        icon.dataset.earned = String(c.earned);
        icon.alt = icon.title = c.name + (c.earned ? " · Earned" : "");
        return icon;
      }),
    );
    if (!all.length) strip.textContent = "None yet";
    if (dialog.open) paint();
  };
}
