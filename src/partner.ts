import { artFor } from "./appearance.ts";
import { isDead } from "./box.ts";
import {
  canBury, describePairs, fallen, linkTo, losses, partnerOf, partyBeside, candidates,
} from "./links.ts";
import { gameTitle } from "./games.ts";
import { memberById } from "./positions.ts";
import { inviteLink, join, linkUrl, readAccess, type SoulLink } from "./share-client.ts";
import { session, type Client, type View } from "./sync.ts";
import { memberLabel } from "./utils/pokemon.ts";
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

  // Move a Pokémon to Dead after its partner died, and say why.
  function match(memberId: string) {
    const other = current();
    const view = options.current();
    if (!other || !view) return false;
    const { run } = view;
    const loss = losses(run, other.run).find((p) => p.member.id === memberId);
    if (!loss || !canBury(run)) return false;
    const { member, partner } = loss;
    const dead = run.boxes.find(isDead);
    const id = crypto.randomUUID();
    const base = member.versions.slot;
    const moved = dead
      ? options.client().change({
          id, runId: run.id, member: member.id, field: "slot", base,
          value: dead.id === "0" ? 0 : dead.id,
        })
      : options.client().change({
          action: "box", id, runId: run.id, name: "Dead", base: "",
          assign: { member: member.id, base },
        });
    if (!moved) return false;
    const now = memberById(options.current()!.run, member.id)!;
    options.client().change({
      id: crypto.randomUUID(), runId: run.id, member: member.id, field: "cause",
      value: ("Linked to " + partner.name).trim(), base: now.versions.cause ?? "",
    });
    return true;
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
  let asked = "";

  function paint(run: Run, selected?: Member) {
    const other = run.id === runId && !run.deleted ? current() : undefined;
    if (!other) {
      row.remove();
      asks.replaceChildren();
      drawn = asked = "";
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
    const list = options.viewing() ? [] : losses(run, other.run);
    const ask = JSON.stringify(list.map((p) => [p.member.id, p.member.name, p.partner.name, p.step]));
    if (ask === asked) return;
    asked = ask;
    asks.replaceChildren(
      ...list.map(({ member, partner, step }) => {
        const card = document.createElement("article");
        const head = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = partner.name + " died" + (step ? " at " + step.split(" · ")[0] : "");
        head.append(icon(partner), strong);
        const text = document.createElement("p");
        text.textContent = member.name + " is linked to " + partner.name + ".";
        const button = document.createElement("button");
        button.className = "primary";
        button.textContent = "Move " + member.name + " to Dead";
        button.disabled = !canBury(run);
        button.onclick = () => match(member.id);
        card.append(head, text, button);
        return card;
      }),
    );
  }

  return {
    show, refresh, paint, match,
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
      return other && { ...other, pairs: describePairs(run, other.run) };
    },
  };
}
export type SoulLinks = ReturnType<typeof soulLink>;
