import { artFor } from "./appearance.ts";
import { isChamps, isDead, type Box } from "./box.ts";
import {
  areaNote, canBury, candidates, describePairs, describePrompts, fallen, linkTo, losses, partnerOf,
  partyBeside, prompts, type Prompt,
} from "./links.ts";
import { gameTitle } from "./games.ts";
import { memberById } from "./positions.ts";
import { inviteLink, join, linkUrl, readAccess, type SoulLink } from "./share-client.ts";
import { session, type Client, type View } from "./sync.ts";
import { memberLabel, openPartySlot } from "./utils/pokemon.ts";
import { maxBoxes } from "./save.ts";
import type { Identity } from "./presence.ts";
import type { Member, Run } from "./run.ts";
import "./partner.css";

// A Soul Link partner's run, watched through the view link they gave back. It is
// an ordinary guest session beside your own, so it stays live and works offline.
export type Partner = { run: Run; name: string; online: boolean };
type Kept = SoulLink & { name?: string };
const storageKey = "nuzlocke-soul-links-v1";
function kept(): Record<string, Kept> {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}
function keep(runId: string, link?: Kept) {
  const all = kept();
  if (link) all[runId] = link;
  else delete all[runId];
  try {
    localStorage.setItem(storageKey, JSON.stringify(all));
  } catch {
    /* The server still has the link. Only offline starts need this copy. */
  }
}
const ignoredKey = "nuzlocke-soul-link-ignored-v1";
function readIgnored(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(ignoredKey) ?? "[]");
    return Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
function saveIgnored(ids: Set<string>) {
  try {
    localStorage.setItem(ignoredKey, JSON.stringify([...ids].slice(-500)));
  } catch {
    /* Ignoring lasts until the page closes. */
  }
}
function personName(view: View) {
  const owner = view.people.find((p) => p.role === "owner" && p.name !== "Owner");
  return owner?.name || view.run.trainer?.name;
}

export type Watched = { view?: View; close(): void; identify(identity: Identity): void };
// Watch the run behind a view link. The latest view is on the returned object.
export async function watch(secret: string, changed: () => void): Promise<Watched> {
  const watched: Watched & { client?: Client } = {
    close: () => watched.client?.close(),
    identify: (identity) => watched.client?.identify(identity),
  };
  watched.client = await session(
    (views) => {
      const next = views.values().next().value;
      // The placeholder before the first handshake holds no real run.
      if (next?.run.revision || next?.run.members.length) watched.view = next;
      changed();
    },
    () => {},
    () => {},
    { kind: "share", secret },
  );
  return watched;
}

