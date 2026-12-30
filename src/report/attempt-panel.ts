import { ApiError } from "../api-input.ts";
import type { Run } from "../run.ts";
import { element } from "../save-preview.ts";
import { cut, searchKey } from "../utils/pokemon.ts";
import type { AttemptReport } from "./attempts.ts";
import "./attempts.css";

const words = (...values: unknown[]) => values.filter(Boolean).join(" · ");
const plural = (n: number, unit: string) => n + " " + unit + (n === 1 ? "" : "s");
const label = (s: string, child: HTMLElement) => {
  const node = element("label", "");
  node.append(s, child);
  return node;
};

function scores(r: AttemptReport) {
  const group = element("div", "attempt-results");
  const records = element("div", "attempt-records");
  const high = (name: string, record: AttemptReport["records"]["wins"]) => {
    const lead = r.attempts.find((a) => record.runs.includes(a.id));
    const what = lead ? words(lead.title, record.runs.length > 1 && "+" + (record.runs.length - 1) + " tied") : "None yet";
    const card = element("article", "");
    card.append(element("h4", "", name), element("strong", "", String(record.value)), element("small", "", what));
    records.append(card);
  };
  if (r.attempts[0].badges.total) high("Most badges", r.records.badges);
  else high("Most wins", r.records.wins);
  high("Deathless wins in a row", r.records.streak);
  group.append(records);
  for (const [index, a] of r.attempts.entries()) {
    const card = element("article", "attempt-row");
    const text = element("div", "");
    const badges = a.badges.total ? a.badges.earned + "/" + a.badges.total + " badges" :
      a.checkpoints.total ? a.checkpoints.earned + "/" + a.checkpoints.total + " checkpoints" : "";
    text.append(element("b", "", a.title), element("small", "", words(
      index === 0 && "Current", a.finished ? "Completed" : a.next && "Next up · " + a.next, badges)));
    const numbers = element("div", "attempt-numbers", words(plural(a.wins, "win"), plural(a.wipes, "wipe"), plural(a.deaths, "death")));
    card.append(text, numbers);
    group.append(card);
  }
  if (r.opponents.length) {
    group.append(element("h4", "", "Fights with wipes or deaths"));
    for (const f of r.opponents) {
      const row = element("div", "attempt-row");
      row.append(element("b", "", words(f.name, f.extra && f.step !== "Run" && f.step)),
        element("small", "", words(plural(f.runs, "run"), plural(f.wipes, "wipe"), plural(f.deaths, "death"))));
      group.append(row);
    }
  }
  if (r.causes.length) {
    group.append(element("h4", "", "Recorded causes of death"));
    for (const cause of r.causes) {
      const row = element("div", "attempt-row");
      row.append(element("b", "", cause.name), element("small", "", plural(cause.count, "death")));
      group.append(row);
    }
  }
  return group;
}

