import alpha from "./assets/icons/alpha-icon.png";
import shiny from "./assets/icons/key-item/shiny-charm.png";
import egg from "./img/egg-model.png";
import mvp from "./assets/mvp-crown.png";
import item from "./assets/icons/hold-item/leftovers.png";
import friendship from "./assets/icons/hold-item/soothe-bell.png";
import teraType from "./assets/icons/tera/stellar.png";
import ball from "./assets/icons/pokeball/poke.png";
import met from "./assets/icons/key-item/town-map.png";
import method from "./assets/icons/key-item/fishing-rod.png";
import badges from "./img/checkpoints/boulder-badge.png";

// Game items where one fits the field, and line icons for the rest.
const sprites = { alpha, shiny, egg, mvp, item, friendship, teraType, ball, met, method, badges };
const symbols = {
  nickname: "M2 3h10l10 10-9 9L2 11zM8 7a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z",
  level: "m4 12 8-8 8 8M4 20l8-8 8 8",
  dex: "M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
  species:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h7m6 0h7m-7 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z",
  types: "m12 3 10 5-10 5L2 8zM2 13l10 5 10-5M3 17l9 5 9-5",
  form: "m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10",
  gender: "M15 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM14 6l6-4M15 2h5v5M9 17v6M6 20h6",
  gift: "M3 8h18v4H3zM5 12v9h14v-9M12 8v13M12 8C1 8 5-3 12 8ZM12 8C23 8 19-3 12 8Z",
  ability: "m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z",
  nature: "M4 20C5 10 10 5 20 4c-1 10-6 15-16 16ZM4 20l9-9",
  moves: "M13 2 4 14h7l-1 8 9-12h-7z",
  Stat: "M3 21h18M6 17v-5M11 17V5M16 17V9",
  IV: "M8 2c0 5 8 5 8 10s-8 5-8 10M16 2c0 5-8 5-8 10s8 5 8 10M9 5h6M9 19h6M10 9.5h4M10 14.5h4",
  EV: "m3 17 6-6 4 4 8-8M15 7h6v6",
  origin:
    "M6 8h12a4 4 0 0 1 4 4v3a3 3 0 0 1-5.1 2.1L15 15H9l-1.9 2.1A3 3 0 0 1 2 15v-3a4 4 0 0 1 4-4ZM7 10v4M5 12h4M15 12h.01M18 12h.01",
  metLevel: "M3 20h5v-5h5v-5h5V5h3",
  metDate: "M4 5h16v16H4zM4 10h16M8 3v4M16 3v4",
  tradedFor: "M4 8h15l-4-4M20 16H5l4 4",
  status: "M2 12h4l3-8 6 16 3-8h4",
  linkedTo:
    "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  checkpoints: "M5 22V3M5 3h13l-3 4.5 3 4.5H5",
  deathDate: "M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M10 13l4 4M14 13l-4 4",
  cause:
    "M12 2a8 8 0 0 0-8 8c0 3 1.4 5 3 6v5h10v-5c1.6-1 3-3 3-6a8 8 0 0 0-8-8ZM8 11a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M13 11a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0M10 21v-3M14 21v-3",
  notes: "M4 3h11l5 5v13H4zM15 3v5h5M8 12h8M8 16h8M8 20h5",
  extra: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  hidden:
    "M3 3l18 18M9 5.5c1-.3 2-.5 3-.5 6 0 10 7 10 7s-1.1 2-3.2 4M6 7C3.5 9 2 12 2 12s4 7 10 7c1.7 0 3.2-.5 4.5-1.1M10 10a3 3 0 0 0 4 4",
};

// Keep the native input and its label as one target in both editors.
export function decorateFlag(label: HTMLLabelElement, key: string) {
  if (!Object.hasOwn(sprites, key) && !Object.hasOwn(symbols, key)) return;
  label.classList.add("flag");
  label.dataset.flag = key;
  if (Object.hasOwn(symbols, key)) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", symbols[key as keyof typeof symbols]);
    svg.append(path);
    label.prepend(svg);
  } else {
    const img = new Image();
    img.alt = "";
    img.src = sprites[key as keyof typeof sprites];
    label.prepend(img);
  }
}
