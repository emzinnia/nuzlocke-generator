import "./v1-import.css";
import "./game-save.css";
import "./library.css";
import { savePreview } from "./save-preview.ts";
import { hasHiddenStats, showHiddenStats, statsOption } from "./hidden-stats.ts";
import { prepareIcon } from "./bench-icons.ts";
// An open editor can outlive the deployed scripts and the previous offline cache.
// Keep the import dialogs with the editor so choosing a file needs no download.
import { importV1, type Host } from "./v1-import.ts";
import { importGame } from "./game-save-dialog.ts";
import { archiveLimit, gameSaveName, type GameSaveArchive } from "./game-save-backups.ts";
import { runFolders } from "./folders.ts";
import { folderPanel } from "./folder-panel.ts";
import type { LocalEdit } from "./edit-history.ts";
import { askCatch, catchPrompt } from "./catch-dialog.ts";
import { fromSave, newRun, nextRun } from "./api.ts";
import { journeyFor, isGuided, splitForm } from "./journey.ts";
import { travelers } from "./next-game.ts";
import type { Details } from "./profile.ts";
import { artFor } from "./appearance.ts";
import { bench } from "./bench.ts";
import { checkpointsFor } from "./checkpoints.ts";
import { mascots } from "./mascots.ts";
import { awardIcon } from "./red/icons.ts";
import { controlColors } from "./utils/color.ts";
import { cut, memberLabel, partyMembers } from "./utils/pokemon.ts";
import { games, isGame, hackOf, sameGame, gameName, gameTitle, type Game, type GameChoice } from "./games.ts";
import { gamePicker, showGame, customGameEditor } from "./game-picker.ts";
import { randomRun } from "./random-run.ts";
import type { Rules } from "./rulesets.ts";
import { type Run } from "./run.ts";
import { encodeSave, decodeSave, maxBytes } from "./save.ts";
import { createRun, validTitle, validChange } from "./library.ts";
import type { Client, View } from "./sync.ts";

const get = <T extends HTMLElement = HTMLButtonElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const key = "active-nuzlocke";
// Longer lists use small cards, with the actions in a menu.
const maxLargeCards = 8;

