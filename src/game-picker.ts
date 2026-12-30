import { hackFor, supportLabels } from "./rom-hack-support.ts";
import { definitionDialog } from "./definition-dialog.ts";
import { controlColors } from "./utils/color.ts";
import { searchKey } from "./utils/pokemon.ts";
import {
  games,
  generations,
  genName,
  rosterName,
  gameName,
  hackOf,
  validCustomGame,
  sameGame,
  type Game,
  type Hack,
  type GameChoice,
} from "./games.ts";
import { mascots } from "./mascots.ts";

const ids = Object.keys(games) as Game[];

export function showGame(button: HTMLButtonElement, choice: GameChoice) {
  const id = choice.game;
  const name = gameName(choice);
  const { sprite, color } = games[id];
  const art = document.createElement("span");
  art.className = "mascot";
  const { fill, ink, hover } = controlColors(color);
  button.style.setProperty("--game", fill);
  button.style.setProperty("--game-ink", ink);
  button.style.setProperty("--game-hover", hover);
  const image = new Image();
  image.alt = "";
  image.src = mascots[sprite];
  art.append(image);
  button.dataset.game = id;
  button.toggleAttribute("data-custom", !!choice.customGame);
  button.dataset.name = name;
  button.replaceChildren(art, name);
}

// Keep each game one keyboard stop. The status text is visible before a run
// starts, including on touch screens where there is no hover interaction.
function showSupport(button: HTMLButtonElement, hack: Hack) {
  const summary = document.createElement("span");
  summary.className = "hack-info";
  const title = document.createElement("span");
  title.className = "hack-title";
  title.append(button.dataset.name!);
  const version = document.createElement("small");
  version.textContent = "v" + hack.version + " · " + hack.mode;
  title.append(version);
  const support = document.createElement("span");
  support.className = "hack-support";
  const statuses = [];
  for (const [key, label] of supportLabels) {
    const value = hack.support[key];
    const status = document.createElement("span");
    status.dataset.support = value;
    status.textContent = (value === "yes" ? "✓ " : value === "no" ? "– " : "◐ ") +
      label + (value === "partial" ? " (partial)" : value === "no" ? " unavailable" : "");
    support.append(status);
    statuses.push(label + " " + (value === "no" ? "unavailable" : value === "yes" ? "supported" : "partial"));
  }
  const note = document.createElement("span");
  const reading = hack.saveInfo ? [
    "Choose your edition for experimental save import.",
    !hack.saveInfo.badges && "Set progress manually.",
    hack.liveInfo && "Pair mGBA for the party only.",
  ].filter(Boolean).join(" ") : "";
  note.textContent = [hack.notes, reading].filter(Boolean).join(" ");
  note.className = "hack-notes";
  summary.append(title, support, note);
  button.classList.add("hack-option");
  button.ariaLabel = button.dataset.name!;
  button.ariaDescription = [version.textContent, ...statuses, note.textContent].join(". ");
  button.replaceChildren(button.firstElementChild!, summary);
}

export function customGameEditor() {
  const dialog = document.querySelector<HTMLDialogElement>("#custom-game")!;
  const name = dialog.querySelector("input")!;
  const base = dialog.querySelector<HTMLSelectElement>("#base-game")!;
  const roster = dialog.querySelector<HTMLSelectElement>("#roster-gen")!;
  // A hack is already a changed game, so custom games start from an original.
  for (const game of ids) if (!hackOf(game)) base.add(new Option(games[game].name, game));
  for (const i of generations.keys()) roster.add(new Option(rosterName(i + 1), String(i + 1)));
  dialog.querySelector<HTMLButtonElement>(".form-actions button")!.onclick = () => dialog.close();
  name.oninput = () => name.setCustomValidity("");
  return (
    current: GameChoice | undefined,
    initialName: string,
    select: (choice: GameChoice) => void,
  ) => {
    if (current?.customGame?.definition) return definitionDialog(current.customGame.definition, select);
    dialog.querySelector<HTMLButtonElement>("#custom-definition")!.onclick = () => definitionDialog(undefined, (choice) => {
      dialog.close();
      select(choice);
    });
    name.value = current?.customGame?.name ?? initialName;
    name.setCustomValidity("");
    base.value = current && !hackOf(current.game) ? current.game : "firered";
    roster.value = String(current?.customGame?.gen ?? generations.length);
    dialog.querySelector("form")!.onsubmit = (event) => {
      event.preventDefault();
      const customGame = { name: name.value.trim(), gen: Number(roster.value) };
      if (!validCustomGame(customGame)) {
        name.setCustomValidity("Enter a game name.");
        name.reportValidity();
        return;
      }
      dialog.close();
      select({ game: base.value as Game, customGame });
    };
    dialog.showModal();
    name.select();
  };
}

