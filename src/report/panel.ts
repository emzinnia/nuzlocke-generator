import { checkpointsFor } from "../checkpoints.ts";
import { gameName } from "../games.ts";
import { awardIcon } from "../red/icons.ts";
import type { Run } from "../run.ts";
import { element, previewIcon } from "../save-preview.ts";
import { searchKey } from "../utils/pokemon.ts";
import { runReport, type RunReport } from "./history.ts";
import { attemptPanel } from "./attempt-panel.ts";
import "./report.css";

const categories = {
  overview: [],
  attempts: [],
  battles: [["", "All battles"], ["win", "Wins"], ["loss", "Losses"], ["wipe", "Wipes"], ["costly", "With deaths"]],
  deaths: [["", "All deaths"], ["known", "With cause"], ["unknown", "No cause"], ["undated", "Order unknown"]],
  areas: [["", "All areas"], ["caught", "Caught"], ["missed", "Missed"], ["open", "Open"]],
  events: [["", "All events"], ["catch", "Catches"], ["miss", "Misses"], ["win", "Wins"], ["loss", "Losses"], ["wipe", "Wipes"], ["death", "Standalone deaths"], ["note", "Notes"], ["skip", "Skips"]],
};
type Section = keyof typeof categories;
const join = (...items: unknown[]) => items.filter(Boolean).join(" · ");
const plural = (n: number, word: string) => n + " " + word + (n === 1 ? "" : "s");
const avatar = (m: { name: string; species: string; level?: number }) => {
  const img = previewIcon({ ...m, level: m.level ?? 1 }, false);
  img.alt = m.name === m.species ? m.name : join(m.name, m.species);
  img.title = img.alt;
  return img;
};

function overview(r: RunReport) {
  const { next, encounters: areas, fights: f } = r;
  const body = element("div", "report-overview");
  const nextUp = element("article", "report-next");
  nextUp.append(element("small", "", next.boss ? "Next in guide" : "Current party"),
    element("h3", "", next.boss || plural(r.party.length, "party member")));
  if (next.cap) nextUp.append(element("strong", "", (next.manual ? "Your cap " : "Guide cap ") + next.cap));
  if (next.manual && next.suggested && next.manual !== next.suggested) nextUp.append(element("small", "", "Guide cap " + next.suggested));
  const party = element("div", "report-party");
  for (const m of r.party) {
    const slot = element("div", next.over.some((x) => x.member === m.member) ? "over" : "");
    slot.append(avatar(m), element("span", "", "Lv. " + m.level));
    party.append(slot);
  }
  if (party.childElementCount) nextUp.append(party);
  if (next.over.length) nextUp.append(element("p", "over", "Over the cap · " + next.over.map((m) => m.name).join(", ")));
  body.append(nextUp);
  const score = element("article", "report-score");
  score.append(element("h3", "", "Encounter areas"));
  const taken = areas.caught + areas.missed;
  const meter = element("div", "report-meter");
  if (taken) {
    const done = element("i", "");
    done.style.width = areas.percent + "%";
    meter.append(done);
  }
  score.append(element("strong", "", taken ? areas.caught + " of " + taken + " caught" : "None resolved yet"), meter,
    element("p", "", join(areas.missed + " missed", areas.open + " open", taken && areas.percent + "% caught")));
  body.append(score);
  const card = element("article", "report-opponents");
  card.append(element("h3", "", "Battle record"),
    element("p", "", join(plural(f.wins, "win"), f.losses + (f.losses === 1 ? " loss" : " losses"), plural(f.wipes, "wipe"))));
  if (f.battles.length) {
    card.append(element("p", "", plural(f.clean, "win") + " without a recorded death · Best streak " + f.best + " · Current " + f.streak));
    const opponents = f.opponents.filter((o) => o.deaths || o.wipes || o.attempts > 1).slice(0, 5);
    if (opponents.length) card.append(element("h4", "", "Deaths and retries"));
    for (const o of opponents) {
      const row = element("div", "");
      row.append(element("b", "", join(o.name, o.extra && o.step)), element("small", "",
        join(plural(o.attempts, "attempt"), plural(o.deaths, "death"), o.wipes && plural(o.wipes, "wipe"))));
      card.append(row);
    }
  } else card.append(element("p", "", "Record a battle on the timeline or in a game review to see attempts and streaks."));
  body.append(card);
  if (r.checkpoints.length) {
    const section = element("article", "report-opponents");
    section.append(element("h3", "", "Custom checkpoints"));
    for (const c of r.checkpoints) {
      const row = element("div", "");
      row.append(element("b", "", c.name), element("small", "", c.earned ? "Earned" : "Open"));
      section.append(row);
    }
    body.append(section);
  }
  return body;
}

