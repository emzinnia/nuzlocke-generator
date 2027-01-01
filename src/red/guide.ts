import { askCatch, catchPrompt, type CatchProfile } from "../catch-dialog.ts";
import { type AreaTrainer, trainersAt } from "../area-trainers.ts";
import { checkpointsFor } from "../checkpoints.ts";
import { displayMember } from "../game-schema.ts";
import type { analysisPanel } from "./analysis.ts";
import type { Tracker } from "../tracking/controller.ts";
import type { Details } from "../profile.ts";
import {
  withWinningTeam,
  awardAt,
  awardName,
  completes,
  defaultVariant,
  guideLog,
  isGuided,
  isCarriedDeath,
  journalPlace,
  journeyFor,
  levelCap,
  maxCause,
  nextStep,
  progress,
  splitForm,
  teamAt,
  usesLinkedStarter,
  variants,
  type Entry,
  type Journey,
} from "../journey.ts";
import { journalText, summary } from "../journal.ts";
import { awardIcon, encounterName, redTrainerArt, sprite, text } from "./icons.ts";
import { encounterMethod, tradeLabel } from "../trades.ts";
import { routeView } from "./route.ts";
import { games, hackOf, gameName, type Game } from "../games.ts";
import { canLog } from "../library.ts";
import { familyRoot } from "../evolutions.ts";
import { classicRules } from "../rulesets.ts";
import { carriedOver } from "../areas.ts";
import { wonGame } from "../next-game.ts";
import { memberLabel, partyMembers } from "../utils/pokemon.ts";
import type { Run } from "../run.ts";
import type { Client } from "../sync.ts";
import type { SoulLinks } from "../partner.ts";

const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

function trainerSprite(game: Game, step: string) {
  const src = redTrainerArt(game, step);
  if (!src) return;
  const image = new Image();
  image.src = src;
  image.className = "trainer-sprite";
  image.alt = "";
  return image;
}

function trainerOption({ name, team }: AreaTrainer) {
  const counts = new Map<string, number>();
  for (const { species } of team) counts.set(species, (counts.get(species) ?? 0) + 1);
  // Native menus read the whole label as text. Only the name goes into the journal.
  const option = new Option("", name);
  const summary = document.createElement("small");
  for (const [species, count] of counts) {
    const separator = text("span", summary.childElementCount ? ", " : " — ");
    separator.className = "separator";
    const member = text("span", count === 1 ? species : `${species} ×${count}`);
    member.prepend(sprite(species));
    summary.append(separator, member);
  }
  option.append(text("span", name), summary);
  option.ariaLabel = option.text;
  return option;
}