export function gamePicker(
  custom: ReturnType<typeof customGameEditor>,
  savedGames: () => GameChoice[],
) {
  const dialog = document.querySelector<HTMLDialogElement>("#game-picker")!;
  const search = dialog.querySelector("input")!;
  const generation = dialog.querySelector<HTMLSelectElement>("#generation")!;
  const sort = dialog.querySelector<HTMLSelectElement>("#game-sort")!;
  const list = dialog.querySelector<HTMLElement>("#game-results")!;
  const empty = dialog.querySelector<HTMLElement>("#no-games")!;
  for (const gen of generations)
    generation.add(new Option("Gen " + gen, String(generation.options.length)));

  // A new run can start from a save instead. It says whether the file could be read.
  const saves = dialog.querySelector<HTMLElement>("#start-from-save")!;
  const randomize = dialog.querySelector<HTMLButtonElement>("#randomize")!;
  let pool: Game[] = [];
  const file = saves.querySelector("input")!;
  let upload: ((file: File) => Promise<boolean>) | undefined;
  let reading = false;
  file.accept = document.querySelector<HTMLInputElement>("#save-file")!.accept;
  async function read(source?: File) {
    if (!source || !upload || reading) return;
    reading = true;
    // After a file that can't be read, the games are still here to choose from.
    if (await upload(source)) dialog.close();
    reading = false;
  }
  saves.querySelector("button")!.onclick = () => file.click();
  file.onchange = () => {
    void read(file.files?.[0]);
    file.value = "";
  };
  const over = (on: boolean) => saves.toggleAttribute("data-over", on);
  dialog.ondragover = (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    // Taken even when there's nothing to do with it, so the browser doesn't open the file.
    event.preventDefault();
    if (upload) over(true);
    else event.dataTransfer.dropEffect = "none";
  };
  dialog.ondragleave = (event) => {
    if (!dialog.contains(event.relatedTarget as Node | null)) over(false);
  };
  dialog.ondrop = (event) => {
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    over(false);
    void read(event.dataTransfer.files[0]);
  };

  let current: GameChoice | undefined;
  let select: (choice: GameChoice) => void;
  dialog.querySelector<HTMLButtonElement>("#open-definition")!.onclick = () =>
    definitionDialog(undefined, (choice) => {
      dialog.close();
      select(choice);
    }, savedGames);
  const customButton = dialog.querySelector<HTMLButtonElement>("#new-custom-game")!;
  const addSearch = dialog.querySelector<HTMLButtonElement>("#add-search-game")!;
  addSearch.onclick = customButton.onclick = () =>
    custom(undefined, search.value.trim(), (choice) => {
      dialog.close();
      select(choice);
    });

  function render() {
    const query = searchKey(search.value);
    const choices: GameChoice[] = ids.map((game) => ({ game }));
    const seen = new Set<string>();
    for (const entry of [...(current ? [current] : []), ...savedGames()]) {
      if (!entry.customGame) continue;
      const key = JSON.stringify([entry.game, entry.customGame.name, entry.customGame.gen, entry.customGame.definition]);
      if (seen.has(key)) continue;
      seen.add(key);
      choices.push({ game: entry.game, customGame: entry.customGame });
    }
    const genOf = (c: GameChoice) => c.customGame?.gen ?? games[c.game].gen;
    // Hacks follow the original games in their own section, whichever way those are sorted.
    const groupOf = (c: GameChoice) => (hackFor(c) ? generations.length + 1 : genOf(c));
    const filtered = choices.filter((choice) => {
      const { region, sprite, name } = games[choice.game];
      const gen = genOf(choice);
      if (generation.value && gen !== Number(generation.value)) return false;
      const hack = hackFor(choice);
      return [choice.game, name, gameName(choice), choice.customGame?.definition?.region ?? region, sprite, genName(gen), "Gen " + gen,
        ...(hack ? ["ROM hack", hack.by, hack.mode, hack.base, name + " " + hack.mode, name + " " + hack.version] : [])].some(
        (value) => searchKey(value).includes(query),
      );
    });
    // Narrow a roll with the same search and generation filter as a manual pick.
    // Hacks are opt-in unless the search is specifically for one.
    const matching = filtered.filter((choice) => !choice.customGame).map((choice) => choice.game);
    pool = matching.filter((id) => !hackOf(id));
    if (!pool.length) pool = matching;
    randomize.disabled = !pool.length;
    const alphabetical = sort.value === "name" || sort.value === "reverse";
    if (alphabetical) {
      const direction = sort.value === "name" ? 1 : -1;
      filtered.sort((a, b) => direction * gameName(a).localeCompare(gameName(b), "en"));
    } else {
      const direction = sort.value === "latest" ? -1 : 1;
      filtered.sort(
        (a, b) => Number(!!hackFor(a)) - Number(!!hackFor(b)) || direction * (genOf(a) - genOf(b)),
      );
    }
    list.replaceChildren();
    empty.hidden = filtered.length !== 0;
    const typed = search.value.trim();
    addSearch.hidden = !typed || choices.some((c) => searchKey(gameName(c)) === query);
    addSearch.textContent = "Add “" + typed + "”";
    let previous = 0;
    for (const choice of filtered) {
      const gen = genOf(choice);
      const hack = hackFor(choice);
      const group = groupOf(choice);
      if (!alphabetical && previous !== group) {
        const heading = document.createElement("h3");
        heading.textContent = hack ? "ROM hacks" : genName(gen);
        list.append(heading);
        previous = group;
      }
      const button = document.createElement("button");
      showGame(button, choice);
      if (hack) showSupport(button, hack);
      else if (alphabetical || choice.customGame) {
        const label = document.createElement("small");
        label.textContent = choice.customGame
          ? games[choice.game].name + " · " + rosterName(gen)
          : genName(gen);
        button.append(label);
        button.ariaLabel = gameName(choice);
      }
      if (current && sameGame(current, choice)) button.ariaCurrent = "true";
      button.onclick = () => {
        dialog.close();
        select(choice);
      };
      list.append(button);
    }
    list.scrollTop = 0;
  }

  search.oninput = generation.onchange = sort.onchange = render;
  function reset() {
    search.value = "";
    generation.value = "";
    render();
  }
  dialog.querySelector<HTMLButtonElement>("#clear-games")!.onclick = () => {
    reset();
    search.focus();
  };
  dialog.querySelector<HTMLButtonElement>("#close-games")!.onclick = () => dialog.close();
  search.form!.onsubmit = (e) => {
    e.preventDefault();
    const buttons = Array.from(list.querySelectorAll("button"));
    const query = searchKey(search.value);
    const exact = buttons.find((button) => searchKey(button.dataset.name!) === query);
    if (!buttons.length && !addSearch.hidden) addSearch.click();
    else (exact ?? buttons[0])?.click();
  };
  search.onkeydown = (e) => {
    if (e.isComposing || e.key !== "ArrowDown") return;
    e.preventDefault();
    list.querySelector("button")?.focus();
  };
  list.onkeydown = (e) => {
    if (!e.key.startsWith("Arrow")) return;
    const buttons = Array.from(list.querySelectorAll("button"));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index === -1) return;
    e.preventDefault();
    const step = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 1;
    let next = index + step;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const origin = buttons[index];
      while (buttons[next]?.offsetTop === origin.offsetTop) next += step;
      const adjacent = buttons[next + step];
      if (
        adjacent &&
        adjacent.offsetTop === buttons[next]?.offsetTop &&
        adjacent.offsetLeft === origin.offsetLeft
      )
        next += step;
    }
    if (next < 0) search.focus();
    else buttons[next]?.focus();
  };

  return (
    game: GameChoice | undefined,
    onSelect: (choice: GameChoice) => void,
    start?: { upload: (file: File) => Promise<boolean>; randomize: (pool: Game[]) => void },
  ) => {
    current = game;
    select = onSelect;
    upload = start?.upload;
    saves.hidden = randomize.hidden = !start;
    randomize.onclick = () => {
      dialog.close();
      start?.randomize(pool);
    };
    over(false);
    sort.value = "first";
    reset();
    dialog.showModal();
    if (matchMedia("(pointer:fine)").matches) search.focus({ preventScroll: true });
    list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
  };
}
