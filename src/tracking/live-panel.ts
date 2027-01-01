import { element } from "../save-preview.ts";
import { downloadFile } from "../result.ts";
import type { Tracker } from "./controller.ts";
import { portDefault } from "./mgba-script.ts";
import { preset, supportsMGBA } from "./mgba.ts";
import { arm9Port, melonPort, supportsMelonDS } from "./melonds.ts";
import { gameName } from "../games.ts";
import { labels, type LinkSettings } from "./sources.ts";

type State = ReturnType<Tracker["api"]["state"]>;
type Method = "save" | "mgba" | "melonds" | "souldew" | "pokelink" | "image" | "layout";
type Button = (text: string, click: () => unknown, style?: string) => HTMLButtonElement;

export function field(label: string, control: HTMLElement) {
  const node = element("label", "tracking-field");
  node.append(label, control);
  return node;
}

function melonSetup(api: Tracker["api"], button: Button, port: HTMLInputElement, code: HTMLInputElement) {
  const arm9 = port.cloneNode() as HTMLInputElement;
  arm9.value = String(arm9Port);
  const ports = element("details", "tracking-ports");
  const grid = element("div", "tracking-grid");
  grid.append(field("Local port", port), field("ARM9 port", arm9));
  ports.append(element("summary", "", "Change ports"), grid);
  const help = element("p", "tracking-help", "The download fills in your pairing code. Keep the file and code private.");
  const download = button("Download melonDS reader", async () => {
    const reader = await api.melonDSBridge(port.valueAsNumber, arm9.valueAsNumber);
    if (!download.isConnected || reader.port !== port.valueAsNumber || reader.arm9Port !== arm9.valueAsNumber) return;
    downloadFile(new Blob([reader.script], { type: "text/plain;charset=utf-8" }), reader.fileName);
    code.value = reader.token;
    help.role = "status";
    help.textContent = "Pairing code filled in. Start the downloaded reader, then connect below.";
  });
  port.oninput = arm9.oninput = () => {
    code.value = "";
    help.textContent = "Download a reader for these ports or enter the code from the running reader.";
  };
  const steps = element("ol", "tracking-ds");
  const setup = element("li", "");
  setup.append(element("strong", "", "Set up melonDS 1.1"),
    element("p", "", "In Config → Emu settings, turn off JIT under CPU emulation. Under Devtools, enable the GDB stub and leave both Break on startup boxes off. Restart the game and load your save."));
  const start = element("li", "");
  start.append(element("strong", "", "Run the private reader"), ports, download, help,
    element("p", "", "With Node.js 24 installed, open a terminal in the download folder and run"),
    element("code", "", "node nuzlocke-melonds.mjs"));
  const pair = element("li", "");
  pair.append(element("strong", "", "Pair this tab"), element("p", "",
    "Leave the terminal open. To reconnect, paste the code it shows. Allow local network access when asked."), field("Pairing code", code));
  steps.append(setup, start, pair);
  const warning = element("div", "tracking-ds-warning");
  warning.append(element("strong", "", "Protect both debugger ports"),
    element("p", "", "Before enabling GDB, block other devices from reaching both ports in your firewall (ARM9 3333 and ARM7 3334 by default). Turn GDB off when finished. Use Save file if you can’t restrict access."));
  return [warning, steps];
}

export function methodPicker({ api, current }: Tracker, button: Button) {
  let method: Method = "save";
  function tabs(parent: HTMLElement, render: () => void) {
    const bar = element("div", "tracking-tabs");
    bar.role = "group";
    bar.ariaLabel = "Game connection";
    for (const key of ["save", "mgba", "melonds", "souldew", "pokelink", "image", "layout"] as const) {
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
    const ds = source === "melonds";
    const red = mgba && preset(current()!.run);
    const panel = element("section", "tracking-source tracking-live-form");
    const heading = element("h3", "", "Connect " + labels[source]);
    if (mgba && !supportsMGBA(current()!.run)) {
      panel.append(heading, element("p", "", "The current run uses a different game. mGBA supports the original English GB, GBC and GBA games from Red through Emerald, including FireRed and LeafGreen. Use Layout for a custom GBA memory window or melonDS for DS games."));
      return panel;
    }
    if (ds && !supportsMelonDS(current()!.run)) {
      panel.append(heading, element("p", "", "Open an English Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 or White 2 run to pair melonDS."));
      return panel;
    }
    const hint = element("p", "", ds ?
      "Experimental · Follow your English " + gameName(current()!.run) + " party, HP and badges on this computer. Use Save file for PC boxes or to track without a debugger." : red ?
      "Experimental · English Radical Red 4.1. Use the script for this version. It checks the build and reads the party and trainer ID. Use a save for PC boxes. Set badges manually." : mgba ?
      "Follow the party and badges in an English game. Open your game in mGBA, then load the downloaded file under Tools → Scripting → File → Load script." : dew ?
      "Open Stream → Open API in souldew. Enable the token for a website, then enter it here. The current run will stay paired to this tab." :
      "Use the port from your local PokéLink browser source. Choose a username for multiplayer. Supports classic Socket.IO overlays.");
    const port = element("input", "");
    port.type = "number";
    port.min = "1024";
    port.max = "65535";
    port.value = ds ? String(melonPort) : mgba ? String(portDefault) : dew ? "47390" : "3000";
    const user = element("input", "");
    user.autocomplete = "off";
    user.placeholder = "Single player";
    const slot = element("select", "");
    for (let i = 1; i <= 4; i++) slot.add(new Option("Player " + i, "p" + i));
    const token = element("input", "");
    token.type = "password";
    token.autocomplete = "off";
    token.spellcheck = false;
    token.placeholder = mgba || ds ? "Filled on download" : "From souldew’s Stream page";
    const grid = element("div", "tracking-grid");
    if (!ds) grid.append(field("Local port", port), mgba ? field("Pairing code", token) : dew ? field("Player slot", slot) : field("Username", user));
    panel.append(heading, hint);
    if (ds) {
      const fieldOnly = ["diamond", "pearl"].includes(current()!.run.game);
      panel.append(element("p", "tracking-help", fieldOnly
        ? "HP updates after battle. A blackout can heal the team before the reader sees a faint."
        : "Battle HP is available in ordinary single battles. Other battles use field HP, so check losses after a blackout."),
        ...melonSetup(api, button, port, token));
    }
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
    if (!ds) panel.append(grid);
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
      if (mgba || ds) {
        if (!/^[a-f0-9]{32}$/i.test(token.value.trim())) throw Error(ds ? "Download the reader or paste the pairing code from your terminal." : "Download the script first or paste its pairing code from mGBA.");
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
  if ((live.layout || live.preset || live.source === "melonds") && live.network && live.label && !s.paused) section.dataset.stale = "true";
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
