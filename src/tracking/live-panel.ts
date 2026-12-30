import { element } from "../save-preview.ts";
import { downloadFile } from "../result.ts";
import type { Tracker } from "./controller.ts";
import { portDefault } from "./mgba-script.ts";
import { preset, supportsMGBA } from "./mgba.ts";
import { labels, type LinkSettings } from "./sources.ts";

type State = ReturnType<Tracker["api"]["state"]>;
type Method = "save" | "mgba" | "souldew" | "pokelink" | "image" | "layout";
type Button = (text: string, click: () => unknown, style?: string) => HTMLButtonElement;

export function field(label: string, control: HTMLElement) {
  const node = element("label", "tracking-field");
  node.append(label, control);
  return node;
}

export function methodPicker({ api, current }: Tracker, button: Button) {
  let method: Method = "save";
  function tabs(parent: HTMLElement, render: () => void) {
    const bar = element("div", "tracking-tabs");
    bar.role = "group";
    bar.ariaLabel = "Game connection";
    for (const key of ["save", "mgba", "souldew", "pokelink", "image", "layout"] as const) {
      const tab = button(key === "save" ? "Save file" : key === "image" ? "Team image" : key === "layout" ? "Layout" : labels[key], () => {
        if (key === method) return;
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
    const source = method === "save" || method === "image" || method === "layout" ? "souldew" : method;
    const dew = source === "souldew";
    const mgba = source === "mgba";
    const red = mgba && preset(current()!.run);
    const panel = element("section", "tracking-source tracking-live-form");
    const heading = element("h3", "", "Connect " + labels[source]);
    if (mgba && !supportsMGBA(current()!.run)) {
      panel.append(heading, element("p", "", "The current run uses a different game. mGBA supports the original English GB, GBC and GBA games from Red through Emerald, including FireRed and LeafGreen. Use Layout for a custom GBA memory window or Save file for DS games."));
      return panel;
    }
    const hint = element("p", "", red ?
      "Experimental · English Radical Red 4.1. Use the script for this version. It checks the build and reads the party and trainer ID. Use a save for PC boxes. Set badges manually." : mgba ?
      "Follow the party and badges in an English game. Open your game in mGBA, then load the downloaded file under Tools → Scripting → File → Load script." : dew ?
      "Open Stream → Open API in souldew. Enable the token for a website, then enter it here. The current run will stay paired to this tab." :
      "Use the port from your local PokéLink browser source. Choose a username for multiplayer. Supports classic Socket.IO overlays.");
    const port = element("input", "");
    port.type = "number";
    port.min = "1024";
    port.max = "65535";
    port.value = mgba ? String(portDefault) : dew ? "47390" : "3000";
    const user = element("input", "");
    user.autocomplete = "off";
    user.placeholder = "Single player";
    const slot = element("select", "");
    for (let i = 1; i <= 4; i++) slot.add(new Option("Player " + i, "p" + i));
    const token = element("input", "");
    token.type = "password";
    token.autocomplete = "off";
    token.spellcheck = false;
    token.placeholder = mgba ? "Filled on download" : "From souldew’s Stream page";
    const grid = element("div", "tracking-grid");
    grid.append(field("Local port", port), mgba ? field("Pairing code", token) : dew ? field("Player slot", slot) : field("Username", user));
    panel.append(heading, hint);
    if (mgba) {
      const help = element("p", "tracking-help", "Keep this read-only script private. To reconnect later, paste the code from the mGBA console.");
      const download = button("Download mGBA script", () => {
        const reader = api.mgbaScript(port.valueAsNumber);
        downloadFile(new Blob([reader.script], { type: "text/plain;charset=utf-8" }), reader.fileName);
        token.value = reader.token;
        help.textContent = "Pairing code filled in. Load " + reader.fileName + " in mGBA and keep the game running, then connect below. Keep this file private.";
        help.role = "status";
      });
      port.oninput = () => {
        token.value = "";
        help.textContent = "Download a script for this port or enter the pairing code from the running script.";
      };
      panel.append(download, help);
    }
    panel.append(grid);
    if (dew) panel.append(field("API token", token));
    const deaths = element("select", "");
    deaths.add(new Option("Review each possible loss", "review"));
    if (!red) deaths.add(new Option("Automatically record confirmed losses", "automatic"));
    deaths.add(new Option("Log deaths myself", "manual"));
    deaths.value = red && s.options.deaths === "automatic" ? "review" : s.options.deaths;
    const auto = element("input", "");
    auto.type = "checkbox";
    auto.checked = !red && s.options.automatic;
    const option = element("label", "tracking-option");
    option.append(auto, "Apply routine progress after the first review");
    const details = element("p", "tracking-help", red
      ? "Load the script in mGBA under Tools → Scripting → File → Load script. Every update waits for review. A faint is yours to confirm."
      : "Automatic losses need a reported death or a drop from positive to zero HP. The first frame, uncertain matches and wipes always wait for review.");
    const start = button("Connect " + labels[source], () => {
      const settings: LinkSettings = { source, port: port.valueAsNumber };
      if (mgba) {
        if (!/^[a-f0-9]{32}$/i.test(token.value.trim())) throw Error("Download the script first or paste its pairing code from mGBA.");
        settings.token = token.value.trim().toLowerCase();
      } else if (dew) {
        settings.player = slot.value;
        if (token.value.trim()) settings.token = token.value.trim();
      } else if (user.value.trim()) settings.player = user.value.trim();
      api.configure({ automatic: auto.checked, deaths: deaths.value as State["options"]["deaths"] });
      api.startLive(settings);
      token.value = "";
    }, "primary");
    panel.append(field("Deaths", deaths), ...(red ? [] : [option]), details, start);
    return panel;
  }
  return { tabs, form, get method() { return method; } };
}

export function liveSummary(s: State) {
  const live = s.live!;
  const section = element("div", "tracking-live-summary");
  if ((live.layout || live.preset) && live.network && live.label && !s.paused) section.dataset.stale = "true";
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
  if (live.queued) section.append(element("span", "tracking-queued",
    live.queued + (live.queued === 1 ? " update waiting" : " updates waiting")));
  return section;
}
