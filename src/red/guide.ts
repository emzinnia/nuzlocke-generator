import { displayMember } from "../game-schema.ts";
import type { analysisPanel } from "./analysis.ts";
import type { Details } from "../profile.ts";
import { artFor } from "../appearance.ts";
import {
  badges,
  completes,
  nextStep,
  progress,
  levelCap as cap,
  encounters,
  maxCause,
  starters,
  steps,
  teamAt,
  trainers,
  type Entry,
} from "./journey.ts";
import { canLog } from "../library.ts";
import { familyRoot } from "../evolutions.ts";
import { classicRules } from "../rulesets.ts";
import { isChamps } from "../box.ts";
import { memberLabel, partyMembers } from "../utils/pokemon.ts";
import type { Run } from "../run.ts";
import type { Client } from "../sync.ts";
import boulder from "../img/checkpoints/boulder-badge.png";
import cascade from "../img/checkpoints/cascade-badge.png";
import thunder from "../img/checkpoints/thunder-badge.png";
import rainbow from "../img/checkpoints/rainbow-badge.png";
import soul from "../img/checkpoints/soul-badge.png";
import marsh from "../img/checkpoints/marsh-badge.png";
import volcano from "../img/checkpoints/volcano-badge.png";
import earth from "../img/checkpoints/earth-badge.png";

const icons = [boulder, cascade, thunder, rainbow, soul, marsh, volcano, earth];
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function sprite(species: string, details?: Details) {
  const image = new Image();
  image.src = artFor(species, details).icon;
  image.alt = "";
  return image;
}
const portraits = import.meta.glob<string>("./trainers/*.png", { eager: true, import: "default" });
const earlyRival = new Set(["Rival · Lab", "Rival · Route 22", "Rival · Cerulean"]);

function trainerSprite(step: string) {
  const [name] = step.split(" · ");
  let key = name.toLowerCase().replaceAll(" ", "");
  if (name === "Rival") key = earlyRival.has(step) ? "rival1" : "rival2";
  if (name === "Champion") key = "rival3";
  const image = new Image();
  image.src = portraits[`./trainers/${key}.png`];
  image.className = "trainer-sprite";
  image.alt = "";
  return image;
}

function text(tag: string, value: string) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}
const leaderBadges: Record<string, string> = badges;

function summary(e: Entry, run: Run) {
  if (e.kind === "catch")
    return e.species + " · Lv. " + e.level + (e.step === "Starter" ? "" : " · " + e.method);
  if (e.kind === "miss") return "Missed encounter";
  if (e.kind === "skip") return "Skipped";
  if (e.kind === "note") return e.note!;
  const badge = e.kind === "win" && !e.opponent && leaderBadges[e.step];
  const fallen = e.deaths
    ?.map((id) => {
      const name = run.members.find((m) => m.id === id)?.name;
      const cause = e.causes?.[id];
      return "Died · " + name + (cause ? " — " + cause : "");
    })
    .join("\n");
  if (e.kind === "death") return fallen!;
  return [
    (e.kind === "win" ? "Won" : "Lost") + (e.opponent ? " · " + e.opponent : ""),
    badge && badge + " Badge",
    fallen,
    e.note,
  ]
    .filter(Boolean)
    .join("\n");
}

