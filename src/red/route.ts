import "./route.css";
import { displayMember } from "../game-schema.ts";
import { gameName, type Game } from "../games.ts";
import { awardAt, awardName, isCarriedDeath, journeyFor, levelCap, topLevel, type Journey } from "../journey.ts";
import { routeOf, travelled, type Chapter, type Route, type Travelled } from "../route.ts";
import type { Run } from "../run.ts";
import { awardIcon, sprite, text } from "./icons.ts";

// The rail beside each row is drawn in its own SVG, so rows stay ordinary text and buttons.
const gap = 14,
  tall = 32;
const x = (lane: number) => 9 + lane * gap;
type Line = { d: string; lane: number; passed: boolean };
function rail(lanes: number, height: number, lines: Line[], node?: SVGElement) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("width", String(x(lanes - 1) + 10));
  svg.setAttribute("height", String(height));
  svg.ariaHidden = "true";
  // Passed lines go on top where branches meet.
  for (const { d, lane, passed } of lines.sort((a, b) => Number(a.passed) - Number(b.passed))) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    path.dataset.lane = String(lane);
    path.dataset.passed = String(passed);
    svg.append(path);
  }
  if (node) svg.append(node);
  return svg;
}
function dot(lane: number, kind: string, state: string) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  const size = kind === "boss" ? 13 : 9;
  node.setAttribute("x", String(x(lane) - size / 2));
  node.setAttribute("y", String(tall / 2 - size / 2));
  node.setAttribute("width", String(size));
  node.setAttribute("height", String(size));
  node.setAttribute("rx", kind === "place" ? String(size / 2) : "2");
  node.dataset.lane = String(lane);
  node.dataset.state = state;
  return node;
}
const straight = (lane: number, height = tall) => `M${x(lane)} 0V${height}`;
const bend = (from: number, to: number, y0: number, y1: number) => {
  const mid = (y0 + y1) / 2;
  return `M${x(from)} ${y0}C${x(from)} ${mid} ${x(to)} ${mid} ${x(to)} ${y1}`;
};
const forkText = { any: "Any order", either: "Either way", tracks: "Side by side" };

