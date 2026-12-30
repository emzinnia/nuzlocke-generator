import type { GameChoice } from "./games.ts";
import { romHack, supportLabels } from "./rom-hack-support.ts";

export function showHackSupport(choice: GameChoice) {
  const panel = document.querySelector<HTMLDetailsElement>("#hack-support")!;
  const info = romHack(choice);
  panel.open = false;
  panel.hidden = !info;
  const body = panel.querySelector("div")!;
  body.replaceChildren();
  const version = panel.querySelector("small")!;
  version.textContent = "";
  if (!info) return;
  version.textContent = info.mode + " · v" + info.version;
  const { saveInfo: save, liveInfo: live } = info;
  const levels = { yes: "Supported", partial: "Partial", no: "Unavailable" };
  const list = document.createElement("dl");
  const row = (label: string, text: string) => {
    const term = document.createElement("dt");
    term.textContent = label;
    const value = document.createElement("dd");
    value.textContent = text;
    list.append(term, value);
  };
  const note = (label: string, text: string) => {
    const p = document.createElement("p");
    const heading = document.createElement("strong");
    heading.textContent = label;
    p.append(heading, " ", text);
    body.append(p);
  };
  row("Manual tracking", "Supported");
  for (const [key, label] of supportLabels) row(label, levels[info.support[key]]);
  row("Later saves", !save ? "No reader" : save.tracking === "review" ? "Review each" : "Can auto-apply");
  row("Live connection", live ? live.emulator + " · Party only" : "No preset");
  body.append(list);
  if (save) {
    const footer = save.trailer === "clock" ? "An optional clock adds " + save.maxTrailer + " bytes." : "A footer under 4 KiB is fine.";
    note("In-game save", save.language + " · " + save.bytes / 1024 + " KiB " + save.formats.join(" or ") + ". " +
      footer + " Reads the party" + (save.badges ? ", " : " and ") + save.boxes + " PC boxes" +
      (save.badges ? " and badges." : ". Set progress manually."));
    if (live) note(live.emulator + " " + live.testedVersion, "Trainer ID, party, HP, moves and held items. Review every change.");
    note("Experimental", "Tested with synthetic data. Check your edition and the preview against your game.");
  } else {
    note("Game file", "The author supplies the route and changes to the base game. To try a custom reader, use Connect game → Layout.");
  }
  note("Export", "Keep a .nuz backup. Share a game profile" + (info.exports.definition ? " or game file" : "") +
    " without progress. The tracker can’t open save states or write to your game.");
  if (info.source === "built-in") note("Coverage", info.notes);
}