export function redGuide(
  client: () => Client,
  select: (id: string) => void,
  // The living Soul Link partner of a Pokémon, and whose it is.
  linked: (member: Run["members"][number]) => { name: string; owner: string; species: string; details?: Details } | undefined,
) {
  const root = get("guide");
  const stop = get<HTMLSelectElement>("stop");
  const info = get("stage-info");
  const dialog = get<HTMLDialogElement>("event-dialog");
  const form = dialog.querySelector("form")!;
  const input = get<HTMLInputElement>("event-note");
  const opponent = get<HTMLInputElement>("opponent");
  const fight = get<HTMLButtonElement>("fight");
  const skip = get<HTMLButtonElement>("skip");
  const toggle = get<HTMLButtonElement>("analysis");
  const panel = get<HTMLDialogElement>("match-analysis");
  let compare: ReturnType<typeof analysisPanel> | undefined;
  toggle.onclick = async () => {
    const id = run.id;
    const { analysisPanel } = await import("./analysis.ts");
    if (id !== run.id || run.deleted || panel.open) return;
    compare ??= analysisPanel(panel, trainerSprite);
    const upcoming = steps.slice(steps.indexOf(step)).find((s) => trainers[s] && !done.has(s));
    compare.show(run, trainers[step] ? step : (upcoming ?? "Champion"), starter, preview);
  };
  let run: Run;
  let signature = "";
  let step = steps[0];
  let method = "";
  let log: Entry[] = [];
  let done = new Set<string>();
  let starter: string | undefined;
  let preview: string | undefined;
  let lastEntry: string | undefined;

  function jump(next: string) {
    step = next;
    method = "";
    stop.value = step;
    paint();
  }
  stop.onchange = () => jump(stop.value);
  function submit(entry: Omit<Entry, "id">) {
    const id = crypto.randomUUID();
    const event = { ...entry, id };
    if (
      !canLog(run, event) ||
      !client().change({ action: "log", id, runId: run.id, entry: event })
    ) {
      const error = "The run changed or a limit was reached. Check your party and try again.";
      if (dialog.open) get("event-error").textContent = error;
      else info.append(text("small", error));
      return false;
    }
    if (entry.kind === "catch") select(id);
    return true;
  }

  function paint() {
    info.replaceChildren();
    const complete = done.has(step);
    const boss = !!trainers[step];
    function starterPicker() {
      const choice = document.createElement("select");
      choice.ariaLabel = "Preview starter";
      for (const s of starters) choice.add(new Option("With " + s, s));
      choice.value = preview ?? "Bulbasaur";
      choice.onchange = () => {
        preview = choice.value;
        paint();
      };
      return choice;
    }
    fight.hidden = step === "Starter" && !complete;
    fight.classList.toggle("primary", boss && !complete);
    skip.hidden = complete || step === "Starter";
    skip.onclick = () => submit({ kind: "skip", step });
    if (complete) {
      info.append(text("p", summary(log.find((e) => e.step === step && completes(e))!, run)));
      const next = text("button", "Continue");
      next.onclick = () => jump(nextStep(log, step));
      info.append(next);
    }
    if (boss) {
      if (!starter && trainers[step].length > 1) {
        info.append(starterPicker());
      }
      const team = teamAt(step, starter ?? preview ?? "Bulbasaur");
      const badge = leaderBadges[step];
      const matchup = document.createElement("div");
      matchup.className = "matchup";
      const details = document.createElement("div");
      const title = text("strong", step.split(" · ")[0]);
      title.prepend(text("em", "VS "));
      details.append(title);
      if (badge) details.append(text("small", badge + " Badge"));
      details.append(text("small", "Top level " + Math.max(...team.map((m) => m.level))));
      matchup.append(trainerSprite(step), details);
      info.append(matchup);
      for (const m of team) {
        const row = document.createElement("div");
        row.className = "encounter";
        row.append(sprite(m.species), text("span", m.species), text("small", "Lv. " + m.level));
        info.append(row);
      }
    } else if (!complete) {
      const options = encounters[step];
      const methods = Object.keys(options);
      if (!methods.includes(method)) method = methods[0];
      if (methods.length > 1) {
        const pick = document.createElement("select");
        pick.ariaLabel = "Encounter method";
        for (const key of methods) pick.add(new Option(key, key));
        pick.value = method;
        pick.onchange = () => {
          method = pick.value;
          paint();
        };
        info.append(pick);
      }
      info.append(text("small", step === "Starter" ? "Choose your starter" : "Catch · " + method));
      const grid = document.createElement("div");
      grid.className = "choices";
      // With the dupes clause, a family already in the run is grayed out. It
      // can still be caught after a warning, for house rules or past mistakes.
      const dupes = step !== "Starter" && (run.rules ?? classicRules).enabled.includes("dupes");
      // Champs come from earlier games and count only under the Champs subclause.
      const rules = (run.rules ?? classicRules).enabled;
      const champs = new Set(rules.includes("dupeChamps") ? [] : run.boxes.filter(isChamps).map((b) => b.id));
      const owned = new Map(
        run.members
          .filter((m) => m.slot || !champs.has(m.box ?? "0"))
          .map((m) => [familyRoot(m.species), m.species]),
      );
      for (const [species, levels] of Object.entries(options[method])) {
        const row = document.createElement("div");
        row.className = "encounter";
        const pick = document.createElement("button");
        pick.ariaLabel = (step === "Starter" ? "Choose " : "Catch ") + species;
        pick.append(sprite(species), text("span", species));
        const level = document.createElement("select");
        level.ariaLabel = species + " encounter level";
        for (const n of levels) level.add(new Option("Lv. " + n, String(n)));
        const catchIt = () =>
          submit({ kind: "catch", step, method, species, level: Number(level.value) });
        const already = dupes ? owned.get(familyRoot(species)) : undefined;
        pick.onclick = catchIt;
        row.append(pick, levels.length > 1 ? level : text("small", "Lv. " + levels[0]));
        grid.append(row);
        if (already) {
          row.classList.add("dupe");
          pick.ariaDescription = "Already caught" + (already === species ? "" : ": " + already);
          pick.onclick = () => {
            grid.querySelector(".dupe-warning")?.remove();
            const warning = document.createElement("div");
            warning.className = "dupe-warning";
            warning.role = "alert";
            const message = text("span", "You've already caught this Pokémon!");
            const detail = text(
              "small",
              already === species ? "Dupes clause is on." : "Dupes clause: you have " + already + ".",
            );
            const anyway = text("button", "Catch anyway");
            anyway.onclick = catchIt;
            warning.append(message, detail, anyway);
            row.after(warning);
            anyway.focus();
          };
        }
      }
      info.append(grid);
      if (step !== "Starter") {
        const miss = text("button", "Missed encounter");
        miss.onclick = () => submit({ kind: "miss", step });
        info.append(miss);
      }
    }
  }

  function editFight() {
    form.reset();
    get("event-error").textContent = "";
    const at = step;
    const opponentName = trainers[at] && !done.has(at) ? at : "";
    const featured = !!opponentName;
    get("versus").hidden = !featured;
    get("opponent-field").hidden = featured;
    opponent.required = !featured;
    const [name, place] = opponentName.split(" · ");
    get("versus-name").textContent = name;
    const badge = leaderBadges[opponentName];
    get("versus-badge").textContent = badge ? badge + " Badge" : (place ?? "");
    get("versus-portrait").replaceChildren(...(featured ? [trainerSprite(at)] : []));
    const enemies = featured ? teamAt(at, starter ?? preview ?? "Bulbasaur") : [];
    get("versus-team").replaceChildren(
      ...enemies.map((m) => {
        const item = document.createElement("div");
        item.role = "listitem";
        const image = sprite(m.species);
        image.alt = m.species;
        const level = text("small", String(m.level));
        level.prepend(text("span", "Lv. "));
        item.append(image, level);
        return item;
      }),
    );
    const save = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    const won = () => new FormData(form).get("outcome") === "win";
    const describe = () => (save.textContent = won() ? "Save win" : "Save loss");
    get("outcome").onchange = describe;

    const party = partyMembers(run.members);
    const list = get("fallen");
    const causes = get("causes");
    const count = get("death-count");
    list.replaceChildren();
    causes.replaceChildren();
    list.dataset.size = String(party.length);
    list.closest("fieldset")!.hidden = !party.length;
    const rows = party.map((m) => {
      const { details } = displayMember(run, m);
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = m.id;
      box.ariaLabel = memberLabel(m);
      const nickname = m.name && m.name !== m.species;
      label.append(
        box,
        sprite(m.species, details),
        text("strong", m.name || m.species),
        text("small", "Lv. " + m.level + (nickname ? " · " + m.species : "")),
      );
      const row = document.createElement("label");
      row.hidden = true;
      const cause = document.createElement("input");
      cause.maxLength = maxCause;
      cause.placeholder = "Cause of death (optional)";
      cause.ariaLabel = "Cause of death for " + memberLabel(m);
      cause.autocomplete = "off";
      row.append(text("span", m.name || m.species), cause);
      const partner = linked(m);
      const note = document.createElement("p");
      note.className = "linked-note";
      note.hidden = true;
      if (partner)
        note.append(
          sprite(partner.species, partner.details),
          `Linked to ${partner.name}. ${partner.owner} will be asked to match this.`,
        );
      box.onchange = () => {
        row.hidden = !box.checked;
        note.hidden = !box.checked || !partner;
        countDeaths();
      };
      list.append(label);
      causes.append(row, note);
      return { box, cause };
    });
    function countDeaths() {
      const total = rows.filter(({ box }) => box.checked).length;
      count.textContent = !total
        ? "Select anyone who died"
        : total === rows.length && total > 1
          ? "Whole party died"
          : total + " died";
    }
    describe();
    countDeaths();
    form.onsubmit = (event) => {
      event.preventDefault();
      const note = input.value.trim();
      const name = featured ? opponentName : opponent.value.trim();
      if (!name) return opponent.focus();
      const fallen = rows.filter(({ box }) => box.checked);
      const deaths = fallen.map(({ box }) => box.value);
      const causes = Object.fromEntries(
        fallen
          .filter(({ cause }) => cause.value.trim())
          .map(({ box, cause }) => [box.value, cause.value.trim()]),
      );
      const kind = won() ? "win" : "loss";
      if (
        !submit({
          kind,
          step: at,
          deaths,
          ...(Object.keys(causes).length ? { causes } : {}),
          ...(featured ? {} : { opponent: name }),
          ...(note ? { note } : {}),
        })
      )
        return;
      dialog.close();
    };
    dialog.showModal();
    form.scrollTop = 0;
    if (featured) form.querySelector<HTMLInputElement>("#outcome input")!.focus();
    else opponent.focus();
  }
  dialog.querySelector("button")!.onclick = () => dialog.close();
  fight.onclick = editFight;

  return (next: Run, namesChanged: boolean) => {
    const switched =
      run?.id !== next.id || run?.game !== next.game || !!run?.customGame !== !!next.customGame;
    const previousCustom = run?.customGame?.name;
    const previousRevision = run?.revision;
    run = next;
    root.hidden = run.game !== "red" || !!run.customGame || run.deleted;
    if (panel.open && (switched || run.deleted || run.customGame?.name !== previousCustom))
      panel.close();
    toggle.hidden = run.deleted;
    if (root.hidden && toggle.parentElement !== root.parentElement) root.after(toggle);
    if (!root.hidden && toggle.parentElement !== fight.parentElement) fight.after(toggle);
    if (panel.open && root.hidden && next.revision !== previousRevision) compare?.update(run);
    if (dialog.open && (switched || root.hidden)) dialog.close();
    if (root.hidden) {
      signature = "";
      return;
    }
    log = run.journal ?? [];
    const key = JSON.stringify([
      run.id,
      run.strict,
      log,
      // What the dupes clause reads: rules, species and where each one is.
      run.rules?.enabled,
      run.members.map((m) => [m.species, m.slot, m.box]),
      run.boxes.map((b) => [b.id, b.name, b.style?.inheritFrom]),
      !panel.open
        ? null
        : partyMembers(run.members).map((m) => [m.id, m.level, m.species, m.details]),
    ]);
    if (!namesChanged && signature === key) return;
    signature = key;
    const { done: completed, starter: picked, recent, next: suggested, nextBoss } = progress(log);
    done = completed;
    starter = picked;
    if (panel.open) compare?.update(run, starter);
    if (switched) preview = undefined;
    if (switched || recent?.id !== lastEntry) {
      step = suggested;
      method = "";
    }
    lastEntry = recent?.id;
    stop.replaceChildren(...steps.map((s) => new Option((done.has(s) ? "✓ " : "") + s, s)));
    stop.value = step;
    const strip = get("badges");
    strip.replaceChildren();
    Object.entries(badges).forEach(([name, badge], i) => {
      const button = document.createElement("button");
      const earned = done.has(name);
      button.dataset.earned = String(earned);
      button.ariaLabel =
        name + " · " + badge + " Badge" + (earned ? " · Earned" : " · Lv. " + cap(name));
      button.dataset.tooltip = "";
      const image = new Image();
      image.src = icons[i];
      image.alt = "";
      button.append(image);
      button.onclick = () => jump(name);
      strip.append(button);
    });
    const nextCap = get("next-cap");
    nextCap.textContent = nextBoss
      ? "Next cap · " + nextBoss + " Lv. " + cap(nextBoss)
      : "Hall of Fame";
    paint();
    const history = get("journey-log");
    history.replaceChildren();
    for (const e of log.slice().reverse()) {
      const item = document.createElement("div");
      item.role = "listitem";
      const title = text("button", e.step);
      title.onclick = () => {
        if (e.kind === "death") return select(e.deaths![0]);
        jump(e.step);
        stop.scrollIntoView({ block: "center" });
        stop.focus({ preventScroll: true });
      };
      if ((e.kind === "win" || e.kind === "loss") && !e.opponent)
        item.append(trainerSprite(e.step));
      item.append(title, text("div", summary(e, run)));
      history.append(item);
    }
  };
}