function chapterRows(
  run: Run,
  journey: Journey,
  route: Route,
  trail: Travelled,
  chapter: Chapter,
  current: string,
  jump: (step: string) => void,
) {
  const rows = document.createElement("div");
  rows.className = "route-rows";
  rows.role = "list";
  const { stops, forks } = route;
  const reached = trail.findLastIndex((t) => t.done);
  rows.dataset.tracks = String(forks.some((f) => f.kind === "tracks"));
  const inside = forks.filter((f) => f.from <= chapter.to && f.to >= chapter.from);
  // Tracks leave a lane for the places between them. Side trips use one lane more.
  const width = (f: (typeof forks)[number]) => f.paths.length + (f.kind === "tracks" ? 1 : 0);
  const side = stops.slice(chapter.from, chapter.to + 1).some((s) => s.optional && s.fork === undefined);
  const lanes = Math.max(1, side ? 2 : 1, ...inside.map(width));
  const add = (line: SVGElement, ...content: HTMLElement[]) => {
    const row = document.createElement("div");
    row.className = "route-row";
    row.append(line, ...content);
    rows.append(row);
    return row;
  };
  const laneOf = (i: number) => {
    const { fork, path, optional } = stops[i];
    if (fork === undefined) return optional ? 1 : 0;
    return forks[fork].kind === "tracks" ? (path ?? -1) + 1 : (path ?? 0);
  };
  // Whether a lane's line has been travelled by position i: something later on it is done, or
  // the run has moved past the whole fork.
  const passed = (fork: (typeof forks)[number], lane: number, i: number) => {
    const path = fork.kind === "tracks" ? fork.paths[lane - 1] : fork.paths[lane];
    return path ? path.some((n) => n >= i && trail[n].done) || (path.some((n) => trail[n].done) && reached > fork.to) : reached >= i;
  };
  for (let i = chapter.from; i <= chapter.to; i++) {
    const { steps, fork: at, optional } = stops[i];
    const fork = at === undefined ? undefined : forks[at];
    if (fork?.from === i) {
      const label = document.createElement("small");
      label.className = "fork-label";
      if (fork.names)
        fork.names.forEach((name, n) => {
          const part = text("span", name);
          part.dataset.lane = String(n + 1);
          label.append(part);
        });
      else label.textContent = forkText[fork.kind];
      const height = fork.names ? fork.names.length * 16 : 24;
      const row = add(
        rail(lanes, height, Array.from({ length: width(fork) }, (_, lane) => ({ d: bend(0, lane, 0, height), lane, passed: passed(fork, lane, i) }))),
        label,
      );
      row.role = "listitem";
      row.classList.add("fork-row");
    }
    const { step, done, skipped, result, caught, losses, deaths, notes } = trail[i];
    const lane = laneOf(i);
    const lines: Line[] = [];
    if (fork)
      for (let n = 0; n < width(fork); n++) lines.push({ d: straight(n), lane: n, passed: passed(fork, n, i) });
    else {
      lines.push({ d: straight(0), lane: 0, passed: reached >= i });
      if (lane) {
        const before = i > chapter.from && stops[i - 1].optional && stops[i - 1].fork === undefined;
        const after = i < chapter.to && stops[i + 1].optional && stops[i + 1].fork === undefined;
        lines.push({ d: before ? `M${x(1)} 0V${tall / 2}` : bend(0, 1, 0, tall / 2), lane: 1, passed: done });
        lines.push({ d: after ? `M${x(1)} ${tall / 2}V${tall}` : bend(1, 0, tall / 2, tall), lane: 1, passed: done });
      }
    }
    const badge = awardAt(journey, step);
    const goal = journey.bosses.some((boss) => steps.includes(boss));
    const fight = !!journey.fights[step];
    const state = done ? "done" : skipped ? "skipped" : "open";
    const button = text("button", step) as HTMLButtonElement;
    button.dataset.step = step;
    button.dataset.tooltip = "";
    const here = steps.includes(current);
    if (here) button.ariaCurrent = "step";
    button.onclick = () => jump(step);
    const mark = document.createElement("span");
    mark.className = "route-mark";
    const details: string[] = [];
    const member = caught && run.members.find((m) => m.id === caught);
    if (member) {
      details.push("Caught " + member.species);
      mark.append(sprite(member.species, displayMember(run, member).details));
    } else if (badge) {
      const src = awardIcon(run.game, badge);
      if (src) {
        const image = new Image();
        image.src = src;
        image.alt = "";
        image.className = "badge";
        image.dataset.earned = String(done);
        mark.append(image);
      }
      const cap = levelCap(journey, step);
      details.push(done || cap === null ? awardName(badge) : awardName(badge) + ", Lv. " + cap);
    } else if (result === "miss") details.push("Missed"), mark.append(text("small", "Missed"));
    else if (skipped) details.push("Skipped"), mark.append(text("small", "Skipped"));
    else if (fight && !done) mark.append(text("small", "Lv. " + topLevel(journey, step)));
    if (result === "win" && !badge) details.push("Won"), mark.append(text("small", "Won"));
    if (losses) details.push(losses + (losses === 1 ? " loss" : " losses"));
    if (deaths) {
      details.push(deaths + (deaths === 1 ? " death" : " deaths"));
      const lost = text("small", "−" + deaths);
      lost.className = "deaths";
      mark.prepend(lost);
    }
    if (notes) details.push(notes + (notes === 1 ? " note" : " notes"));
    if (optional) details.push("Optional");
    button.ariaLabel = [step, ...details].join(" · ");
    const row = add(rail(lanes, tall, lines, dot(lane, goal ? "boss" : fight ? "fight" : "place", state)), button, mark);
    row.role = "listitem";
    row.dataset.state = state;
    if (goal) row.classList.add("goal");
    if (optional) row.classList.add("optional");
    if (here) row.classList.add("current");
    if (fork?.to === i)
      add(rail(lanes, 16, Array.from({ length: width(fork) }, (_, n) => ({ d: bend(n, 0, 0, 16), lane: n, passed: passed(fork, n, i) })))).ariaHidden = "true";
  }
  return rows;
}

