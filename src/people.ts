import species from "../data/core/pokemon.json" with { type: "json" };
import { pokemonPicker } from "./pokemon-picker.ts";
import { showIcon } from "./person-icon.ts";
import { readIdentity, type Identity } from "./presence.ts";
import { searchKey } from "./utils/pokemon.ts";
import type { Person } from "./sync.ts";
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

// Someone who didn't choose a name goes by their Pokémon.
export const nameOf = (p: Person | Identity) => p.name || ("icon" in p && p.icon) || "Trainer";
const roleName = (p: Person) =>
  p.role === "owner" ? "Owner" : p.role === "editor" ? "Can edit" : "View only";

export function peoplePanel(send: (identity: Identity) => void) {
  const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const button = get<HTMLButtonElement>("presence");
  const avatars = get<HTMLElement>("avatars");
  const list = get<HTMLUListElement>("people-list");
  const name = get<HTMLInputElement>("me-name");
  const icon = get<HTMLImageElement>("me-icon");
  let identity = loadIdentity();
  let people: Person[] = [];
  let nameTimer = 0;

  function fill() {
    if (document.activeElement !== name) name.value = identity.name;
    name.placeholder = identity.icon;
    get("me-pick").ariaLabel = "Your Pokémon: " + (identity.shiny ? "shiny " : "") + identity.icon + ". Change";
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
  pokemonPicker({
    current: () => identity,
    pick: (icon) => change({ icon }),
    shiny: (on) => change({ shiny: on }),
  });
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
        ...sorted.slice(-3).map((p) => {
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