export function soulLink(options: {
  current: () => View | undefined;
  client: () => Client;
  own: (runId: string) => Run | undefined;
  identity: () => Identity | undefined;
  select: (id: string) => void;
  viewing: () => boolean;
  changed: () => void;
}) {
  let runId = "";
  let link: Kept | undefined;
  let watched: Watched | undefined;
  let opening = 0;
  const current = (): Partner | undefined => {
    const view = watched?.view;
    if (!link || !view || view.run.id !== link.partner || view.run.deleted) return;
    // Two runs in one library belong to the same person, so name them by title.
    const mine = options.own(link.partner);
    const title = mine && (mine.title || gameTitle(mine.game, mine.customGame));
    return {
      run: view.run,
      name: title ?? personName(view) ?? link.name ?? "Partner",
      online: view.status === "Synced",
    };
  };

  function use(next?: Kept) {
    const same = link?.secret === next?.secret;
    link = next;
    if (same) return;
    watched?.close();
    watched = undefined;
    const turn = ++opening;
    if (!next) return;
    void watch(next.secret, () => {
      if (turn !== opening) return;
      const name = watched?.view && personName(watched.view);
      if (link && name && name !== link.name) keep(runId, (link = { ...link, name }));
      options.changed();
    }).then(
      (value) => {
        if (turn !== opening) return value.close();
        watched = value;
        const identity = options.identity();
        if (identity) value.identify(identity);
        options.changed();
      },
      () => {},
    );
  }
  // Ask the server which partner this run has. Offline, keep the last answer.
  async function refresh() {
    const id = runId;
    if (!id || options.viewing()) return;
    try {
      const { link: next } = await readAccess(id);
      if (id !== runId) return;
      const old = kept()[id];
      const value = next && { ...next, ...(old?.partner === next.partner && { name: old.name }) };
      keep(id, value);
      use(value);
      options.changed();
    } catch {
      /* Reconnecting asks again. */
    }
  }
  function show(id: string) {
    if (id === runId) return;
    runId = id;
    use(options.viewing() ? undefined : kept()[id]);
    if (navigator.onLine) void refresh();
  }

  // Prompts this person chose to ignore. One comes back if its cause does.
  let ignored = new Set(readIgnored());
  function ignore(ids: string[]) {
    ignored = new Set([...ignored, ...ids]);
    saveIgnored(ignored);
    options.changed();
  }
  function asked(run: Run) {
    const other = current();
    if (!other || options.viewing()) return [];
    const all = prompts(run, other.run);
    const ids = new Set(all.map((p) => p.id));
    // Ignored IDs hold Pokémon IDs, so another run's entries are left alone.
    const mine = new Set(run.members.map((m) => m.id));
    const stale = [...ignored].filter(
      (id) => !ids.has(id) && id.split(/[:,]/).some((part) => mine.has(part)),
    );
    if (stale.length) {
      for (const id of stale) ignored.delete(id);
      saveIgnored(ignored);
    }
    return all.filter((p) => !ignored.has(p.id));
  }
  // Move into a matching box, making one when there is none.
  function store(run: Run, member: Member, fits: (box: Box) => boolean, name: string) {
    const box = run.boxes.find(fits);
    const id = crypto.randomUUID();
    const base = member.versions.slot;
    return box
      ? move(run, member, box.id === "0" ? 0 : box.id)
      : options.client().change({
          action: "box", id, runId: run.id, name, base: "", assign: { member: member.id, base },
        });
  }
  const move = (run: Run, member: Member, value: string | number) =>
    options.client().change({
      id: crypto.randomUUID(), runId: run.id, member: member.id, field: "slot",
      base: member.versions.slot, value,
    });
  const storage = (box: Box) => !isDead(box) && !isChamps(box);
  function possible(run: Run, prompt: Prompt) {
    if (prompt.kind === "types") return false;
    if (prompt.kind === "loss") return canBury(run);
    if (prompt.kind === "party") return !!openPartySlot(run.members, run.partySize);
    return run.boxes.some(storage) || run.boxes.length < maxBoxes;
  }
  // Do what a prompt asks, after checking that it still holds.
  function answer(id: string) {
    const other = current();
    const run = options.current()?.run;
    const prompt = other && run && prompts(run, other.run).find((p) => p.id === id);
    if (!prompt || prompt.kind === "types" || !possible(run, prompt)) return false;
    const { member } = prompt;
    if (prompt.kind === "party") return move(run, member, "party");
    if (prompt.kind !== "loss") return store(run, member, storage, "Boxed");
    return bury(run, member, prompt.partner);
  }
  // Move a Pokémon to Dead after its partner died, and say why.
  function bury(run: Run, member: Member, partner: Member) {
    if (!canBury(run) || !store(run, member, isDead, "Dead")) return false;
    const now = memberById(options.current()!.run, member.id)!;
    options.client().change({
      id: crypto.randomUUID(), runId: run.id, member: member.id, field: "cause",
      value: ("Linked to " + partner.name).trim(), base: now.versions.cause ?? "",
    });
    return true;
  }
  function match(memberId: string) {
    const other = current();
    const run = options.current()?.run;
    const loss = other && run && losses(run, other.run).find((p) => p.member.id === memberId);
    return !!loss && bury(run, loss.member, loss.partner);
  }

  function icon(member: Member) {
    const image = new Image();
    image.src = artFor(member.species, member.details).icon;
    image.alt = "";
    return image;
  }
  const picker = document.getElementById("picker")!;
  const asks = document.getElementById("link-asks")!;
  const row = document.createElement("details");
  row.id = "partner-party";
  row.open = true;
  row.setAttribute("role", "group");
  row.innerHTML = '<summary><h2></h2><small></small></summary><div class="slots"></div>';
  const [heading, state, slots] = ["h2", "small", ".slots"].map((s) => row.querySelector(s)!);
  let drawn = "";
  let shown = "";

  function paint(run: Run, selected?: Member) {
    const other = run.id === runId && !run.deleted ? current() : undefined;
    if (!other) {
      row.remove();
      asks.replaceChildren();
      drawn = shown = "";
      return;
    }
    // The picker rebuilds its rows when Pokémon move, so put this one back.
    const party = picker.querySelector('[data-location="party"]');
    if (party ? party.nextElementSibling !== row : row.parentElement !== picker)
      party ? party.after(row) : picker.prepend(row);
    const title = other.name + "’s party";
    const columns = partyBeside(run, other.run);
    const near = selected && partnerOf(run, selected, other.run)?.id;
    const key = JSON.stringify([
      title, other.online, near,
      columns.map((m) => m && [m.id, m.name, m.species, m.level, m.details, fallen(other.run, m)]),
      run.members.map((m) => [m.id, m.name, partnerOf(run, m, other.run)?.id]),
    ]);
    if (key !== drawn) {
      drawn = key;
      heading.textContent = title;
      row.ariaLabel = title;
      state.textContent = other.online ? "" : "Offline";
      slots.replaceChildren(
        ...columns.map((m) => {
          if (!m) return document.createElement("span");
          const mine = run.members.find((x) => partnerOf(run, x, other.run)?.id === m.id);
          const button = document.createElement("button");
          const lost = fallen(other.run, m);
          const label =
            memberLabel(m) + (lost ? " · Dead" : "") + (mine ? " · Linked to " + mine.name : "");
          button.type = "button";
          button.ariaLabel = button.dataset.tooltip = label;
          button.dataset.partnerMember = m.id;
          button.classList.toggle("linked", m.id === near);
          button.classList.toggle("lost", lost);
          button.append(icon(m));
          button.onclick = () => mine && options.select(mine.id);
          return button;
        }),
      );
    }
    const list = asked(run);
    const key2 = JSON.stringify([other.name, list, list.map((p) => possible(run, p))]);
    if (key2 === shown) return;
    shown = key2;
    asks.replaceChildren(...cards(run, other.name, list));
  }

  function act(run: Run, prompt: Prompt, label: string, blocked?: string) {
    const button = document.createElement("button");
    button.type = "button";
    button.disabled = !possible(run, prompt);
    button.textContent = button.disabled && blocked ? blocked : label;
    button.onclick = () => answer(prompt.id);
    return button;
  }
  function card(kind: string, title: string, who: Member | undefined, body: Node[], ids?: string[]) {
    const card = document.createElement("article");
    card.dataset.kind = kind;
    const head = document.createElement("div");
    const strong = document.createElement("strong");
    strong.textContent = title;
    if (who) head.append(icon(who));
    head.append(strong);
    if (ids) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "ignore";
      button.textContent = "Ignore";
      button.ariaLabel = "Ignore: " + title;
      button.onclick = () => ignore(ids);
      head.append(button);
    }
    card.append(head, ...body);
    return card;
  }
  function line(value: string) {
    const p = document.createElement("p");
    p.textContent = value;
    return p;
  }
  function cards(run: Run, owner: string, list: Prompt[]) {
    const result: HTMLElement[] = [];
    const together: { id: string; row: HTMLElement }[] = [];
    const types: { id: string; row: HTMLElement }[] = [];
    for (const prompt of list) {
      if (prompt.kind === "loss") {
        const { member, partner, step } = prompt;
        const button = act(run, prompt, "Move " + member.name + " to Dead");
        button.className = "primary";
        const title = partner.name + " died" + (step ? " at " + step.split(" · ")[0] : "");
        const text = line(member.name + " is linked to " + partner.name + ".");
        result.push(card("loss", title, partner, [text, button]));
      } else if (prompt.kind === "missed") {
        const { member, step } = prompt;
        const text = line(member.name + " has no partner, so it can’t stay in your party.");
        const button = act(run, prompt, "Box " + member.name);
        result.push(card("missed", owner + " missed " + step, member, [text, button], [prompt.id]));
      } else if (prompt.kind === "types") {
        const names = (list: Member[]) => list.map((m) => m.name).join(", ");
        const theirs = prompt.partners.length && owner + "’s " + names(prompt.partners);
        const text = [names(prompt.members), theirs].filter(Boolean).join(" and ");
        types.push({ id: prompt.id, row: line(prompt.type + ": " + text) });
      } else {
        const { member, partner, kind } = prompt;
        const row = document.createElement("div");
        row.className = "together";
        const place = kind === "box" ? " is boxed" : " is in their party";
        row.append(
          icon(member),
          line(partner.name + place),
          kind === "box"
            ? act(run, prompt, "Box " + member.name)
            : act(run, prompt, "Add " + member.name, "Party full"),
        );
        together.push({ id: prompt.id, row });
      }
    }
    for (const [kind, title, rows] of [
      ["together", "Keep pairs together", together],
      ["types", "Shared primary types", types],
    ] as const)
      if (rows.length)
        result.push(card(kind, title, undefined, rows.map((r) => r.row), rows.map((r) => r.id)));
    return result;
  }

  return {
    show, refresh, paint, match, answer,
    ignore(run: Run, id: string) {
      const found = asked(run).some((p) => p.id === id && p.kind !== "loss");
      if (found) ignore([id]);
      return found;
    },
    // What the partner has in an area this player has yet to try.
    area(run: Run, step: string) {
      const other = current();
      const note = other && areaNote(run, other.run, step);
      return note && { ...note, owner: other.name };
    },
    get current() { return current(); },
    get link() { return link; },
    identify: (identity: Identity) => watched?.identify(identity),
    // The partner of one of your Pokémon.
    of: (run: Run, member: Member) => partnerOf(run, member, current()?.run),
    // Turn a chosen name into a link, or undefined when it is only text.
    named(run: Run, member: Member, name: string) {
      const other = current()?.run;
      const found = name && candidates(run, member, other).find((c) => c.partner.name === name);
      return other && found ? linkTo(other, found.partner) : undefined;
    },
    async invite() {
      const result = await inviteLink(runId);
      return { ...result, url: linkUrl(result.secret) };
    },
    async join(secret: string, id = runId) {
      const result = await join(id, secret);
      keep(id, result.link);
      if (id === runId) use(result.link);
      return result;
    },
    // Both players, for an image of the two teams.
    duo(run: Run) {
      const other = current();
      if (!other) return;
      const title = run.title || gameTitle(run.game, run.customGame);
      // One person's two runs go by title. See current().
      const mine = options.own(other.run.id)
        ? title
        : options.identity()?.name || run.trainer?.name || title;
      return { mine, name: other.name, run: other.run };
    },
    describe(run: Run) {
      const other = current();
      return other && { ...other, pairs: describePairs(run, other.run), prompts: describePrompts(run, other.run) };
    },
  };
}
export type SoulLinks = ReturnType<typeof soulLink>;