export function routeView(jump: (step: string) => void, portrait: (game: Game, step: string) => HTMLElement | undefined) {
  const list = document.getElementById("route")!;
  const map = document.getElementById("route-map") as HTMLDialogElement;
  const scroll = map.querySelector<HTMLElement>(".map-scroll")!;
  let run: Run;
  let step = "";
  let owner = "";
  // Chapters opened by hand stay open. The current one always starts open.
  const opened = new Set<number>();
  document.getElementById("close-map")!.onclick = () => map.close();
  map.onclick = (event) => {
    if (event.target === map) map.close();
  };
  document.getElementById("open-map")!.onclick = () => {
    paintMap();
    map.showModal();
    scroll.querySelector(".current")?.scrollIntoView({ block: "center", inline: "center" });
  };
  function parts() {
    const journey = journeyFor(run);
    const route = routeOf(journey);
    const trail = travelled(run);
    const place = route.stops.findIndex((s) => s.steps.includes(step));
    return { journey, route, trail, active: route.stops[place]?.chapter ?? 0 };
  }
  function heading(chapter: Chapter, trail: Travelled) {
    const stops = trail.slice(chapter.from, chapter.to + 1);
    const done = stops.filter((s) => s.done || s.skipped).length;
    return { count: done + "/" + stops.length, complete: done === stops.length };
  }
  function paintList() {
    const { journey, route, trail, active } = parts();
    list.replaceChildren(
      ...route.chapters.map((chapter, i) => {
        const box = document.createElement("details");
        const head = document.createElement("summary");
        const { count, complete } = heading(chapter, trail);
        head.append(text("span", chapter.title), text("small", count));
        box.dataset.complete = String(complete);
        box.append(head);
        // Rows are only built once a chapter opens.
        const fill = () => {
          if (box.childElementCount === 1)
            box.append(chapterRows(run, journey, route, trail, chapter, step, jump));
        };
        if (i === active || opened.has(i)) {
          box.open = true;
          fill();
        }
        head.onclick = () => (box.open ? opened.delete(i) : (opened.add(i), fill()));
        return box;
      }),
    );
  }
  function paintMap() {
    const { journey, route, trail, active } = parts();
    const log = run.journal ?? [];
    const count = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
    document.getElementById("map-title")!.textContent = gameName(run) + " route";
    document.getElementById("map-summary")!.textContent = [
      count(log.filter((e) => e.kind === "catch").length, "catch", "catches"),
      count(log.filter((e) => e.kind === "win").length, "win", "wins"),
      count(new Set(log.flatMap((e) => (isCarriedDeath(e) ? [] : (e.deaths ?? [])))).size, "death", "deaths"),
    ].join(" · ");
    scroll.replaceChildren(
      ...route.chapters.map((chapter, i) => {
        const card = document.createElement("div");
        card.className = "chapter";
        const head = document.createElement("div");
        head.className = "chapter-head";
        const title = text("h3", chapter.title);
        const { count, complete } = heading(chapter, trail);
        const last = trail[chapter.to].step;
        const face = chapter.badges.length === 1 || last.startsWith("Champion") ? portrait(run.game, last) : undefined;
        if (face) head.append(face);
        const words = document.createElement("div");
        words.append(title, text("small", count + " done"));
        head.append(words);
        card.dataset.complete = String(complete);
        if (i === active) card.dataset.active = "true";
        card.append(
          head,
          chapterRows(run, journey, route, trail, chapter, step, (at) => {
            map.close();
            jump(at);
          }),
        );
        return card;
      }),
    );
  }
  return {
    show(next: Run, at: string) {
      if (owner !== next.id + next.game + next.gameVersion) opened.clear();
      owner = next.id + next.game + next.gameVersion;
      run = next;
      step = at;
      paintList();
      if (map.open) paintMap();
    },
    move(at: string) {
      step = at;
      if (run) paintList();
    },
    close: () => map.close(),
  };
}
