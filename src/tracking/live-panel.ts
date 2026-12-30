import { element } from "../save-preview.ts";
import type { Tracker } from "./controller.ts";
import { labels, type LinkSettings } from "./sources.ts";

type State = ReturnType<Tracker["api"]["state"]>;
type Method = "save" | "souldew" | "pokelink";
type Button = (text: string, click: () => unknown, style?: string) => HTMLButtonElement;

function field(label: string, control: HTMLElement) {
  const node = element("label", "tracking-field");
  node.append(label, control);
  return node;
}

export function methodPicker(api: Tracker["api"], button: Button) {
  let method: Method = "save";
  function tabs(parent: HTMLElement, render: () => void) {
    const bar = element("div", "tracking-tabs");
    bar.role = "group";
    bar.ariaLabel = "Game connection";
    for (const key of ["save", "souldew", "pokelink"] as const) {
      const tab = button(key === "save" ? "Save file" : labels[key], () => {
        method = key;
        render();
        parent.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
      });
      tab.ariaPressed = String(method === key);
      bar.append(tab);
    }
    parent.append(bar);
  }
  function form(s: State) {
    const source = method === "pokelink" ? "pokelink" : "souldew";
    const dew = source === "souldew";
    const panel = element("section", "tracking-source tracking-live-form");
    const heading = element("h3", "", "Connect " + labels[source]);
    const hint = element("p", "", dew ?
      "Open Stream → Open API in souldew. Enable the token for a website, then enter it here. The current run will stay paired to this tab." :
      "Use the port from your local PokéLink browser source. Choose a username for multiplayer. Supports classic Socket.IO overlays.");
    const port = element("input", "");
    port.type = "number";
    port.min = "1024";
    port.max = "65535";
    port.value = dew ? "47390" : "3000";
    const user = element("input", "");
    user.autocomplete = "off";
    user.placeholder = "Single player";
    const slot = element("select", "");
    for (let i = 1; i <= 4; i++) slot.add(new Option("Player " + i, "p" + i));
    const token = element("input", "");
    token.type = "password";
    token.autocomplete = "off";
    token.spellcheck = false;
    token.placeholder = "From souldew’s Stream page";
    const grid = element("div", "tracking-grid");
    grid.append(field("Local port", port), dew ? field("Player slot", slot) : field("Username", user));
    panel.append(heading, hint, grid);
    if (dew) panel.append(field("API token", token));
    const deaths = element("select", "");
    deaths.add(new Option("Review each possible loss", "review"));
    deaths.add(new Option("Automatically record confirmed losses", "automatic"));
    deaths.add(new Option("Log deaths myself", "manual"));
    deaths.value = s.options.deaths;
    const auto = element("input", "");
    auto.type = "checkbox";
    auto.checked = s.options.automatic;
    const option = element("label", "tracking-option");
    option.append(auto, "Apply routine progress after the first review");
    const details = element("p", "tracking-help", "Automatic losses need a reported death or a drop from positive to zero HP. The first frame, uncertain matches and wipes always wait for review.");
    const start = button("Connect " + labels[source], () => {
      const settings: LinkSettings = { source, port: port.valueAsNumber };
      if (dew) {
        settings.player = slot.value;
        if (token.value.trim()) settings.token = token.value.trim();
      } else if (user.value.trim()) settings.player = user.value.trim();
      api.configure({ automatic: auto.checked, deaths: deaths.value as State["options"]["deaths"] });
      api.startLive(settings);
      token.value = "";
    }, "primary");
    panel.append(field("Deaths", deaths), option, details, start);
    return panel;
  }
  return { tabs, form, get live() { return method !== "save"; } };
}

export function liveSummary(s: State) {
  const live = s.live!;
  const section = element("div", "tracking-live-summary");
  const info = [live.label, live.location, live.time].filter(Boolean);
  if (live.badges !== undefined) {
    const n = typeof live.badges === "number" ? live.badges : live.badges.length;
    info.push(n + (n === 1 ? " badge" : " badges"));
  }
  if (info.length) section.append(element("strong", "", info.join(" · ")));
  if (live.opponent) section.append(element("span", "", "Facing " + live.opponent));
  if (live.wipe) section.append(element("strong", "tracking-wipe", "Wipe reported"));
  if (live.network && !s.paused) section.append(element("span", "", live.network));
  if (live.offline) section.append(element("span", "", "Last known party · player offline"));
  if (live.queued) section.append(element("span", "", live.queued + " updates waiting"));
  return section;
}
