import { action, el, field, group, hint } from "../creator/fields.ts";
import { games, hackOf, sameGame, type Game, type GameChoice } from "../games.ts";
import { buildName, forgetGameBuild, matchGameBuild, rememberGameBuild, rememberedGameBuilds } from "./matches.ts";
import { maxBuildBytes } from "./reader.mjs";

type Found = Awaited<ReturnType<typeof matchGameBuild>>;
const message = (e: unknown) => e instanceof Error ? e.message : "Couldn’t check the file.";

export function buildPicker(dialog: HTMLDialogElement, choices: () => GameChoice[], select: (choice: GameChoice) => void, interrupt: () => void) {
  const host = dialog.querySelector<HTMLElement>("#definition-match")!;
  const block = el("details");
  const input = el("input");
  input.type = "file";
  input.id = "build-file";
  input.ariaLabel = "ROM or patch";
  input.accept = ".gb,.gbc,.gba,.nds,.ips,.ups,.bps,.xdelta,.vcdiff,.patch";
  input.hidden = true;
  const choose = action("Check a file…", () => input.click());
  const output = el("div", "", "build-result");
  output.setAttribute("role", "status");
  const saved = el("div", "", "build-saved");
  const manage = action("Remembered files", () => void list());
  block.append(el("summary", "Match a ROM or patch"), hint(
    "Recognize Radical Red 4.1 or remember your own matches. Only the fingerprint and game choice are saved on this device."),
    group(choose, manage), input, output, saved);
  host.replaceChildren(block);
  const apply = dialog.querySelector<HTMLButtonElement>("#definition-apply")!;
  apply.textContent = "Use game";
  block.ontoggle = () => { apply.textContent = block.open ? "Use preview" : "Use game"; };
  let ticket = 0;
  const current = (n: number) => dialog.open && ticket === n;
  function clear() {
    ticket++;
    output.replaceChildren();
    saved.replaceChildren();
  }

  const use = (choice: GameChoice) => action("Use " + buildName(choice), () => {
    dialog.close();
    select(choice);
  });

  function forget(fingerprint: string, done: () => void) {
    const button = action("Forget", async () => {
      const turn = ticket;
      button.disabled = true;
      try {
        await forgetGameBuild(fingerprint);
        if (current(turn)) done();
      } catch (error) {
        if (current(turn)) {
          button.disabled = false;
          output.append(el("p", message(error)));
        }
      }
    });
    return button;
  }
  async function list() {
    interrupt();
    clear();
    const turn = ticket;
    try {
      const rows = await rememberedGameBuilds();
      if (!current(turn)) return;
      if (!rows.length) saved.append(hint("No files remembered here."));
      for (const { fingerprint, name, choice } of rows) {
        const label = el("div");
        label.append(el("strong", name), el("small", fingerprint.slice(0, 12) + "…"));
        const row = group(label);
        if (choice) row.append(action("Use game", () => { dialog.close(); select(choice); }));
        row.append(forget(fingerprint, list));
        saved.append(row);
      }
    } catch (error) {
      if (current(turn)) saved.append(el("p", message(error)));
    }
  }

  function show(found: Found) {
    clear();
    const { games: ids, remembered, fingerprint } = found;
    block.open = true;
    const info = el("details");
    info.append(el("summary", "SHA-256 · " + fingerprint.slice(0, 12) + "…"), el("p", fingerprint));
    output.append(info);
    if (ids.length) {
      output.append(el("strong", "Exact build match"), hint("Choose the mode you played."),
        group(...ids.map(game => use({ game }))));
    } else if (remembered) {
      output.append(el("strong", "Remembered on this device"),
        group(use(remembered), forget(fingerprint, () => show({ ...found, remembered: undefined }))));
    } else if (found.unavailable) {
      output.append(hint("No published match. Browser storage is unavailable."));
    } else {
      output.append(el("strong", "No exact match"), hint(
        "Choose a game you recognize. For a new game, preview its JSON first."));
      const picker = el("select");
      picker.add(new Option("Choose a game…", ""));
      const options: GameChoice[] = [];
      function add(choice: GameChoice) {
        if (options.some(old => sameGame(old, choice))) return;
        picker.add(new Option(buildName(choice), String(options.length)));
        options.push({ game: choice.game, ...(choice.customGame && { customGame: choice.customGame }) });
      }
      for (const choice of choices()) add(choice);
      const all = Object.keys(games) as Game[];
      for (const game of all.filter(id => hackOf(id))) add({ game });
      for (const game of all.filter(id => !hackOf(id))) add({ game });
      const error = el("p");
      const remember = action("Remember on this device", async () => {
        const turn = ticket;
        const choice = options[Number(picker.value)];
        if (!picker.value || !choice) return;
        picker.disabled = remember.disabled = true;
        try {
          const row = await rememberGameBuild(fingerprint, choice);
          if (current(turn)) show({ ...found, remembered: row.choice });
        } catch (e) {
          if (current(turn)) {
            error.textContent = message(e);
            picker.disabled = remember.disabled = false;
          }
        }
      });
      remember.disabled = true;
      picker.onchange = () => {
        remember.disabled = !picker.value;
        remember.scrollIntoView({ block: "nearest" });
      };
      output.append(field("Game and edition", picker), remember, error);
    }
    output.scrollIntoView({ block: "nearest" });
  }

  input.onchange = async () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    interrupt();
    clear();
    const turn = ticket;
    try {
      if (!file.size || file.size > maxBuildBytes) throw Error("Choose a nonempty ROM or patch up to 256 MiB.");
      output.textContent = "Checking the file on this device…";
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!current(turn)) return;
      const result = await matchGameBuild(bytes);
      if (current(turn)) show(result);
    } catch (error) {
      if (current(turn)) output.textContent = message(error);
    }
  };
  return { clear: () => { clear(); block.open = false; }, show };
}
