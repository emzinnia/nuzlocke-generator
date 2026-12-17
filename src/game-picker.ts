import { controlColors } from "./utils/color.ts";
import { searchKey } from "./utils/pokemon.ts";
import { games, type Game } from "./games.ts";
import { mascots } from "./mascots.ts";

const generations = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
const genName = (gen: number) => "Gen " + generations[gen - 1];
const ids = Object.keys(games) as Game[];

export function showGame(button: HTMLButtonElement, id: Game) {
  const { name, sprite, color } = games[id];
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
  button.replaceChildren(art, name);
}

export function gamePicker() {
  const dialog = document.querySelector<HTMLDialogElement>("#game-picker")!;
  const search = dialog.querySelector("input")!;
  const generation = dialog.querySelector<HTMLSelectElement>("#generation")!;
  const sort = dialog.querySelector<HTMLSelectElement>("#game-sort")!;
  const list = dialog.querySelector<HTMLElement>("#game-results")!;
  const empty = dialog.querySelector<HTMLElement>("#no-games")!;
  for (const gen of generations)
    generation.add(new Option("Gen " + gen, String(generation.options.length)));

  let current: Game | undefined;
  let select: (id: Game) => void;

  function render() {
    const query = searchKey(search.value);
    const filtered = ids.filter((id) => {
      const { name, gen, region, sprite } = games[id];
      if (generation.value && gen !== Number(generation.value)) return false;
      return [id, name, region, sprite, genName(gen), "Gen " + gen].some((value) =>
        searchKey(value).includes(query),
      );
    });
    const alphabetical = sort.value === "name" || sort.value === "reverse";
    if (alphabetical) {
      const direction = sort.value === "name" ? 1 : -1;
      filtered.sort((a, b) => direction * games[a].name.localeCompare(games[b].name, "en"));
    } else if (sort.value === "latest") filtered.sort((a, b) => games[b].gen - games[a].gen);
    list.replaceChildren();
    empty.hidden = filtered.length !== 0;
    let previous = 0;
    for (const id of filtered) {
      const { gen } = games[id];
      if (!alphabetical && previous !== gen) {
        const heading = document.createElement("h3");
        heading.textContent = genName(gen);
        list.append(heading);
        previous = gen;
      }
      const button = document.createElement("button");
      showGame(button, id);
      if (alphabetical) {
        const label = document.createElement("small");
        label.textContent = genName(gen);
        button.append(label);
        button.ariaLabel = games[id].name;
      }
      if (current === id) button.ariaCurrent = "true";
      button.onclick = () => {
        dialog.close();
        select(id);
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
  empty.querySelector("button")!.onclick = () => {
    reset();
    search.focus();
  };
  dialog.querySelector<HTMLButtonElement>("#close-games")!.onclick = () => dialog.close();
  search.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      const first = list.querySelector("button");
      if (e.key === "Enter") {
        const exact = Array.from(list.querySelectorAll("button")).find(
          (button) =>
            searchKey(games[button.dataset.game as Game].name) === searchKey(search.value),
        );
        (exact ?? first)?.click();
      } else first?.focus();
    }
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

  return (game: Game | undefined, onSelect: (id: Game) => void) => {
    current = game;
    select = onSelect;
    sort.value = "first";
    reset();
    dialog.showModal();
    if (matchMedia("(pointer:fine)").matches) search.focus({ preventScroll: true });
    list.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
  };
}
