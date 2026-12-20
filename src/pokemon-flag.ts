import alpha from "./assets/icons/alpha-icon.png";
import shiny from "./assets/icons/key-item/shiny-charm.png";
import egg from "./img/egg-model.png";
import mvp from "./assets/mvp-crown.png";

const sprites = { alpha, shiny, egg, mvp };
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