export function manager(client: () => Client, display: (view: View) => void, record: LocalEdit, gameFiles: GameSaveArchive) {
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
  const random = randomRun();
  let views: Map<string, View>;
  let active = sessionStorage.getItem(key) || localStorage.getItem(key) || "red";
  let linked = new URLSearchParams(location.hash.slice(1)).get("run");
  window.addEventListener("hashchange", () => {
    linked = new URLSearchParams(location.hash.slice(1)).get("run");
    if (views) refresh(views);
  });
  let deleted = false;
  let lastCards = "";
  const folders = runFolders(
    () => views.get(active)?.run.id ?? "red",
    (id) => views.get(id)?.run.deleted === false,
    record,
    () => {
      if (views) refresh(views);
    },
  );
  const panel = folderPanel(folders, paint);
  const runFolder = get<HTMLSelectElement>("#run-folder");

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
      if (views.get(run.id)?.run.deleted || sameGame(run, { game, customGame })) return;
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

  let connection = "Connecting";
  function refresh(next: Map<string, View>, state = connection) {
    views = next;
    connection = state;
    // A linked run can arrive after the initial offline snapshot.
    if (linked && views.has(linked)) {
      active = linked;
      sessionStorage.setItem(key, active);
      linked = null;
    }
    // A guest's copy holds only its shared run, which may not have arrived yet.
    const current =
      views.get(active) ??
      views.get("red") ??
      [...views.values()].find((v) => !v.run.deleted) ??
      views.values().next().value;
    // A new hosted owner starts with no runs; a guest waits for its run.
    if (!current) {
      const owner = !document.body.dataset.guest;
      get("main").hidden = true;
      get("#empty").hidden = !owner;
      get("#switch span").textContent = owner ? "Nuzlockes" : "Joining…";
      const status = get("#status");
      status.textContent = connection;
      status.dataset.state = connection;
      if (library.open) paint();
      return;
    }
    const run = current.run;
    display(current);
    const label = gameTitle(run.game, run.customGame);
    get("#game-crumb").textContent = run.deleted
      ? ""
      : folders.containing(run.id)?.name ?? (run.title === label ? "" : label);
    if (
      gameButton.dataset.game !== run.game ||
      gameButton.dataset.name !== gameName(run) ||
      gameButton.hasAttribute("data-custom") !== !!run.customGame
    )
      showGame(gameButton, run);
    get("main").hidden = run.deleted;
    get("#empty").hidden = !run.deleted;
    get("#save-run").disabled = get("#next-game").disabled = get("#export-run").disabled = get("#export-checkpoint").disabled = get("#export-csv").disabled = get("#export-v1").disabled = run.deleted;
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

  let menuTop = 0;
  function actionMenu(button: HTMLButtonElement, actions: HTMLElement, name: string) {
    button.ariaLabel = "Actions for " + name;
    actions.popover = "auto";
    button.popoverTargetElement = actions;
    // Position the open menu before the next frame.
    button.onclick = (event) => {
      event.preventDefault();
      actions.togglePopover();
      if (!actions.matches(":popover-open")) return;
      const at = button.getBoundingClientRect();
      menuTop = at.top;
      const { width, height } = actions.getBoundingClientRect();
      const below = at.bottom + 4;
      actions.style.left = Math.max(8, at.right - width) + "px";
      const top = below + height > innerHeight - 8 ? at.top - height - 4 : below;
      actions.style.top = Math.max(8, top) + "px";
      actions.querySelector("button")!.focus({ preventScroll: true });
    };
    // In WebKit the same Escape can also dismiss the enclosing dialog.
    actions.onkeydown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      actions.hidePopover();
      button.focus({ preventScroll: true });
    };
    // Catch up on edits that arrived while it was open.
    actions.ontoggle = (event) => {
      if ((event as ToggleEvent).newState === "closed" && library.open) paint();
    };
    // Focus goes back to the menu's button, so a dialog can return it there.
    actions.addEventListener("click", () => actions.hidePopover(), { capture: true });
  }
  const openMenu = () => cards.querySelector<HTMLElement>(".actions:popover-open");
  // The menu doesn't move with its card, so it closes once the card does.
  get("#library-content").addEventListener("scroll", () => {
    const open = openMenu();
    const top = open?.parentElement!.querySelector(".more")!.getBoundingClientRect().top;
    if (open && Math.abs(top! - menuTop) > 1) open.hidePopover();
  });

  function paint() {
    // Redrawing the cards would close a menu someone is using.
    if (openMenu()) return;
    const all = [...views.values()].sort((a, b) => b.run.revision - a.run.revision);
    const count = all.filter((v) => v.run.deleted).length;
    if (!count) deleted = false;
    const folder = panel.current();
    const locations = new Map<string, string>();
    for (const f of folders.all)
      for (const id of f.runs) locations.set(id, f.id);
    const shown = all.filter(({ run }) =>
      deleted ? run.deleted : !run.deleted && locations.get(run.id) === folder?.id,
    );
    const signature = JSON.stringify([
      active,
      deleted,
      count,
      folders.all,
      folder?.id,
      all.map((v) => [v.run.id, v.run.deleted, v.run.game]),
      shown.map((v) => [v.run, v.conflict]),
    ]);
    if (signature === lastCards) return;
    lastCards = signature;
    panel.render(folder, deleted, new Map(all.filter((v) => !v.run.deleted).map((v) => [v.run.id, v.run])));
    trash.hidden = !count;
    trash.textContent = deleted ? "Back to Nuzlockes" : "Trash (" + count + ")";
    cards.replaceChildren();
    cards.toggleAttribute("data-deleted", deleted);
    const compact = shown.length > maxLargeCards;
    cards.toggleAttribute("data-compact", compact);
    if (!shown.length && (folder || !folders.all.length))
      cards.textContent = folder ? "This folder is empty." : "No Nuzlockes yet.";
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
      const { sprite: mascot, color } = games[run.game];
      card.style.setProperty("--game", color);
      card.style.setProperty("--game-ink", controlColors(color).ink);
      card.querySelector<HTMLImageElement>(".banner-mascot")!.src = mascots[mascot];
      const badges = checkpointsFor(run).filter((c) => c.badge);
      const earned = badges.filter((c) => c.earned).length;
      const strip = card.querySelector<HTMLElement>(".run-badges")!;
      strip.hidden = compact || !badges.length;
      const bar = card.querySelector<HTMLElement>(".badge-bar")!;
      bar.hidden = !compact || !badges.length;
      bar.style.setProperty("--earned", String(earned / (badges.length || 1)));
      for (const { badge, earned } of compact ? [] : badges) {
        const image = new Image();
        image.src = awardIcon(run.game, badge!);
        image.alt = "";
        image.toggleAttribute("data-earned", earned);
        strip.append(image);
      }
      const fallen = bench(run).fallen.length;
      card.querySelector("strong")!.textContent = run.title;
      card.querySelector("small")!.textContent = deleted
        ? "Restore"
        : conflict
          ? "Review edit"
          : gameName(run) +
            (compact ? "" : " · " + party.length + " in party") +
            (fallen ? " · " + fallen + " dead" : "");
      card.querySelector<HTMLElement>(".current-run")!.hidden = deleted || active !== run.id;
      if (badges.length)
        open.setAttribute("aria-description", earned + " of " + badges.length + " badges earned");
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
      const actions = card.querySelector<HTMLElement>(".actions")!;
      const more = card.querySelector<HTMLButtonElement>(".more")!;
      if (deleted || !compact) more.remove();
      if (deleted) actions.remove();
      else {
        if (compact) actionMenu(more, actions, run.title);
        card.querySelector<HTMLButtonElement>(".move")!.onclick = () => panel.move(run);
        for (const mode of ["rename", "copy", "delete"] as const) {
          const button = card.querySelector<HTMLButtonElement>("." + mode)!;
          button.onclick = () => edit(mode, run);
        }
      }
      cards.append(card);
    }
  }

  const starters = get("#starters");
  function starterChoices(choice: GameChoice, randomized: boolean) {
    const { game } = choice;
    starters.toggleAttribute("data-names", !!choice.customGame?.definition);
    get("#starter-field legend").textContent = hackOf(game)?.starterPair
      ? "Start with Plusle and Minun · choose a lead (optional)"
      : "First Pokémon (optional)";
    const selectedId = starters.querySelector<HTMLButtonElement>("[aria-pressed=true]")?.value;
    const choices = journeyFor(choice).starters;
    starters.replaceChildren();
    for (const species of choices) {
      const id = species.toLowerCase();
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.tooltip = "";
      button.ariaLabel = species;
      button.value = id;
      button.ariaPressed = String(selectedId === id);
      const image = sprite(splitForm(species).species);
      if (randomized) void prepareIcon(image.src, false, 30).then(({ src }) => { image.src = src; });
      button.append(image);
      if (choice.customGame?.definition || (randomized && choices.length <= 3)) button.append(species);
      button.onclick = () => {
        const selected = button.ariaPressed !== "true";
        for (const option of starters.children)
          option.ariaPressed = String(option === button && selected);
      };
      starters.append(button);
    }
  }
  // Who goes on: past Champs and the winning team, unless changed here.
  const champs = get("#champs-choices");
  function champChoices(run: Run) {
    const { groups } = travelers(run);
    champs.replaceChildren();
    for (const { name, members, on, lost } of groups) {
      const group = document.createElement("div");
      group.role = "group";
      group.ariaLabel = name;
      const heading = document.createElement("div");
      heading.className = "group-name";
      const label = document.createElement("small");
      label.textContent = name;
      heading.append(label);
      const list = document.createElement("div");
      if (lost) list.className = "fallen";
      const all = document.createElement("button");
      all.type = "button";
      const picks = () => Array.from(list.children as HTMLCollectionOf<HTMLButtonElement>);
      const everyone = () => picks().every((b) => b.ariaPressed === "true");
      const describe = () => {
        all.textContent = everyone() ? "Select none" : "Select all";
        all.ariaLabel = all.textContent + ": " + name;
      };
      all.onclick = () => {
        const on = String(!everyone());
        for (const pick of picks()) pick.ariaPressed = on;
        describe();
      };
      if (members.length > 1) heading.append(all);
      for (const member of members) {
        const button = document.createElement("button");
        button.type = "button";
        button.value = member.id;
        button.ariaLabel = memberLabel(member);
        button.dataset.tooltip = "";
        button.ariaPressed = String(on);
        button.append(sprite(member.species, member.details));
        button.onclick = () => {
          button.ariaPressed = String(button.ariaPressed !== "true");
          describe();
        };
        list.append(button);
      }
      describe();
      group.append(heading, list);
      champs.append(group);
    }
    get("#champs-note").textContent =
      (champs.childElementCount ? "" : "No Pokémon to bring. ") +
      (groups.some((g) => g.lost) ? "The dead keep their cause of death. " : "") +
      "“" + run.title + "” stays as it is, and the new Nuzlocke keeps its rules.";
  }
  function edit(
    mode: "new" | "next" | "rename" | "copy" | "delete" | "import",
    run?: Run,
    choice: GameChoice = run ?? { game: "red" },
    pool?: Game[],
  ) {
    if (!views) return;
    const deleting = mode === "delete";
    const next = mode === "next";
    const starting = mode === "new" || next;
    const verb = { new: "New", next: "Next", rename: "Rename", copy: "Copy", delete: "Delete", import: "Import" }[
      mode
    ];
    get("#run-action").textContent = pool ? "Randomize a Nuzlocke" : verb + " Nuzlocke" + (deleting ? "?" : "");
    form.toggleAttribute("data-random", !!pool);
    get<HTMLElement>("#run-preview").replaceChildren(...(mode === "import" ? [savePreview(run!)] : []));
    const option = get("#run-stats-option");
    option.replaceChildren();
    const stats = mode === "import" && run?.members.some(hasHiddenStats) && statsOption(option, games[run.game].gen);
    chosen.hidden = !starting || !!pool;
    get("#champs-field").hidden = !next;
    if (next) champChoices(run!);
    const updateGame = (picked: GameChoice) => {
      if (!title.value.trim() || title.value === gameTitle(choice.game, choice.customGame))
        title.value = gameTitle(picked.game, picked.customGame);
      choice = picked;
      if (!pool) showGame(chosen, choice);
      get("#starter-field").hidden = !isGuided(choice);
      if (isGuided(choice)) starterChoices(choice, !!pool);
      else starters.replaceChildren();
    };
    const creating = starting || mode === "copy" || mode === "import";
    runFolder.parentElement!.hidden = !creating || !folders.all.length;
    panel.choices(
      runFolder,
      next ? folders.containing(run!.id)?.id : library.open ? panel.current()?.id : undefined,
    );
    title.disabled = deleting;
    get("#run-form label").hidden = deleting;
    title.value =
      mode === "copy"
        ? "Copy of " + cut(run!.title, 56)
        : ((next ? undefined : run?.title) ?? gameTitle(choice.game, choice.customGame));
    if (
      mode === "import" &&
      [...views.values()].some((v) => !v.run.deleted && v.run.title === title.value)
    )
      title.value = cut(title.value, 53) + " (imported)";
    title.setCustomValidity("");
    title.oninput = () => title.setCustomValidity("");
    let rules: Rules | undefined;
    random(pool, (game, rolled) => {
      if (!rules || game !== choice.game) updateGame({ game });
      rules = rolled;
    });
    if (starting && !pool) {
      updateGame(choice);
      chosen.onclick = () => pickGame(choice, updateGame);
    }
    if (!starting) get("#starter-field").hidden = true;
    for (const option of starters.children) option.ariaPressed = "false";
    get("#delete-message").hidden = !deleting;
    get("#delete-message").textContent = deleting
      ? "Move “" + run!.title + "” to Trash for everyone? You can restore it later."
      : "";
    const submit = get("#confirm-run");
    submit.textContent = starting ? "Create" : mode === "rename" ? "Save" : verb;
    submit.classList.toggle("danger", deleting);
    get("#run-form form").onsubmit = (e) => {
      e.preventDefault();
      const name = title.value.trim();
      if (!deleting && !validTitle(name)) {
        title.setCustomValidity("Enter a title.");
        title.reportValidity();
        return;
      }
      if (creating) {
        const { game, customGame } = choice;
        const starter = starters.querySelector<HTMLButtonElement>("[aria-pressed=true]");
        const change = next
          ? nextRun(run!, {
              title: name,
              game,
              customGame,
              ...(starter && { starter: starter.ariaLabel }),
              members: Array.from(
                champs.querySelectorAll<HTMLButtonElement>("[aria-pressed=true]"),
                (b) => b.value,
              ),
            })
          : run
          ? fromSave(run, name)
          : newRun({
              title: name,
              game,
              customGame,
              rules,
              starter: starter?.ariaLabel,
              guided: isGuided(choice) ? true : undefined,
            });
        const create = () => {
          if (!client().change(change)) return false;
          if (stats) showHiddenStats(stats.input.checked);
          form.close();
          choose(change.id);
          if (runFolder.value) {
            try {
              folders.move(change.id, runFolder.value, true);
            } catch {
              showError("The Nuzlocke was created, but could not be filed. Find it in the main list.");
            }
          }
          return true;
        };
        const first = change.copy?.members[0];
        if (starter && (!run || next) && first?.species && catchPrompt()) {
          askCatch({
            run: createRun(change), species: first.species, form: first.details?.form,
            level: first.level, levels: [first.level],
            save: ({ name, details }) => {
              first.name = name;
              first.details = { ...details, ...(first.details?.form && { form: first.details.form }) };
              return create();
            },
          });
        } else create();
      } else if (run) {
        const id = crypto.randomUUID();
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
    else if (!pool) title.select();
    if (pool || mode === "import") form.scrollTop = 0;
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
    panel.browse(active);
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
        pickGame(undefined, (game) => edit("new", undefined, game), {
          upload: (source) => openSave(source, true),
          randomize: (games) => edit("new", undefined, undefined, games),
        });
      };
  function startNext() {
    const run = views?.get(active)?.run;
    if (!run || run.deleted) return;
    dismissMenu();
    // Use the run as it stands once a game is picked, not when the picker opened.
    pickGame(undefined, (game) => {
      const latest = views.get(run.id)?.run;
      if (latest && !latest.deleted) edit("next", latest, game);
    });
  }
  get("#next-game").onclick = get("#next-game-tab").onclick = get("#next-game-won").onclick = startNext;
  get("#cancel-run").onclick = () => form.close();

  const file = get<HTMLInputElement>("#save-file");
  const fileError = get<HTMLDialogElement>("#file-error");
  function showError(message: string) {
    get("#file-error p").textContent = message;
    fileError.showModal();
  }
  get("#export-csv").onclick = async () => {
    dismissMenu();
    const current = views?.get(active)?.run;
    if (!current || current.deleted) return;
    const { rosterCsv } = await import("./csv.ts");
    // The mark at the start tells Excel the accents are UTF-8.
    const url = URL.createObjectURL(new Blob(["\ufeff" + rosterCsv(current)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = current.title.replace(/[\\/:*?"<>|]/g, "-") + ".csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  };
  get("#export-v1").onclick = async () => {
    dismissMenu();
    const current = views?.get(active)?.run;
    if (!current || current.deleted) return;
    (await import("./v1-text.ts")).exportV1(current);
  };
  get("#paste-v1").onclick = async () => {
    dismissMenu();
    (await import("./v1-text.ts")).pasteV1(host());
  };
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
  const host = (): Host => ({
    add: (change) => client().change(change),
    open: choose,
    current: () => views.get(active)?.run,
    update: (change) => client().change(change),
    folder: { select: (el) => panel.choices(el, library.open ? panel.current()?.id : undefined), any: () => folders.all.length > 0, move: (id, to) => folders.move(id, to, true) },
  });
  file.onchange = () => {
    const source = file.files?.[0];
    file.value = "";
    if (source) void openSave(source);
  };
  // Opens the right import window for a file, and says whether it could be read. A fresh one
  // doesn't offer to update the open run.
  async function openSave(source: File, fresh = false) {
    try {
      if (gameSaveName.test(source.name)) {
        if (source.size > archiveLimit) throw Error("Choose a game save up to 16 MiB.");
        const target = fresh ? { ...host(), current: () => undefined } : host();
        await importGame(new Uint8Array(await source.arrayBuffer()), source.name, target, showError, gameFiles);
        return true;
      }
      // A renamed v1 save still starts like the JSON it is.
      if (/\.json$/i.test(source.name) || /^\ufeff?\s*[{["]/.test(await source.slice(0, 64).text())) {
        importV1(await source.text(), host());
        return true;
      }
      if (source.size > maxBytes) throw Error("The file exceeds the 4 MiB limit.");
      const save = decodeSave(new Uint8Array(await source.arrayBuffer()));
      const game = save.game ?? "red";
      if (!isGame(game)) throw Error("This game version is not supported.");
      const change = fromSave(save);
      if (!validChange(change)) throw Error("This save contains an unsupported Pokémon or roster.");
      const run = createRun(change);
      edit("import", run);
      return true;
    } catch (error) {
      showError(
        error instanceof Error && !(error instanceof TypeError)
          ? error.message
          : "Could not read this Nuzlocke file.",
      );
      return false;
    }
  }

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
  return { refresh, choose, folders, get views() { return views; } };
}
