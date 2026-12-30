import { ApiError } from "../api-input.ts";
import { games, generations, genName, type Game } from "../games.ts";
import { mascots } from "../mascots.ts";
import { downloadFile } from "../result.ts";
import { applyPackage, packages, ruleLabels } from "../rulesets.ts";
import type { Run } from "../run.ts";
import { element } from "../save-preview.ts";
import { gameProfile, previewGameProfile, profileFormat, type GameProfile } from "./profile.ts";
import "./profiles.css";

export function gameProfiles(current: () => Run | undefined, create: (input: unknown) => unknown) {
  const dialog = document.getElementById("game-profiles") as HTMLDialogElement;
  const get = <T extends HTMLElement = HTMLButtonElement>(id: string) =>
    document.getElementById("profiles-" + id) as T;
  const input = (id: string) => get<HTMLInputElement>(id);
  const base = get<HTMLSelectElement>("base"), gen = get<HTMLSelectElement>("gen");
  const pack = get<HTMLSelectElement>("rules");
  const name = input("title"), size = input("size"), cap = input("cap");
  const listed = input("include"), strict = input("strict"), file = input("file");
  const areas = get<HTMLTextAreaElement>("areas"), hidden = get<HTMLTextAreaElement>("hidden");
  const marks = get<HTMLTextAreaElement>("marks"), preview = get("preview"), message = get("message");
  const save = get("export"), start = get("create"), use = get("current");
  const blank = (): GameProfile => previewGameProfile({
    format: profileFormat.format, version: profileFormat.version, game: current()?.game ?? "emerald",
  }).profile;
  for (const [id, game] of Object.entries(games)) base.add(new Option(game.name, id));
  generations.forEach((_, i) => gen.add(new Option(genName(i + 1), String(i + 1))));
  pack.add(new Option("Profile rules", ""));
  packages.forEach((p, i) => pack.add(new Option(p.name, String(i))));
  let source: GameProfile, checked: ReturnType<typeof previewGameProfile> | undefined;
  let ticket = 0;
  const lines = (el: HTMLTextAreaElement) => el.value.split("\n").map((s) => s.trim()).filter(Boolean);
  function load(profile: GameProfile) {
    source = profile;
    base.disabled = name.disabled = !!source.customGame?.definition;
    base.value = source.game;
    name.value = source.customGame?.name ?? "";
    gen.value = String(source.customGame?.gen ?? games[source.game].gen);
    size.value = String(source.partySize);
    cap.value = String(source.levelCap ?? "");
    pack.value = "";
    listed.checked = source.baseAreas;
    strict.checked = !!source.strict;
    areas.value = source.areas.join("\n");
    hidden.value = source.hiddenAreas.join("\n");
    marks.value = source.checkpoints.map((c) => c.name + (c.icon ? " | " + c.icon : "")).join("\n");
    get<HTMLDetailsElement>("more").open = false;
    validate();
  }
  function settings() {
    const game = base.value as Game;
    const title = name.value.trim();
    const { enabled, preset } = pack.value === "" ? source.rules : applyPackage(packages[Number(pack.value)]);
    return {
      format: source.format, version: source.version, game,
      ...(title && { customGame: source.customGame?.definition ? source.customGame : { name: title, gen: Number(gen.value) } }),
      ...(strict.checked && !strict.disabled && { strict: true }),
      partySize: Number(size.value), ...(cap.value && { levelCap: Number(cap.value) }),
      baseAreas: listed.checked, areas: lines(areas), hiddenAreas: lines(hidden),
      checkpoints: lines(marks).map((s) => {
        const at = s.lastIndexOf("|");
        return at < 0 ? { name: s } : { name: s.slice(0, at).trim(), icon: s.slice(at + 1).trim() };
      }),
      rules: { enabled, ...(preset && { preset }) }, types: source.types, moves: source.moves,
    };
  }
  function error(e: unknown) {
    message.textContent = e instanceof ApiError ? e.message : "Choose a valid game profile JSON file.";
  }
  function validate() {
    checked = undefined;
    message.textContent = "";
    gen.disabled = name.disabled || !name.value.trim();
    strict.disabled = !!name.value.trim() && !source.customGame?.definition?.dex;
    if (strict.disabled) strict.checked = false;
    if (gen.disabled) gen.value = String(games[base.value as Game].gen);
    const draft = settings();
    const extra = get("extra");
    extra.replaceChildren();
    try {
      checked = previewGameProfile(draft);
      const { profile, checkpoints, areas } = checked;
      const count = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
      const def = profile.customGame?.definition;
      const facts = [def ? "Game file v" + def.version : profile.customGame ? "Custom game" : "Guided", count(areas.length, "area"), count(checkpoints.length, "checkpoint")];
      const image = preview.querySelector("img")!;
      image.src = mascots[games[profile.game].sprite];
      preview.querySelector("strong")!.textContent = checked.name;
      preview.querySelector("small")!.textContent = facts.join(" · ");
      preview.style.setProperty("--profile-color", games[profile.game].color);
      const rules = profile.rules.enabled.map((key) => ruleLabels[key]);
      const preset = profile.rules.preset;
      const clauses = packages.find((p) => p.name === preset?.name)?.clauses.filter((c) => preset?.clauses.includes(c.index));
      if (clauses) rules.push(...clauses.map((c) => c.text));
      const types = profile.types.map((t) => t.name + " " + t.color);
      const moves = profile.moves.map((m) => m.name + " · " + m.type);
      get("more").querySelector("summary")!.textContent = "Other settings · " +
        [profile.hiddenAreas.length + " hidden", count(rules.length, "rule"), count(types.length, "type"), count(moves.length, "move")].join(" · ");
      for (const [label, values] of [["Rules", rules], ["Types", types], ["Moves", moves]] as const) {
        if (!values.length) continue;
        extra.append(element("strong", "", label), element("p", "", values.join(" · ")));
      }
    } catch (e) {
      get("more").querySelector("summary")!.textContent = "Other settings";
      error(e);
    }
    preview.hidden = !checked;
    start.disabled = save.disabled = !checked;
  }
  dialog.oninput = (event) => {
    if (event.target === file) return;
    ticket++;
    if (event.target === base) gen.value = String(games[base.value as Game].gen);
    validate();
  };
  function reset() {
    ticket++;
    const run = current();
    use.hidden = !run || !!run.deleted;
    try { load(run && !run.deleted ? gameProfile(run) : blank()); }
    catch (e) { load(blank()); error(e); }
  }
  for (const trigger of [get("menu"), get("game")]) {
    trigger.hidden = false;
    trigger.onclick = () => {
      document.getElementById("menu")!.hidePopover();
      reset();
      dialog.showModal();
      dialog.scrollTop = 0;
    };
  }
  dialog.onclose = () => { ticket++; };
  dialog.querySelector<HTMLButtonElement>(".close")!.onclick = () => dialog.close();
  use.onclick = reset;
  get("reset").onclick = () => { ticket++; load(blank()); };
  get("load").onclick = () => file.click();
  file.onchange = async () => {
    const selected = file.files?.[0];
    file.value = "";
    if (!selected) return;
    const request = ++ticket;
    start.disabled = save.disabled = true;
    checked = undefined;
    preview.hidden = true;
    try {
      if (selected.size > profileFormat.maxBytes) throw new ApiError("Choose a profile up to 1,152 KiB.");
      const text = await selected.text();
      if (request !== ticket || !dialog.open) return;
      load(previewGameProfile(JSON.parse(text)).profile);
      message.textContent = "Profile loaded. Check its settings before starting a run.";
    } catch (e) {
      if (request === ticket) error(e);
    }
  };
  save.onclick = () => {
    if (!checked) return;
    const json = JSON.stringify(checked.profile, null, 2) + "\n";
    const pretty = new Blob([json], { type: "application/json" });
    const file = pretty.size <= profileFormat.maxBytes ? pretty :
      new Blob([JSON.stringify(checked.profile)], { type: "application/json" });
    if (file.size > profileFormat.maxBytes) return error(new ApiError("Reduce the size of this profile."));
    const id = checked.profile.customGame?.definition?.id ?? checked.profile.game;
    downloadFile(file, id + ".nuzlocke-profile.json");
    message.textContent = "Game profile downloaded.";
  };
  start.onclick = () => {
    if (!checked) return;
    try { create(checked.create); dialog.close(); }
    catch (e) { error(e); }
  };
}
