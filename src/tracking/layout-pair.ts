import { action, el, field, group, hint } from "../creator/fields.ts";
import { downloadFile } from "../result.ts";
import { memoryLayout, type PartyLayout } from "../rom/layout.mjs";
import type { Tracker } from "./controller.ts";
import { portDefault } from "./mgba-script.ts";

export function hexAddress(n: number) {
  return "0x" + n.toString(16).padStart(8, "0");
}

// This form is replaced on every layout edit. Pairing credentials belong
// only to the selected port and the fixed window shown here.
export function layoutPair(root: HTMLElement, input: PartyLayout, tracker: Tracker) {
  const { api } = tracker;
  const run = tracker.current()!.run;
  const layout = memoryLayout(input);
  const { source, address, code, bytes } = layout;
  const port = el("input");
  port.type = "number";
  port.min = "1024";
  port.max = "65535";
  port.value = String(portDefault);
  const token = el("input");
  token.type = "password";
  token.autocomplete = "off";
  token.spellcheck = false;
  token.placeholder = "Auto-filled";
  const note = hint("Keep the script private. To reconnect, enter the pairing code from its mGBA console.");
  note.role = "status";
  const error = el("div", "", "layout-status");
  error.role = "alert";
  function guard(fn: () => void) {
    error.textContent = "";
    try {
      const current = tracker.current()?.run;
      if (!current || current.id !== run.id || current.gameVersion !== run.gameVersion)
        throw Error("Reopen the layout for the current game.");
      fn();
    } catch (e) {
      error.textContent = (e as Error).message;
      error.scrollIntoView({ block: "nearest" });
    }
  }
  const download = action("Download mGBA script", () => guard(() => {
    const file = api.mgbaScript(port.valueAsNumber, layout);
    downloadFile(new Blob([file.script], { type: "text/plain;charset=utf-8" }), file.fileName);
    token.value = file.token;
    note.textContent = "Pairing code filled in. Open Tools → Scripting → File → Load script in mGBA. Load " +
      file.fileName + " and keep the game running. Keep the file and code private.";
  }));
  port.oninput = () => {
    token.value = "";
    note.textContent = "Download a script for this port or enter the matching pairing code.";
  };
  const start = action("Connect mGBA", () => guard(() => {
    const secret = token.value.trim().toLowerCase();
    if (!/^[a-f0-9]{32}$/.test(secret)) throw Error("Download the script first or enter its pairing code.");
    api.startLive({ source: "mgba", port: port.valueAsNumber, token: secret, layout });
    token.value = "";
  }));
  start.className = "primary";
  const range = hexAddress(address) + "–" + hexAddress(address + bytes - 1);
  root.replaceChildren(el("h3", "Pair with mGBA · " + code),
    el("strong", source.toUpperCase() + " " + range + " · " + bytes + "\u00a0bytes"),
    hint("Allow this tab to read only this range from the emulated game on this computer. Check the game code and addresses before connecting. Each change needs your review."),
    group(field("Local port", port), field("Pairing code", token)), note, error, group(download, start));
  root.scrollIntoView({ block: "nearest" });
}
