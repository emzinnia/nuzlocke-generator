import { starters as redStarters } from "./red/journey.ts";
import type { Details } from "./profile.ts";
import { artFor } from "./appearance.ts";
import { memberLabel, partyMembers } from "./utils/pokemon.ts";
import { isGame, gameName, gameTitle, type Game, type GameChoice } from "./games.ts";
import { gamePicker, showGame, customGameEditor } from "./game-picker.ts";
import { team, type Run } from "./run.ts";
import { encodeSave, decodeSave, maxBytes } from "./save.ts";
import { createRun, validTitle, validChange, type Create } from "./library.ts";
import type { Client, View } from "./sync.ts";

const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const key = "active-nuzlocke";

export function manager(client: () => Client, display: (view: View) => void) {
  const library = get<HTMLDialogElement>("#library");
  const form = get<HTMLDialogElement>("#run-form");
  const title = get<HTMLInputElement>("#run-title");
  const cards = get("#cards");
  const trash = get("#trash");
  const menu = get("#menu");
  const custom = customGameEditor();
  const pickGame = gamePicker(custom, () =>
    Array.from(views.values(), (v) => v.run).filter((run) => !run.deleted && run.customGame),
  );
  const gameButton = get("#game-version");
  const chosen = get("#chosen-game");
  let views: Map<string, View>;
  let active = sessionStorage.getItem(key) || localStorage.getItem(key) || "red";
  const link = get("#run-link");
  const address = get<HTMLElement>("#run-link span");
  let linked = new URLSearchParams(location.hash.slice(1)).get("run");
  let feedbackTimer = 0;
  let linkLabel = "";
  link.onclick = async () => {
    const url = new URL(link.dataset.url!);
    try {
      await navigator.clipboard.writeText(url.href);
      if (url.href !== link.dataset.url) return;
    } catch {
      window.prompt("Copy local run link", url.href);
      return;
    }
    clearTimeout(feedbackTimer);
    address.textContent = "Copied";
    link.ariaLabel = "Copied";
    feedbackTimer = window.setTimeout(() => {
      link.ariaLabel = "Copy local run link";
      address.textContent = linkLabel;
    }, 1400);
  };
  window.addEventListener("hashchange", () => {
    linked = new URLSearchParams(location.hash.slice(1)).get("run");
    if (views) refresh(views);
  });
  let deleted = false;
  let lastCards = "";

  function choose(id: string) {
    linked = null;
    if (location.hash.startsWith("#run=")) history.replaceState(null, "", location.pathname);
    active = id;
    sessionStorage.setItem(key, id);
    localStorage.setItem(key, id);
    library.close();
    refresh(views);
  }

  function changeGame(edit: boolean) {
    const run = views.get(active)?.run;
    if (!run || run.deleted) return;
    const apply = ({ game, customGame }: GameChoice) => {
      if (
        views.get(run.id)?.run.deleted ||
        (game === run.game &&
          run.customGame?.name === customGame?.name &&
          run.customGame?.gen === customGame?.gen)
      )
        return;
      client().change({
        action: "game",
        id: crypto.randomUUID(),
        runId: run.id,
        base: run.gameVersion,
        game,
        customGame,
      });
    };
    if (edit) custom(run, "", apply);
    else pickGame(run, apply);
  }
  gameButton.onclick = () => changeGame(false);
  get("#edit-custom-game").onclick = () => changeGame(true);

  function refresh(next: Map<string, View>) {
    views = next;
    // A linked run can arrive after the initial offline snapshot.
    if (linked && views.has(linked)) {
      active = linked;
      sessionStorage.setItem(key, active);
      linked = null;
    }
    const current = views.get(active) ?? views.get("red")!;
    const run = current.run;
    display(current);
    const label = gameTitle(run.game, run.customGame);
    get("#game-crumb").textContent = run.deleted || run.title === label ? "" : label;
    link.hidden = run.deleted || run.id !== active;
    const url = location.origin + location.pathname + "#run=" + run.id;
    if (link.dataset.url !== url) {
      clearTimeout(feedbackTimer);
      link.ariaLabel = "Copy local run link";
      link.dataset.url = url;
      linkLabel = location.origin.replace(/\..*$/, "…") + "/#run=" + run.id;
      address.textContent = linkLabel;
    }
    if (
      gameButton.dataset.game !== run.game ||
      gameButton.dataset.name !== gameName(run) ||
      gameButton.hasAttribute("data-custom") !== !!run.customGame
    )
      showGame(gameButton, run);
    get("main").hidden = run.deleted;
    get("#empty").hidden = !run.deleted;
    get("#save-run").disabled = get("#export-run").disabled = run.deleted;
    get("#switch span").textContent = run.deleted ? "Nuzlockes" : run.title;
    document.title = (run.deleted ? "Nuzlockes" : run.title) + " · Nuzlocke Generator";
    if (library.open) paint();
  }

  function sprite(species: string, details?: Details) {
    const image = new Image();
    image.src = artFor(species, details).icon;
    image.alt = "";
    return image;
  }

  function paint() {
    const all = [...views.values()].sort((a, b) => b.run.revision - a.run.revision);
    const count = all.filter((v) => v.run.deleted).length;
    if (!count) deleted = false;
    const shown = all.filter((v) => v.run.deleted === deleted);
    const signature = JSON.stringify([
      active,
      deleted,
      count,
      shown.map((v) => [v.run, v.conflict]),
    ]);
    if (signature === lastCards) return;
    lastCards = signature;
    get("#library-heading").textContent = deleted ? "Trash" : "Nuzlockes";
    trash.hidden = !count;
    trash.textContent = deleted ? "Back to Nuzlockes" : "Trash (" + count + ")";
    cards.replaceChildren();
    if (!shown.length) cards.textContent = "No Nuzlockes yet.";
    for (const { run, conflict } of shown) {
      const card = get<HTMLTemplateElement>("#card").content.firstElementChild!.cloneNode(
        true,
      ) as HTMLElement;
      const open = card.querySelector("button")!;
      const party = partyMembers(run.members);
      const lineup = card.querySelector(".lineup")!;
      for (const member of party) {
        const image = sprite(member.species, member.details);
        image.dataset.tooltip = memberLabel(member);
        lineup.append(image);
      }
      if (!party.length) lineup.textContent = "Empty party";
      const hue = Array.from(run.id).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0);
      card.style.setProperty("--hue", String(hue));
      card.querySelector("strong")!.textContent = run.title;
      card.querySelector("small")!.textContent = deleted
        ? "Restore"
        : conflict
          ? "Review edit"
          : (active === run.id ? "Current · " : "") +
            gameName(run) +
            " · " +
            party.length +
            " in party";
      open.ariaLabel = (deleted ? "Restore " : "Open ") + run.title;
      if (!deleted && active === run.id) open.ariaCurrent = "true";
      open.onclick = () => {
        if (
          deleted &&
          !client().change({ action: "restore", id: crypto.randomUUID(), runId: run.id })
        )
          return;
        choose(run.id);
      };
      if (deleted) card.querySelector(".actions")!.remove();
      else
        for (const mode of ["rename", "copy", "delete"] as const) {
          const button = card.querySelector<HTMLButtonElement>("." + mode)!;
          button.onclick = () => edit(mode, run);
        }
      cards.append(card);
    }
  }

  const starters = get("#starters");
  function starterChoices(game: Game) {
    const selectedId = starters.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.value;
    starters.replaceChildren();
    const choices =
      game === "red"
        ? redStarters.map((species) => ({ id: species.toLowerCase(), species }))
        : team;
    for (const member of choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.tooltip = "";
      button.ariaLabel = member.species;
      button.value = member.id;
      button.ariaPressed = String(selectedId === member.id);
      button.append(sprite(member.species));
      button.onclick = () => {
        const selected = button.ariaPressed !== "true";
        for (const option of starters.children)
          option.ariaPressed = String(option === button && selected);
      };
      starters.append(button);
    }
  }
  function edit(
    mode: "new" | "rename" | "copy" | "delete" | "import",
    run?: Run,
    choice: GameChoice = run ?? { game: "red" },
  ) {
    if (!views) return;
    const deleting = mode === "delete";
    const verb = { new: "New", rename: "Rename", copy: "Copy", delete: "Delete", import: "Import" }[
      mode
    ];
    get("#run-action").textContent = verb + " Nuzlocke" + (deleting ? "?" : "");
    chosen.hidden = mode !== "new";
    const updateGame = () => {
      showGame(chosen, choice);
      get("#run-form fieldset").hidden = !!choice.customGame;
      if (!choice.customGame) starterChoices(choice.game);
      else starters.replaceChildren();
    };
    if (mode === "new") {
      updateGame();
      chosen.onclick = () =>
        pickGame(choice, (next) => {
          if (!title.value.trim() || title.value === gameTitle(choice.game, choice.customGame))
            title.value = gameTitle(next.game, next.customGame);
          choice = next;
          updateGame();
        });
    }
    title.disabled = deleting;
    get("#run-form label").hidden = deleting;
    title.value =
      mode === "copy"
        ? "Copy of " + run!.title.slice(0, 56)
        : (run?.title ?? gameTitle(choice.game, choice.customGame));
    if (
      mode === "import" &&
      [...views.values()].some((v) => !v.run.deleted && v.run.title === title.value)
    )
      title.value = title.value.slice(0, 53) + " (imported)";
    title.setCustomValidity("");
    title.oninput = () => title.setCustomValidity("");
    if (mode !== "new") get("#run-form fieldset").hidden = true;
    for (const option of starters.children) option.ariaPressed = "false";
    get("#delete-message").hidden = !deleting;
    get("#delete-message").textContent = deleting
      ? "Move “" + run!.title + "” to Trash for everyone? You can restore it later."
      : "";
    const submit = get("#confirm-run");
    submit.textContent = mode === "new" ? "Create" : mode === "rename" ? "Save" : verb;
    submit.classList.toggle("danger", deleting);
    get("#run-form form").onsubmit = (e) => {
      e.preventDefault();
      const name = title.value.trim();
      if (!deleting && !validTitle(name)) {
        title.setCustomValidity("Enter a title.");
        title.reportValidity();
        return;
      }
      const id = crypto.randomUUID();
      if (mode === "new" || mode === "copy" || mode === "import") {
        const { game, customGame } = choice;
        const change: Create = {
          action: "create",
          title: name,
          id,
          game,
          customGame,
          rules: run?.rules,
          trainer: run?.trainer,
        };
        if (run)
          change.copy = {
            journal: run.journal,
            boxes: run.boxes.map(({ id, name, style }) => ({ id, name, style })),
            members: run.members.map(({ id, species, name, level, slot, box, details }) => ({
              id,
              species,
              name,
              level,
              slot,
              box,
              details,
            })),
            activity: run.activity,
          };
        else if (customGame) change.copy = { members: [], activity: [], journal: [] };
        else {
          const starter = starters.querySelector<HTMLButtonElement>("[aria-pressed=true]");
          if (game === "red") {
            const species = starter?.ariaLabel;
            const id = crypto.randomUUID();
            change.copy = {
              members: species ? [{ id, species, name: species, slot: 1, level: 5 }] : [],
              activity: [],
              journal: species
                ? [{ id, kind: "catch", step: "Starter", species, level: 5, method: "Starter" }]
                : [],
            };
          } else change.starter = starter?.value;
        }
        if (!client().change(change)) return;
        form.close();
        choose(id);
      } else if (run) {
        if (run.title !== name || deleting) {
          if (
            !client().change(
              deleting
                ? { action: "delete", id, runId: run.id }
                : { action: "rename", id, runId: run.id, title: name, base: run.titleVersion },
            )
          )
            return;
        }
        form.close();
      }
    };
    form.showModal();
    if (deleting) get("#cancel-run").focus();
    else title.select();
  }

  function dismissMenu() {
    if (menu.matches(":popover-open")) {
      menu.hidePopover();
      get("#menu-button").focus();
    }
  }
  function browse() {
    if (!views) return;
    dismissMenu();
    deleted = false;
    paint();
    library.showModal();
  }
  get("#switch").onclick = get("#browse").onclick = get("#show-library").onclick = browse;
  get("#close-library").onclick = () => library.close();
  trash.onclick = () => {
    deleted = !deleted;
    paint();
  };
  get("#new-run").onclick =
    get("#start-run").onclick =
    get("#create-run").onclick =
      () => {
        dismissMenu();
        pickGame(undefined, (game) => edit("new", undefined, game));
      };
  get("#cancel-run").onclick = () => form.close();

  const file = get<HTMLInputElement>("#save-file");
  const fileError = get<HTMLDialogElement>("#file-error");
  function showError(message: string) {
    get("#file-error p").textContent = message;
    fileError.showModal();
  }
  get("#export-run").onclick = () => {
    dismissMenu();
    const current = views?.get(active);
    if (!current || current.run.deleted) return;
    try {
      const bytes = encodeSave(current.run);
      const link = document.createElement("a");
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
      link.href = url;
      link.download = current.run.title.replace(/[\\/:*?"<>|]/g, "-") + ".nuz";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      showError("Could not export this Nuzlocke. Check the title and Pokémon names.");
    }
  };
  get("#import-run").onclick = () => {
    dismissMenu();
    file.click();
  };
  file.onchange = async () => {
    const source = file.files?.[0];
    file.value = "";
    if (!source) return;
    try {
      if (source.size > maxBytes) throw Error("The file exceeds the 4 MiB limit.");
      const save = decodeSave(new Uint8Array(await source.arrayBuffer()));
      const game = save.game ?? "red";
      if (!isGame(game)) throw Error("This game version is not supported.");
      const change: Create = {
        game,
        action: "create",
        id: crypto.randomUUID(),
        title: save.title,
        copy: save,
        customGame: save.customGame,
        rules: save.rules,
        trainer: save.trainer,
      };
      if (!validChange(change)) throw Error("This save contains an unsupported Pokémon or roster.");
      const run = createRun(change);
      edit("import", run);
    } catch (error) {
      showError(
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "Could not read this Nuzlocke file.",
      );
    }
  };

  let feedback: number;
  async function save() {
    dismissMenu();
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) focused.blur();
    if (!views) return;
    const id = active;
    if (
      !views.get(id)?.run.deleted &&
      views.has(id) &&
      (await client().save(id)) &&
      active === id
    ) {
      const status = get("#status");
      if (views.get(id)?.conflict) return;
      status.textContent = "Saved locally";
      clearTimeout(feedback);
      feedback = window.setTimeout(() => refresh(views), 1400);
    }
  }
  get("#save-run").onclick = save;
  get("#save-run kbd").textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘S" : "Ctrl+S";
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s" && !e.altKey) {
      e.preventDefault();
      if (views && !document.querySelector("dialog[open]")) void save();
    }
  });
  return refresh;
}