export function attemptPanel(dialog: HTMLDialogElement, rows: HTMLElement, facts: HTMLElement, count: HTMLElement) {
  let stop: (() => void) | undefined;
  let text = "";
  let update: (() => void) | undefined;
  function leave() {
    stop?.();
    stop = update = undefined;
    dialog.classList.remove("comparing");
  }
  dialog.addEventListener("close", leave);
  function show(run: Run) {
    if (update) return update();
    const api = window.nuzlocke.v1;
    const id = run.id;
    dialog.classList.add("comparing");
    const choose = element("details", "attempt-choice");
    const heading = element("summary", "");
    const hint = element("small", "", "Include one save per attempt of this game. This browser remembers your selection for this run.");
    const options = element("div", "attempt-options");
    const find = element("input", "");
    find.type = "search";
    find.ariaLabel = find.placeholder = "Find another run";
    const clear = element("button", "", "Clear selection");
    choose.append(heading, hint, find, options, clear);
    const error = element("p", "attempt-error");
    error.role = "alert";
    const results = element("div", "");
    const retry = element("details", "attempt-choice");
    const title = element("input", "");
    title.maxLength = 64;
    const starter = element("select", "");
    starter.ariaLabel = "Starter";
    const select = label("Starter", starter);
    const submit = element("button", "primary", "Create attempt");
    const form = element("div", "attempt-form");
    form.append(label("New run name", title), select, submit);
    const status = element("small", "");
    retry.append(element("summary", "", "Start a fresh attempt"), status, form);
    const retryError = element("p", "attempt-error");
    retryError.role = "alert";
    retry.append(retryError);
    rows.replaceChildren(choose, error, results, retry);
    let data: AttemptReport;
    let key = "", starters = "";
    const fail = (e: unknown) => e instanceof ApiError ? e.message : "Could not compare these attempts.";
    const selected = () => data.attempts.slice(1).map((a) => a.id);
    function set(ids: string[]) {
      try { api.attemptSelection(ids); error.textContent = ""; }
      catch (e) { error.textContent = fail(e); }
      update?.();
    }
    function list() {
      const ids = new Set(selected());
      const query = searchKey(find.value);
      const focused = document.activeElement instanceof HTMLInputElement && options.contains(document.activeElement)
        ? document.activeElement.value : undefined;
      const scroll = options.scrollTop;
      options.replaceChildren();
      let restore: HTMLInputElement | undefined;
      for (const item of data.choices) {
        const name = words(item.title, item.starter);
        if (query && !searchKey(name).includes(query)) continue;
        const pick = element("input", "");
        pick.type = "checkbox";
        pick.value = item.id;
        pick.checked = ids.has(item.id);
        if (item.id === focused) restore = pick;
        pick.onchange = () => set(pick.checked ? [...ids, item.id] : [...ids].filter((id) => id !== item.id));
        const option = element("label", "");
        option.append(pick, name);
        options.append(option);
      }
      if (!options.childElementCount) options.append(element("small", "", "No matching runs."));
      options.scrollTop = scroll;
      restore?.focus({ preventScroll: true });
    }
    clear.onclick = () => set([]);
    find.oninput = list;
    submit.onclick = () => {
      try {
        const live = api.compareAttempts();
        if (live.attempts[0].id !== id || JSON.stringify(live.retry) !== JSON.stringify(data.retry))
          throw new ApiError("The game setup changed. Check the new settings first.", 409);
        if (!live.retry.create) return;
        api.create({ ...live.retry.create, title: title.value.trim(), ...(starter.value && { starter: starter.value }) });
        dialog.close();
        // Preserve the older run and its local preferences. Only the new run
        // starts with this comparison group.
        try { api.attemptSelection(live.attempts.map((r) => r.id)); }
        catch { /* A full preferences store must not retry a successful creation. */ }
      } catch (e) { retryError.textContent = fail(e); }
    };
    update = () => {
      try {
        const live = api.compareAttempts();
        if (live.attempts[0].id !== id) return;
        data = live;
      }
      catch (e) { error.textContent = fail(e); return; }
      const { totals, choices } = data;
      text = data.summary;
      const details = [["Attempts", totals.attempts], ["Completed", totals.finishes], ["Caught", totals.caught],
        ["Deaths", totals.deaths], ["Wipes", totals.wipes]] as const;
      facts.replaceChildren(...details.map(([name, value]) => {
        const cell = element("div", "");
        cell.append(element("strong", "", String(value)), element("small", "", name));
        return cell;
      }));
      heading.textContent = choices.length ? "Choose other " + data.game + " runs · " + selected().length + " of " + choices.length :
        "No other " + data.game + " runs yet";
      clear.hidden = !selected().length;
      find.hidden = choices.length < 6 && !find.value;
      options.hidden = !choices.length;
      const current = JSON.stringify([choices, selected()]);
      if (!key && choices.length && data.attempts.length === 1) choose.open = true;
      if (key !== current) { key = current; list(); }
      else for (const pick of options.querySelectorAll("input")) pick.checked = selected().includes(pick.value);
      const plan = data.retry;
      form.hidden = !plan.create;
      status.textContent = plan.error || "Keep the game, areas, checkpoints and rule settings. Start with no progress, trainer notes or manual cap. The current run stays saved.";
      const values = JSON.stringify(plan.starters);
      if (plan.starters && starters !== values) {
        starters = values;
        starter.replaceChildren(new Option("No starter yet", ""), ...plan.starters.map((s) => new Option(s)));
        select.hidden = !plan.starters.length;
      }
      const proposed = (n: number) => cut(data.game, 42) + " · Attempt " + n;
      if (!title.value || document.activeElement !== title && title.dataset.auto === title.value) {
        const used = new Set([data.attempts[0].title, ...choices.map((c) => c.title)]);
        let number = totals.attempts + 1;
        while (used.has(proposed(number))) number++;
        title.value = title.dataset.auto = proposed(number);
      }
      results.replaceChildren(scores(data));
      count.textContent = plural(totals.attempts, "attempt") + " · " + data.game;
    };
    stop = api.subscribe(() => { if (dialog.open) update?.(); });
    update();
  }
  return { show, leave, summary: () => text };
}
