import { layoutPanel } from "./layout-panel.ts";
import { layoutFormat } from "../rom/layout.mjs";
import { liveSummary, methodPicker } from "./live-panel.ts";
import { battlePanel } from "./battle-panel.ts";
import { screenPanel } from "./screen-panel.ts";
import { matchPanel } from "./match-panel.ts";
import { games, hackOf } from "../games.ts";
import { showHiddenStats, statNames, statsVisibility } from "../hidden-stats.ts";
import { changePreview } from "../game-save-preview.ts";
import { maxCause } from "../journey.ts";
import { createRun } from "../library.ts";
import { element, previewIcon, savePreview } from "../save-preview.ts";
import type { Place } from "../game-save.ts";
import { archiveLimit, backupSuccess, backupFailure } from "../game-save-backups.ts";
import type { Tracker } from "./controller.ts";
import type { Loss } from "./command.ts";
import "./panel.css";

type State = ReturnType<Tracker["api"]["state"]>;
type Picker = { showOpenFilePicker?: (options: object) => Promise<FileSystemFileHandle[]> };

export function trackingPanel(tracker: Tracker) {
  const { api } = tracker;
  const get = (id: string) => document.getElementById(id)!;
  const open = get("connect-game");
  const badge = get("tracking-status");
  const dialog = get("tracking") as HTMLDialogElement;
  const body = get("tracking-content");
  const actions = get("tracking-actions");
  const alert = get("tracking-error");
  const picker = (window as Picker).showOpenFilePicker;
  open.hidden = false;
  async function perform(action: () => unknown) {
    alert.textContent = "";
    try { await action(); }
    catch (e) {
      if ((e as Error).name !== "AbortError") alert.textContent = (e as Error).message;
    }
  }
  function button(text: string, click: () => unknown, style = "") {
    const b = element("button", style, text);
    b.type = "button";
    b.onclick = () => void perform(click);
    return b;
  }
  function check(label: string, checked: boolean, change: (on: boolean) => void) {
    const row = element("label", "tracking-option");
    const input = element("input", "");
    input.type = "checkbox";
    input.checked = checked;
    input.onchange = () => change(input.checked);
    row.append(input, label);
    return row;
  }
  function pickFile() {
    const input = element("input", "");
    input.type = "file";
    input.accept = ".sav,.srm,.dsv,.sa1";
    input.onchange = () => void perform(async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > archiveLimit) throw Error("Choose a game save up to 16 MiB.");
      await api.connect(new Uint8Array(await file.arrayBuffer()), file.name);
    });
    input.click();
  }
  async function watchFile() {
    const [handle] = await picker!.call(window, { multiple: false, types: [
      { description: "In-game save", accept: { "application/octet-stream": [".sav", ".srm", ".dsv", ".sa1"] } },
    ] });
    await api.connect(handle);
  }
  function settings(s: State) {
    const section = element("div", "tracking-options");
    const stats = statNames(games[tracker.current()!.run.game].gen);
    const visibility = check("Show hidden stats (" + stats + ") on this device", showHiddenStats(), showHiddenStats);
    visibility.querySelector("input")!.name = "showHiddenStats";
    section.append(
      check("Apply routine progress after the first review", s.options.automatic, (automatic) => api.configure({ automatic })),
      check("Review possible deaths", s.options.deaths !== "manual", (on) => api.configure({ deaths: on ? "review" : "manual" })),
      visibility,
    );
    return section;
  }
  const methods = methodPicker(tracker, button);
  let restored: ReturnType<typeof api.currentLayout>;
  let dispose: (() => void) | undefined;
  function releasePanel() { dispose?.(); dispose = undefined; }
  dialog.addEventListener("close", releasePanel);
  function choose(s: State) {
    methods.tabs(body, () => render(api.state()));
    if (methods.method === "layout") {
      dispose = layoutPanel(dialog, body, actions, tracker, restored);
      return;
    }
    if (methods.method === "image") {
      dispose = screenPanel(dialog, body, actions, tracker);
      return;
    }
    if (methods.method !== "save") {
      body.append(methods.form(s), element("p", "tracking-help", "Connect only to an app you trust on this computer. Connection details stay in this tab. Accepted changes sync with the run."));
      return;
    }
    const run = tracker.current()!.run;
    const name = run.customGame?.name ?? games[run.game].name;
    const hack = hackOf(run.game);
    const supported = !run.customGame && (hack ? hack.support.save !== "no" : games[run.game].gen <= 5);
    const intro = element("div", "tracking-intro");
    intro.append(element("h3", "", "Track " + name), element("p", "", supported && hack?.saveInfo?.tracking === "review" ?
      "Use an English " + name + " " + hack.version + " save. Check each update before applying it. Set badge progress manually." :
      supported ?
      "Save in the game to update your party, moves, encounters and badges. Review the first save before anything changes." :
      hack ? "This edition has no save reader yet. Try Team image or log progress in the timeline." :
      run.customGame ? "Use Layout for plain records with a known structure, or Team image for a party screenshot." :
      "Save files are supported from Red through White 2. Try Team image or log progress in the timeline for this game."));
    body.append(intro);
    if (!supported) return;
    if (picker) {
      const card = element("section", "tracking-source");
      card.append(element("h3", "", "Watch a save file"),
        element("p", "", "Choose your emulator’s save once. Keep this tab open to follow new saves automatically."),
        button("Choose save to watch…", watchFile, "primary"));
      body.append(card);
    }
    const card = element("section", "tracking-source");
    card.append(element("h3", "", "Check a cartridge dump"),
      element("p", "", "Choose a .sav, .srm or .dsv each time you want to compare progress." + (picker ? "" : " Use desktop Chrome or Edge to watch a file automatically.")),
      button("Choose one save…", pickFile, picker ? "" : "primary"));
    body.append(card, settings(s), element("p", "tracking-help",
      "Original save files stay in Backups → Game saves in this browser. Only accepted changes sync with the run. A missing or boxed Pokémon is never assumed dead."));
  }
  let expanded = false;
  function mappings(s: State) {
    if (!s.pc?.length) return;
    const details = element("details", "tracking-maps");
    const dead = s.pc.filter((b) => s.boxes?.[b.number] === "Dead").map((b) => b.number);
    details.open = expanded;
    details.ontoggle = () => { if (details.isConnected) expanded = details.open; };
    const text = dead.length ? " · Review deaths in " + dead.map((n) => "Box " + n).join(", ") : " · Choose a Dead box";
    details.append(element("summary", "", "PC boxes" + text));
    for (const box of s.pc) {
      const row = element("label", "tracking-map");
      const name = element("strong", "", "Box " + box.number + " · " + box.count);
      name.append(element("small", "", box.names.join(", ")));
      const select = element("select", "");
      select.ariaLabel = "PC Box " + box.number;
      for (const [id, title] of Object.entries({ Boxed: "Boxed", Dead: "Review as Dead", Champs: "Champs", own: "Own box", skip: "Skip" }))
        select.add(new Option(title, id));
      select.value = s.boxes?.[box.number] ?? "Boxed";
      select.onchange = () => void perform(() => api.refresh({ [box.number]: select.value as Place }, true));
      row.append(name, select);
      details.append(row);
    }
    details.append(element("p", "tracking-help", "Box choices are remembered for this trainer on this device."));
    body.append(details);
  }
  function review(s: State, p: NonNullable<State["pending"]>) {
    const reading = tracker.reading()!;
    const decisions = new Map<string, Loss>();
    if (p.stale) {
      body.append(element("p", "tracking-warning", "Your run changed during review. Compare it again before applying."));
      actions.append(button("Skip", () => api.skip(p.id)), button("Refresh review", () => api.refresh(), "primary"));
      return;
    }
    if (p.warnings.length) {
      const list = element("ul", "tracking-warning");
      for (const warning of p.warnings) list.append(element("li", "", warning));
      body.append(list);
    }
    if (p.battles.length) body.append(element("div", "tracking-wins", "New wins · " + p.battles.join(" · ")));
    const places = p.command.entries?.filter((e) => e.kind === "miss" || e.kind === "catch") ?? [];
    if (places.length) {
      const summary = element("details", "tracking-battle");
      summary.open = places.length <= 4;
      summary.append(element("summary", "", "Encounter updates · " + places.length));
      for (const e of places)
        summary.append(element("p", "", e.step + " · " + (e.kind === "miss" ? "Missed" : e.species + " Lv. " + e.level)));
      body.append(summary);
    }
    const run = tracker.current()!.run;
    const selection: HTMLSelectElement[] = [];
    const result = battlePanel(run, s, label);
    body.append(result.root);
    const apply = button("", () => {
      const entry = result.value();
      const losses = [...decisions.values()].map(({ member, cause, step }) =>
        ({ member, ...(cause && { cause }), ...(!entry && step && { step }) }));
      return api.apply(p.id, losses, entry);
    }, "primary");
    if (p.identities.length)
      result.root.before(matchPanel(run, p, apply, (matches) => api.rematch(p.id, matches)));
    function label() {
      const battle = result.value();
      for (const b of selection) b.hidden = !!battle;
      apply.textContent = battle ? (battle.result === "wipe" ? "Record wipe" : "Record battle") + (decisions.size ?
        " & " + decisions.size + (decisions.size === 1 ? " death" : " deaths") : "") :
        decisions.size ? "Confirm " + decisions.size + (decisions.size > 1 ? " deaths" : " death") + (p.hasChanges ? " & apply" : "") :
        p.hasChanges ? "Apply changes" : p.candidates.length ? "Keep alive" : s.live ? "Start tracking" : s.watching && !s.applied ? "Start watching" : "Done";
    }
    if (p.candidates.length) {
      const section = element("section", "tracking-losses");
      section.append(element("h3", "", "Possible deaths · " + p.candidates.length),
        element("p", "", "Check only confirmed losses. Leave a Pokémon unchecked to keep it alive."));
      for (const c of p.candidates) {
        const row = element("div", "tracking-loss");
        const input = element("input", "");
        input.type = "checkbox";
        const choice = element("label", "");
        const info = element("strong", "", c.name + " · Lv. " + c.level);
        info.append(element("small", "", c.reason));
        choice.append(input, previewIcon(c, false), info);
        const fields = element("div", "");
        fields.hidden = true;
        const cause = element("input", "");
        cause.placeholder = "Cause of death (optional)";
        cause.ariaLabel = "Cause of death for " + c.name;
        cause.maxLength = maxCause;
        cause.value = c.cause ?? "";
        const battle = element("select", "");
        battle.ariaLabel = "Battle for " + c.name;
        battle.add(new Option("No known battle", ""));
        for (const step of p.battles) battle.add(new Option(step, step));
        fields.append(cause);
        if (p.battles.length) { fields.append(battle); selection.push(battle); }
        const choose = () => {
          fields.hidden = !input.checked;
          if (!input.checked) decisions.delete(c.member);
          else decisions.set(c.member, { member: c.member, ...(cause.value.trim() && { cause: cause.value.trim() }), ...(battle.value && { step: battle.value }) });
          label();
        };
        input.onchange = cause.oninput = battle.onchange = choose;
        row.append(choice, fields);
        section.append(row);
      }
      body.append(section);
    }
    const changes = element("ul", "tracking-changes");
    if (p.hasChanges || p.excluded || !p.candidates.length) changes.append(...changePreview(tracker.current()!.run, reading.plan));
    if (changes.childElementCount) body.append(changes);
    label();
    actions.append(button("Skip", () => api.skip(p.id)), apply);
  }
  let draft: string | undefined;
  function heading(s: State) {
    return s.paused ? "Paused" : s.busy ? "Reading…" : s.pending ? "Review changes" :
      (s.live?.layout || s.live?.preset || s.live?.source === "melonds") && s.live.network && s.lastRead ? "Last good party" :
      s.live ? (s.live.network ? "Connecting" : "Live") : s.watching ? "Watching" : "Save checked";
  }
  function connection(s: State) {
    const section = liveSummary(s);
    if (s.pending) section.append(button(s.paused ? "Resume" : "Pause", () => api.pause(!s.paused)));
    return section;
  }
  function render(s: State) {
    // Queue and network changes have their own status. Preserve the player's
    // checked losses, focused cause field and battle notes for this review.
    const id = s.live && !s.pending?.stale ? s.pending?.id : undefined;
    if (id && draft === id) {
      const old = body.querySelector(".tracking-live-summary")!;
      const focus = old.contains(document.activeElement);
      const update = connection(s);
      old.replaceWith(update);
      body.querySelector(".tracking-head strong")!.textContent = heading(s) + " · " + s.file;
      if (focus) update.querySelector("button")?.focus({ preventScroll: true });
      if (s.error) alert.textContent = s.error;
      return;
    }
    draft = id;
    releasePanel();
    body.replaceChildren();
    actions.replaceChildren();
    alert.textContent = s.error;
    get("tracking-title").textContent = s.connected ? "Game tracking" : "Connect game";
    if (!s.connected) return choose(s);
    const head = element("section", "tracking-head");
    const info = element("div", "");
    const status = heading(s);
    const time = s.lastRead && new Date(s.lastRead).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    info.append(element("strong", "", status + " · " + s.file),
      element("small", "", [time, s.trainerId && "ID " + s.trainerId,
        s.applied + (s.applied === 1 ? " update" : " updates"), s.losses + (s.losses === 1 ? " death" : " deaths")].filter(Boolean).join(" · ")));
    head.append(info, button("Disconnect", () => {
      restored = api.currentLayout();
      try { api.disconnect(); }
      finally { restored = undefined; }
    }));
    body.append(head);
    if (s.backupId !== undefined) {
      const note = element("p", "tracking-help", s.backupId ? backupSuccess : backupFailure);
      if (!s.backupId) note.role = "alert";
      body.append(note);
    }
    if (s.live) body.append(connection(s));
    const reading = tracker.reading();
    if (reading) {
      const card = savePreview(createRun(reading.change), false, reading.preview.badgesRead, reading.preview.boxesRead);
      card.querySelectorAll(".save-slot").forEach((slot, i) => {
        const m = s.party?.[i];
        const incoming = reading.change.copy?.members.find((row) => row.slot === m?.slot);
        if (m?.name && incoming && m.name !== incoming.name) {
          const name = element("small", "tracking-alias", "In run · " + m.name);
          slot.querySelector(".save-level")?.before(name);
        }
        if (m?.fallen) {
          slot.classList.add("tracking-fallen");
          slot.append(element("span", "tracking-memorial", "Dead"));
          return;
        }
        if (m?.hp === undefined || !m.maxHp) return;
        const bar = element("span", "tracking-hp");
        bar.ariaLabel = m.hp + " of " + m.maxHp + " HP";
        bar.role = "img";
        bar.dataset.tooltip = bar.ariaLabel;
        bar.style.setProperty("--hp", Math.min(100, m.hp / m.maxHp * 100) + "%");
        bar.style.setProperty("--health", m.hp * 5 <= m.maxHp ? "var(--danger)" : m.hp * 2 <= m.maxHp ? "var(--pending)" : "var(--success)");
        slot.append(bar);
      });
      body.append(card);
      mappings(s);
    }
    if (s.pending) review(s, s.pending);
    else {
      if (s.live) {
        const mode = { review: "Review losses", manual: "Manual deaths", automatic: "Automatic losses" };
        body.append(element("p", "tracking-help", s.live.layout || s.live.preset
          ? (s.live.preset ? "Party only" : "Custom layout") + " · Review progress · " + (s.options.deaths === "manual" ? mode.manual : mode.review)
          : (s.options.automatic ? "Automatic progress" : "Review progress") + " · " + mode[s.options.deaths]));
        actions.append(button(s.paused ? "Resume" : "Pause", () => api.pause(!s.paused)));
      } else if (s.layout) {
        body.append(element("p", "tracking-help", "Use the same layout to review another sample. Disconnect to edit or change layouts."));
      } else body.append(settings(s));
      if (reading && !s.paused && !s.busy) actions.append(button("Review party", () => api.refresh()));
      if (s.watching) {
        actions.append(button(s.paused ? "Resume" : "Pause", () => api.pause(!s.paused)));
        if (!s.paused) {
          const check = button("Check now", api.check, "primary");
          check.disabled = s.busy;
          actions.append(check);
        }
      } else if (s.layout) {
        const input = element("input", "");
        input.type = "file";
        input.ariaLabel = "Next sample";
        input.hidden = true;
        input.onchange = () => void perform(async () => {
          const file = input.files?.[0];
          input.value = "";
          if (!file) return;
          if (file.size > layoutFormat.maxSample) throw Error("Choose a file up to 16 MiB.");
          const data = new Uint8Array(await file.arrayBuffer());
          const id = await tracker.keepSample(data, file.name);
          if (input.isConnected && dialog.open) tracker.connectLayout(data, undefined, id);
        });
        actions.append(input, button("Choose next sample…", () => input.click(), "primary"));
      } else if (!s.live) actions.append(button("Choose next save…", pickFile, "primary"));
    }
  }
  function show() {
    expanded = false;
    render(api.state());
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  open.onclick = badge.onclick = show;
  statsVisibility.addEventListener("change", () => {
    const list = dialog.open && body.querySelector(".tracking-changes");
    const plan = tracker.reading()?.plan;
    const run = tracker.current()?.run;
    if (list && plan?.excluded && run) list.replaceChildren(...changePreview(run, plan));
  });
  tracker.updates.addEventListener("change", () => {
    const s = api.state();
    badge.hidden = !s.connected;
    const live = s.live && (s.live.network ? s.live.network.startsWith("Waiting") ? "Connecting…" : "Check connection"
      : "Live · " + (s.live.location ?? s.file));
    const label = s.error ? "Check connection" : s.backupId === null ? "Backup failed" : s.pending ? "Review changes" : s.paused ? "Tracking paused"
      : live ?? (s.watching ? "Watching save" : "Save checked");
    badge.dataset.state = s.error || s.backupId === null || s.live?.network ? "error" : s.pending || s.paused ? "pending" : "connected";
    const count = s.pending?.candidates.length;
    badge.textContent = label + (count ? " · " + count + (count === 1 ? " possible loss" : " possible losses") : "");
    open.querySelector("span")!.textContent = s.connected ? label : "Connect game";
    if (dialog.open) render(s);
  });
}