export function journeyGuide(
  client: () => Client,
  select: (id: string) => void,
  // The living Soul Link partner of a Pokémon, and whose it is.
  linked: (member: Run["members"][number]) => { name: string; owner: string; species: string; details?: Details } | undefined,
  // What that partner has in an area, for one still open here.
  area: (step: string) => ReturnType<SoulLinks["area"]>,
  tracker: () => Tracker | undefined,
) {
  const root = get("guide");
  const stop = get<HTMLSelectElement>("stop");
  const info = get("stage-info");
  const dialog = get<HTMLDialogElement>("event-dialog");
  const form = dialog.querySelector("form")!;
  const input = get<HTMLInputElement>("event-note");
  const opponent = get<HTMLInputElement>("opponent");
  const trainer = get<HTMLSelectElement>("area-trainer");
  const fight = get<HTMLButtonElement>("fight");
  const skip = get<HTMLButtonElement>("skip");
  const toggle = get<HTMLButtonElement>("analysis");
  const panel = get<HTMLDialogElement>("match-analysis");
  let compare: ReturnType<typeof analysisPanel> | undefined;
  toggle.onclick = async () => {
    const { id, gameVersion } = run;
    const [{ analysisPanel }] = await Promise.all([import("./analysis.ts"), calculator()]);
    if (id !== run.id || gameVersion !== run.gameVersion || run.deleted || panel.open) return;
    compare ??= analysisPanel(panel, (at) => trainerSprite(run.game, at), tracker());
    const { steps, fights, bosses } = journey;
    const upcoming = steps.slice(steps.indexOf(step)).find((s) => fights[s] && !done.has(s));
    compare.show(run, fights[step] ? step : (upcoming ?? bosses.at(-1) ?? Object.keys(fights)[0] ?? ""), starter, preview);
  };
  const route = routeView(jump, trainerSprite);
  // The route or the log, remembered on this device.
  const viewKey = "nuzlocke:timeline-view";
  function show(view: "route" | "log") {
    for (const key of ["route", "log"]) get("show-" + key).ariaPressed = String(key === view);
    get("route").hidden = get("open-map").hidden = view !== "route";
    get("log-view").hidden = get("copy-log").hidden = view !== "log";
  }
  for (const view of ["route", "log"] as const)
    get("show-" + view).onclick = () => {
      show(view);
      try {
        localStorage.setItem(viewKey, view);
      } catch {
        // Private windows may refuse storage. The choice still lasts until reload.
      }
    };
  try {
    show(localStorage.getItem(viewKey) === "log" ? "log" : "route");
  } catch {
    show("route");
  }
  const quick = get<HTMLFormElement>("quick-note");
  quick.onsubmit = (event) => {
    event.preventDefault();
    const field = quick.querySelector("input")!;
    const note = field.value.trim();
    if (note && submit({ kind: "note", step, note })) field.value = "";
  };
  const copy = get<HTMLButtonElement>("copy-log");
  copy.onclick = async () => {
    const done = await navigator.clipboard.writeText(journalText(run)).then(
      () => true,
      () => false,
    );
    copy.textContent = done ? "Copied" : "Copy failed";
    setTimeout(() => (copy.textContent = "Copy log"), 1600);
  };
  // Its rules differ in some games, and none of it loads until a fight needs it.
  const calculator = async () => (await import("../battle/engine.ts")).loadEngine(run.game);
  let run: Run;
  let journey: Journey = journeyFor("red");
  let signature = "";
  let step = "Starter";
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
    route.move(step);
    paint();
  }
  stop.onchange = () => jump(stop.value);
  // Prefer the run's starter, then the previewed choice, among the parties a fight can have.
  function party(at: string) {
    const options = variants(journey, at);
    const recorded = options.find((name) => name === starter);
    const fixed = usesLinkedStarter(run, at) ? undefined : recorded;
    const choice = fixed ?? options.find((name) => name === preview) ?? recorded ?? defaultVariant(journey, at);
    return { options: fixed ? [] : options, choice: choice ?? "", team: teamAt(journey, at, choice) };
  }
  function submit(entry: Omit<Entry, "id">, profile?: Pick<CatchProfile, "name" | "details">) {
    const id = crypto.randomUUID();
    const event = withWinningTeam(run, { ...entry, id });
    if (
      !canLog(run, event) ||
      !client().change({ action: "log", id, runId: run.id, entry: event, ...profile,
        ...(run.customGame?.definition && { gameVersion: run.gameVersion }) })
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
    const boss = !!journey.fights[step];
    const { options: choices, choice: current, team } = party(step);
    function starterPicker() {
      const choice = document.createElement("select");
      const linked = usesLinkedStarter(run, step);
      choice.ariaLabel = linked ? "Memory Link starter" : "Preview starter";
      for (const s of choices) choice.add(new Option(linked ? "Memory Link · " + s : / /.test(s) ? s : "With " + s, s));
      choice.value = current;
      choice.onchange = () => {
        preview = choice.value;
        paint();
      };
      return choice;
    }
    fight.hidden = step === "Starter" && !complete;
    fight.classList.toggle("primary", boss && !complete);
    const at = step;
    const skipStep = () => submit({ kind: "skip", step: at });
    skip.hidden = complete || step === "Starter";
    skip.textContent = boss ? "Skip" : "Skip for now";
    skip.onclick = skipStep;
    if (boss || skip.hidden) get("log-actions").append(skip);
    if (complete) {
      info.append(text("p", summary(log.find((e) => e.step === step && completes(e))!, run)));
      const next = text("button", "Continue");
      next.onclick = () => jump(nextStep(journey, log, step));
      info.append(next);
    }
    if (boss) {
      if (choices.length) info.append(starterPicker());
      const badge = awardAt(journey, step);
      const matchup = document.createElement("div");
      matchup.className = "matchup";
      const details = document.createElement("div");
      const title = text("strong", step.split(" · ")[0]);
      title.prepend(text("em", "VS "));
      details.append(title);
      if (badge) details.append(text("small", awardName(badge)));
      const hack = hackOf(run.game);
      if (hack?.id === "odyssey" && hack.mode !== "Hard") details.append(text("small", "Estimated team"));
      details.append(text("small", "Top level " + Math.max(...team.map((m) => m.level))));
      const face = trainerSprite(run.game, step);
      matchup.append(...(face ? [face] : []), details);
      info.append(matchup);
      for (const m of team) {
        const row = document.createElement("div");
        row.className = "encounter";
        row.append(sprite(m.species), text("span", m.species), text("small", "Lv. " + m.level));
        info.append(row);
      }
    } else if (!complete) {
      const beside = area(step);
      if (beside) {
        const note = text("p", "");
        note.className = "linked-note";
        if ("partner" in beside && beside.partner) {
          const { partner, avoid, owner } = beside;
          note.append(
            sprite(partner.species, partner.details),
            `${owner} has ${partner.name} from here. Your catch will be linked to it` +
              (avoid ? `, so avoid ${avoid} types.` : "."),
          );
        } else note.textContent = `${beside.owner} missed this area, so a catch here can’t join your party.`;
        info.append(note);
      }
      const options = journey.encounters[step];
      const methods = Object.keys(options);
      if (!methods.includes(method)) method = methods[0];
      const { label, offers, note } = encounterMethod(method, journey.trades[step]);
      if (methods.length > 1) {
        const pick = document.createElement("select");
        pick.ariaLabel = "Encounter method";
        for (const key of methods) pick.add(new Option(encounterMethod(key, journey.trades[step]).label, key));
        pick.value = method;
        pick.onchange = () => {
          method = pick.value;
          paint();
        };
        info.append(pick);
      }
      if (step === "Starter") info.append(text("small", "Choose your starter"));
      else {
        const heading = document.createElement("div");
        heading.className = "encounter-heading";
        heading.append(text("small", "Catch · " + label), skip);
        info.append(heading);
      }
      const grid = document.createElement("div");
      grid.className = "choices";
      if (note) info.append(text("small", note));
      // With the dupes clause, a family already in the run is grayed out. It
      // can still be caught after a warning, for house rules or past mistakes.
      const dupes = step !== "Starter" && (run.rules ?? classicRules).enabled.includes("dupes");
      // Champs come from earlier games and count only under the Champs subclause. So do the
      // fallen brought along from those games.
      const rules = (run.rules ?? classicRules).enabled;
      const carried = carriedOver(run);
      const owned = new Map(
        run.members
          .filter((m) => rules.includes("dupeChamps") || !carried(m))
          .map((m) => [familyRoot(m.species, run), m.species]),
      );
      for (const [species, levels] of Object.entries(options[method])) {
        const row = document.createElement("div");
        row.className = "encounter";
        const pick = document.createElement("button");
        const trade = offers?.[species];
        const percent = journey.rates?.[step]?.[method]?.[species];
        const request = trade ? tradeLabel(trade) : percent ? percent + "%" : undefined;
        pick.ariaLabel = (step === "Starter" ? "Choose " : "Catch ") + species;
        if (request) pick.ariaDescription = request;
        pick.append(sprite(species), encounterName(species, request));
        // Some gifts and trades have no recorded level, so any can be entered.
        const open = levels.length > 60;
        const level = document.createElement(open ? "input" : "select");
        level.ariaLabel = species + " encounter level";
        if (level instanceof HTMLSelectElement)
          for (const n of levels) level.add(new Option("Lv. " + n, String(n)));
        else {
          level.type = "number";
          level.required = true;
          level.min = String(levels[0]);
          level.max = String(levels.at(-1));
          level.placeholder = "Lv.";
        }
        const catchIt = () => {
          const entry = { kind: "catch" as const, step, method, species, level: Number(level.value) };
          if (!catchPrompt()) {
            if (level.reportValidity()) submit(entry);
            return;
          }
          const { id, gameVersion } = run;
          askCatch({
            run, ...splitForm(species), levels, level: entry.level, trade,
            skip: at === "Starter" ? undefined : () =>
              run.id === id && run.gameVersion === gameVersion && !run.deleted && skipStep(),
            save: ({ level, name, details }) => run.id === id && run.gameVersion === gameVersion &&
              !run.deleted && submit({ ...entry, level }, { name, details }),
          });
        };
        const already = dupes ? owned.get(familyRoot(splitForm(species).species, run)) : undefined;
        pick.onclick = catchIt;
        row.append(pick, levels.length > 1 ? level : text("small", "Lv. " + levels[0]));
        grid.append(row);
        if (already) {
          row.classList.add("dupe");
          const dupe = "Already caught" + (already === splitForm(species).species ? "" : ": " + already);
          pick.ariaDescription = request ? request + ". " + dupe : dupe;
          pick.onclick = () => {
            grid.querySelector(".dupe-warning")?.remove();
            const warning = document.createElement("div");
            warning.className = "dupe-warning";
            warning.role = "alert";
            const message = text("span", "You've already caught this Pokémon!");
            const detail = text(
              "small",
              already === splitForm(species).species ? "Dupes clause is on." : "Dupes clause: you have " + already + ".",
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

  function previewFight(name: string, place: string, enemies: { species: string; level: number }[], story?: string) {
    get("versus").hidden = !enemies.length;
    get("versus-name").textContent = name;
    get("versus-badge").textContent = place;
    const face = story ? trainerSprite(run.game, story) : undefined;
    get("versus-portrait").replaceChildren(...(face ? [face] : []));
    get("versus-team").replaceChildren(
      ...enemies.map((m) => {
        const item = document.createElement("div");
        item.role = "listitem";
        const image = sprite(m.species);
        image.alt = m.species;
        image.title = m.species;
        const level = text("small", String(m.level));
        level.prepend(text("span", "Lv. "));
        item.append(image, level);
        return item;
      }),
    );
  }

  function editFight() {
    form.reset();
    get("event-error").textContent = "";
    const at = step;
    const featured = !!journey.fights[at] && !done.has(at);
    const choices = trainersAt(run, at, starter);
    trainer.options.length = 0;
    get("area-trainer-field").hidden = !choices.length;
    trainer.disabled = !choices.length;
    trainer.required = choices.length > 0;
    if (choices.length) {
      const prompt = new Option(`Choose a trainer · ${at}`, "", true, true);
      prompt.disabled = true;
      prompt.hidden = true;
      trainer.add(prompt);
      for (const choice of choices) trainer.add(trainerOption(choice));
      trainer.add(new Option("Other trainer…", "other"));
    }
    get("opponent-label").textContent = choices.length ? "Trainer name" : "Opponent";
    function showOpponent() {
      const manual = !featured && (!choices.length || trainer.value === "other");
      get("opponent-field").hidden = !manual;
      opponent.disabled = !manual;
      opponent.required = manual;
      if (featured) {
        const [name, place] = at.split(" · ");
        const badge = awardAt(journey, at);
        previewFight(name, badge ? awardName(badge) : (place ?? ""), party(at).team, at);
      } else {
        const picked = choices.find((t) => t.name === trainer.value);
        previewFight(at, picked?.fight ? "Side fight" : "", picked?.team ?? [], picked?.fight);
      }
    }
    trainer.onchange = () => {
      showOpponent();
      if (!opponent.disabled) opponent.focus();
    };
    showOpponent();
    const save = form.querySelector<HTMLButtonElement>("[type=submit]")!;
    const won = () => new FormData(form).get("outcome") === "win";
    const describe = () => (save.textContent = won() ? "Save win" : "Save loss");
    get("outcome").onchange = describe;

    const roster = partyMembers(run.members);
    const list = get("fallen");
    const causes = get("causes");
    const count = get("death-count");
    list.replaceChildren();
    causes.replaceChildren();
    list.dataset.size = String(roster.length);
    list.closest("fieldset")!.hidden = !roster.length;
    const rows = roster.map((m) => {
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
      const name = featured ? at : opponent.disabled ? trainer.value : opponent.value.trim();
      if (!name) return (opponent.disabled ? trainer : opponent).focus();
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
    else if (choices.length) trainer.focus();
    else opponent.focus();
  }
  dialog.querySelector("button")!.onclick = () => dialog.close();
  fight.onclick = editFight;

  const display = (next: Run, namesChanged: boolean) => {
    const switched =
      run?.id !== next.id || run?.game !== next.game || run?.gameVersion !== next.gameVersion || !!run?.customGame !== !!next.customGame;
    const previousCustom = run?.customGame?.name;
    const previousRevision = run?.revision;
    run = next;
    root.hidden = !isGuided(run) || run.deleted;
    if (switched) journey = journeyFor(run);
    if (panel.open && (switched || run.deleted || run.customGame?.name !== previousCustom))
      panel.close();
    toggle.hidden = run.deleted;
    if (root.hidden && toggle.parentElement !== root.parentElement) root.after(toggle);
    if (!root.hidden && toggle.parentElement !== fight.parentElement) fight.after(toggle);
    if (panel.open && root.hidden && next.revision !== previousRevision) compare?.update(run);
    if (dialog.open && (switched || root.hidden)) dialog.close();
    if (root.hidden) {
      route.close();
      signature = "";
      return;
    }
    log = guideLog(journey, run.journal ?? []);
    const key = JSON.stringify([
      run.id,
      run.game,
      run.gameVersion,
      run.strict,
      log,
      area(step),
      // What the dupes clause reads: rules, species and where each one is.
      run.rules?.enabled,
      run.trainer?.checkpoints,
      run.members.map((m) => [m.species, m.slot, m.box]),
      run.boxes.map((b) => [b.id, b.name, b.style?.inheritFrom]),
      // What the battle estimates read.
      !panel.open && !journey.fights[step]
        ? null
        : run.members.map((m) => [m.id, m.name, m.level, m.details]),
    ]);
    if (!namesChanged && signature === key) return;
    signature = key;
    const { done: completed, skipped, starter: picked, recent, next: suggested, nextBoss, awards } = progress(
      journey,
      log,
    );
    done = completed;
    starter = picked;
    if (panel.open && !switched) compare?.update(run, starter);
    if (switched) preview = undefined;
    if (switched || recent?.id !== lastEntry) {
      step = suggested;
      method = "";
    }
    lastEntry = recent?.id;
    stop.replaceChildren(...journey.steps.map((s) =>
      new Option(done.has(s) ? "✓ " + s : skipped.has(s) ? s + " · Skipped" : s, s),
    ));
    stop.value = step;
    const strip = get("badges");
    strip.replaceChildren();
    strip.ariaLabel = (run.customGame?.definition?.region ?? run.customGame?.name ?? games[run.game].region) + (hackOf(run.game)?.id === "odyssey" ? " strata" : " badges");
    strip.hidden = !awards.length;
    for (const { step, badge, earned } of checkpointsFor(run)) {
      // Checkpoints of the run's own have no fight to go to.
      if (!step || !badge) continue;
      const name = step;
      const button = document.createElement("button");
      button.dataset.earned = String(earned);
      const cap = levelCap(journey, name);
      button.ariaLabel =
        name + " · " + awardName(badge) + (earned ? " · Earned" : cap === null ? "" : " · Lv. " + cap);
      button.dataset.tooltip = "";
      const image = new Image();
      image.src = awardIcon(run.game, badge);
      image.alt = "";
      button.append(image);
      button.onclick = () => jump(name);
      strip.append(button);
    }
    const nextCap = get("next-cap");
    const cap = nextBoss && levelCap(journey, nextBoss);
    nextCap.textContent = !nextBoss ? (journey.bosses.length ? "Hall of Fame" : "No level cap") : cap === null
      ? "Next · " + nextBoss + " · No level cap"
      : "Next cap · " + nextBoss + " Lv. " + cap;
    get("game-won").hidden = !wonGame(run);
    get("game-won").querySelector("strong")!.textContent = "You beat " + gameName(run) + "!";
    route.show(run, step);
    paint();
    const history = get("journey-log");
    history.ariaLabel = gameName(run) + " journey";
    history.replaceChildren();
    for (const e of log.filter((e) => !isCarriedDeath(e)).reverse()) {
      const item = document.createElement("div");
      item.role = "listitem";
      const title = text("button", journalPlace(run, e) ?? "Battle");
      title.onclick = () => {
        if (e.kind === "death") return select(e.deaths![0]);
        visit(e.step);
      };
      const face =
        (e.kind === "win" || e.kind === "loss") && !e.opponent && journey.fights[e.step]
          ? trainerSprite(run.game, e.step)
          : undefined;
      if (face) item.append(face);
      item.append(title, text("div", summary(e, run)));
      history.append(item);
    }
  };
  // Go to a stop from elsewhere on the page.
  const visit = (at: string) => {
    if (!journey.known.has(at)) return;
    jump(at);
    stop.scrollIntoView({ block: "center" });
    stop.focus({ preventScroll: true });
  };
  return Object.assign(display, { visit });
}