export function reportPanel() {
  const dialog = document.querySelector<HTMLDialogElement>("#run-report")!;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;
  const header = get("#report-heading"), facts = get("#report-facts");
  const tabs = [...dialog.querySelectorAll<HTMLButtonElement>("#report-tabs button")];
  const rows = get("#report-rows"), count = get("#report-count"), tools = get("#report-tools");
  const search = get<HTMLInputElement>("input"), filter = get<HTMLSelectElement>("select");
  const more = element("button", "report-more", "Show more");
  const comparison = attemptPanel(dialog, rows, facts, count);
  let run: Run, report: RunReport, section: Section = "overview", limit = 40;
  function paint() {
    tools.hidden = section === "overview" || section === "attempts";
    if (section === "attempts") return comparison.show(run);
    comparison.leave();
    rows.replaceChildren();
    if (section === "overview") {
      rows.append(overview(report));
      count.textContent = "Based on recorded events";
      return;
    }
    const query = searchKey(search.value), show = filter.value;
    let total = 0;
    function match(eligible: boolean, ...values: unknown[]) {
      if (!eligible || (query && !searchKey(join(...values)).includes(query))) return false;
      return ++total <= limit;
    }
    function row(label: string, name: string, detail: string, state: string) {
      const article = element("article", "report-row");
      const words = element("div", "report-words");
      words.append(element("b", "", name));
      if (detail) words.append(element("small", "", detail));
      article.append(element("span", "report-tag " + state, label), words);
      rows.append(article);
      return article;
    }
    if (section === "battles") {
      for (const b of report.fights.battles) {
        const result = { win: "Won", loss: "Lost", wipe: "Wipe" }[b.result];
        const fallen = b.deaths.map((m) => m.name + (m.cause ? " — " + m.cause : "")).join(", ");
        const lineup = b.team?.map((m) => m.name + " " + m.species).join(" ");
        if (!match(!show || show === b.result || (show === "loss" && b.result === "wipe") ||
          (show === "costly" && !!b.deaths.length), b.name, b.step, b.note, fallen, lineup)) continue;
        const item = row(result, b.name, join(b.extra && b.step, "Attempt " + b.attempt, b.note), b.result);
        if (b.team) {
          const icons = element("div", "report-icons");
          for (const m of b.team) {
            const icon = avatar(m);
            if (m.fallen) icon.className = "fallen";
            icons.append(icon);
          }
          item.append(icons);
        }
        if (fallen) item.append(element("p", "report-fallen", "Died · " + fallen));
      }
    } else if (section === "events") {
      const labels = { catch: "Caught", miss: "Missed", win: "Won", loss: "Lost", wipe: "Wipe", death: "Died", skip: "Skipped", note: "Note" };
      for (const e of report.events) {
        if (!match(!show || e.kind === show || (show === "loss" && e.kind === "wipe"), e.title, e.step, e.detail)) continue;
        row(labels[e.kind], e.title, e.detail, e.kind);
      }
    } else if (section === "deaths") {
      for (const m of report.memorial) {
        if (!match(!show || (show === "known" && !!m.cause) || (show === "unknown" && !m.cause) ||
          (show === "undated" && !m.recorded), m.name, m.species, m.met, m.at, m.cause)) continue;
        const item = row("Lv. " + m.level, join(m.name, m.species !== m.name && m.species),
          join(m.at, m.cause || "No cause recorded", !m.recorded && "Order unknown", m.met && "Met at " + m.met), "death");
        item.prepend(avatar(m));
        item.classList.add("memorial-row");
      }
    } else {
      for (const a of report.encounters.areas) {
        if (!match(!show || a.state === show, a.name, ...a.members.flatMap((m) => [m.species, m.name]))) continue;
        const item = row({ caught: "Caught", missed: "Missed", open: "Open" }[a.state],
          a.name, a.members.map((m) => m.name).join(", "), a.state);
        const icons = element("div", "report-icons");
        for (const m of a.members.slice(0, 6)) icons.append(avatar(m));
        if (icons.childElementCount) item.append(icons);
      }
    }
    if (!total) rows.append(element("p", "report-empty", query || show ? "No matching records." :
      section === "deaths" ? "No deaths recorded." : section === "events" ? "No events recorded." :
        section === "battles" ? "No battles recorded." : "No encounter areas to show."));
    if (total > limit) rows.append(more);
    count.textContent = Math.min(limit, total) + " of " + total + (section === "areas" ? " areas" : " · Newest first");
  }
  function choose(next: Section) {
    const comparing = section === "attempts";
    section = next;
    if (comparing && next !== "attempts") refresh();
    for (const b of tabs) b.ariaPressed = String(b.value === section);
    search.value = "";
    search.placeholder = section === "events" ? "Find an event" : section === "areas" ? "Find an area" :
      section === "deaths" ? "Find a loss" : "Find a battle";
    filter.replaceChildren(...categories[section].map(([value, label]) => new Option(label, value)));
    limit = 40;
    paint();
    dialog.scrollTop = 0;
  }
  function refresh() {
    report = runReport(run);
    header.replaceChildren(element("h3", "", run.title || gameName(run)));
    const icons = element("div", "report-awards");
    for (const badge of checkpointsFor(run)) {
      if (!badge.badge) continue;
      const src = awardIcon(run.game, badge.badge);
      if (!src) continue;
      const img = new Image();
      img.src = src;
      img.alt = img.title = join(badge.name, badge.earned ? "Earned" : "Not earned");
      if (!badge.earned) img.className = "locked";
      icons.append(img);
    }
    header.append(icons);
    const { badges, encounters, fights, deaths } = report;
    const columns = [
      badges.total ? ["Badges", badges.earned + "/" + badges.total] : ["Party", report.party.length],
      ["Caught", encounters.caught], ["Wins", fights.wins], ["Deaths", deaths], ["Wipes", fights.wipes],
    ];
    facts.replaceChildren(...columns.map(([name, value]) => {
      const box = element("div", "");
      box.append(element("strong", "", String(value)), element("small", "", String(name)));
      return box;
    }));
  }
  for (const id of ["game-report", "view-run-report"]) document.getElementById(id)!.onclick = () => {
    refresh();
    choose("overview");
    dialog.showModal();
  };
  for (const tab of tabs) tab.onclick = () => choose(tab.value as Section);
  search.oninput = filter.onchange = () => { limit = 40; paint(); };
  more.onclick = () => { limit += 40; paint(); };
  get(".close").onclick = () => dialog.close();
  get("#report-copy").onclick = async () => {
    const text = section === "attempts" ? comparison.summary() : report.summary;
    try { await navigator.clipboard.writeText(text); count.textContent = "Summary copied"; }
    catch { count.textContent = text; }
  };
  return (next: Run) => {
    if (dialog.open && run?.id !== next.id) dialog.close();
    if (run === next) return;
    run = next;
    if (dialog.open) { refresh(); paint(); }
  };
}
