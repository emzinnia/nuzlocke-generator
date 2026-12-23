import species from "../data/core/pokemon.json" with { type: "json" };
import { artFor } from "./appearance.ts";
import { autocomplete } from "./ui/autocomplete.ts";
import { readIdentity, type Identity } from "./presence.ts";
import { searchKey } from "./utils/pokemon.ts";
import type { Person } from "./sync.ts";
import fallbackIcon from "./assets/icons/pokemon/unknown.png";
import "./people.css";

// Each browser picks its own Pokémon and name, shown to everyone on a shared
// run. It's a personal setting, so it stays in this browser.
const storageKey = "nuzlocke-identity-v1";
const firstPicks = [
  "Pikachu", "Eevee", "Bulbasaur", "Charmander", "Squirtle", "Chikorita", "Cyndaquil",
  "Totodile", "Treecko", "Torchic", "Mudkip", "Piplup", "Togepi", "Psyduck", "Snorlax",
  "Jigglypuff", "Meowth", "Pichu", "Ditto", "Rowlet", "Sprigatito", "Fuecoco", "Quaxly",
];
const names = new Map(species.map((name) => [searchKey(name), name]));
export const knownSpecies = (value: string) => names.get(searchKey(value));

export function loadIdentity(): Identity {
  try {
    const saved = readIdentity(JSON.parse(localStorage.getItem(storageKey) ?? "null"));
    if (saved) return saved;
  } catch {
    /* Pick a new one. */
  }
  const identity = {
    name: "",
    icon: firstPicks[Math.floor(Math.random() * firstPicks.length)],
    shiny: false,
  };
  saveIdentity(identity);
  return identity;
}
function saveIdentity(identity: Identity) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(identity));
  } catch {
    /* Use it for this visit only. */
  }
}

export const iconFor = (p: { icon?: string; shiny?: boolean }) =>
  p.icon ? artFor(p.icon, p.shiny ? { shiny: "1" } : undefined).icon : fallbackIcon;
// Icons have wide transparent margins around the Pokémon. Trim them, so the
// whole Pokémon can be scaled to fill a small box without being cut off.
const trimmed = new Map<string, Promise<string>>();
function trim(src: string) {
  let result = trimmed.get(src);
  if (!result) {
    result = (async () => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
      let left = width, top = height, right = -1, bottom = -1;
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (data[(y * width + x) * 4 + 3] > 8) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
      if (right < 0) return src;
      const out = document.createElement("canvas");
      out.width = right - left + 1;
      out.height = bottom - top + 1;
      out.getContext("2d")!.drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height);
      return out.toDataURL();
    })().catch(() => src);
    trimmed.set(src, result);
  }
  return result;
}
// Show a person's Pokémon in an image, trimmed to the Pokémon itself.
export function showIcon(img: HTMLImageElement, p: { icon?: string; shiny?: boolean }) {
  const src = iconFor(p);
  if (img.dataset.icon === src) return;
  img.dataset.icon = src;
  void trim(src).then((url) => {
    if (img.dataset.icon === src) img.src = url;
  });
}
// Someone who didn't choose a name goes by their Pokémon.
export const nameOf = (p: Person | Identity) => p.name || ("icon" in p && p.icon) || "Trainer";
const roleName = (p: Person) =>
  p.role === "owner" ? "Owner" : p.role === "editor" ? "Can edit" : "View only";

export function peoplePanel(send: (identity: Identity) => void) {
  const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const button = get<HTMLButtonElement>("presence");
  const avatars = get<HTMLElement>("avatars");
  const list = get<HTMLUListElement>("people-list");
  const pokemon = get<HTMLInputElement>("me-pokemon");
  const shiny = get<HTMLInputElement>("me-shiny");
  const name = get<HTMLInputElement>("me-name");
  const icon = get<HTMLImageElement>("me-icon");
  let identity = loadIdentity();
  let people: Person[] = [];
  let nameTimer = 0;

  function fill() {
    if (document.activeElement !== pokemon) pokemon.value = identity.icon;
    if (document.activeElement !== name) name.value = identity.name;
    shiny.checked = identity.shiny;
    name.placeholder = identity.icon;
    showIcon(icon, identity);
  }
  function change(next: Partial<Identity>) {
    const value = readIdentity({ ...identity, ...next });
    if (!value) return;
    identity = value;
    saveIdentity(identity);
    fill();
    send(identity);
  }
  autocomplete(
    pokemon,
    () => species.map((value) => ({ value, icon: artFor(value).icon })),
    false,
    () => {
      const chosen = knownSpecies(pokemon.value);
      if (chosen) change({ icon: chosen });
    },
  );
  pokemon.onchange = () => {
    const chosen = knownSpecies(pokemon.value);
    if (chosen) change({ icon: chosen });
    else pokemon.value = identity.icon;
  };
  shiny.onchange = () => change({ shiny: shiny.checked });
  name.oninput = () => {
    clearTimeout(nameTimer);
    nameTimer = window.setTimeout(() => change({ name: name.value }), 300);
  };
  name.onchange = () => {
    clearTimeout(nameTimer);
    change({ name: name.value });
  };
  get<HTMLFormElement>("me").onsubmit = (event) => event.preventDefault();
  fill();
  send(identity);

  function person(p: Person) {
    const item = document.createElement("li");
    const img = document.createElement("img");
    showIcon(img, p);
    img.alt = "";
    const label = document.createElement("span");
    label.textContent = nameOf(p) + (p.self ? " (you)" : "");
    const role = document.createElement("small");
    role.textContent = roleName(p);
    item.append(img, label, role);
    return item;
  }
  return {
    get identity() {
      return structuredClone(identity);
    },
    set(next: unknown) {
      const value = readIdentity({ ...identity, ...(next as object) });
      if (!value) return false;
      if (!knownSpecies(value.icon)) return false;
      change({ ...value, icon: knownSpecies(value.icon)! });
      return true;
    },
    // Everyone on the run being shown, including this page.
    show(here: Person[]) {
      const key = JSON.stringify(here);
      if (key === JSON.stringify(people)) return;
      people = here;
      // The others first, then you.
      const sorted = [...here].sort((a, b) => Number(!!a.self) - Number(!!b.self));
      avatars.replaceChildren(
        ...sorted.slice(-4).map((p) => {
          const img = document.createElement("img");
          showIcon(img, p);
          img.alt = "";
          return img;
        }),
      );
      list.replaceChildren(...sorted.map(person));
      button.toggleAttribute("data-alone", here.length <= 1);
      button.ariaLabel = here.length
        ? "Connected: " +
          here.map((p) => (p.self ? "You" : nameOf(p)) + (p.role === "owner" ? "" : " (" + p.role + ")")).join(", ")
        : "Connected editors";
    },
  };
}
