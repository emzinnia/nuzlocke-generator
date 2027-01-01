// Adapters for the public souldew stream API v1 and the classic PokéLink browser
// source events. See docs/tracking.md for protocol references and supported fields.
import { ApiError } from "../api-input.ts";
import { gameName, games, type GameChoice as RunGame } from "../games.ts";
import { isLevel, searchKey, validName } from "../utils/pokemon.ts";
import type { PartyLayout } from "../rom/layout.mjs";
import type { Frame, LiveMon } from "./frame.ts";

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => x && typeof x === "object" && !Array.isArray(x) ? x as Json : {};
const rows = (x: unknown) => Array.isArray(x) ? x.map(obj) : [];
const text = (x: unknown) => typeof x === "string" && x.trim() ? x.trim() : undefined;
const keyOf = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) ? String(x) : text(x);
const yes = (x: unknown) => x === true || x === 1;
export const labels = { souldew: "souldew", pokelink: "PokéLink", mgba: "mGBA", melonds: "melonDS", custom: "Local app" };
export type SourceKind = keyof typeof labels;
export type LinkSettings = {
  source: SourceKind; port?: number; token?: string; run?: string; player?: string; layout?: PartyLayout;
};
export type LiveInfo = { frame: Frame; player: string; run: string; label: string; offline?: boolean };

function gameFits(run: RunGame, gen: unknown, name: unknown) {
  const game = text(name);
  const expected = run.customGame?.gen ?? games[run.game].gen;
  if ((gen && Number(gen) !== expected) || (game && !run.customGame &&
    ![run.game, games[run.game].name].some((s) => searchKey(s) === searchKey(game))))
    throw new ApiError("The connected game doesn’t match " + gameName(run) + ".", 409);
}

function mon({ key, species, name, level, hp, maxHp, area, shiny, dead, cause, item, moves, metLevel }: Partial<LiveMon>): LiveMon {
  if (!key || !validName(species) || !isLevel(level)) throw new ApiError("Waiting for a complete party with levels and identities.", 422);
  const nickname = validName(name) && searchKey(name) !== searchKey(species) ? name : undefined;
  return {
    key, species, level, ...(nickname && { name: nickname }),
    ...(typeof hp === "number" && typeof maxHp === "number" && maxHp > 0 && { hp, maxHp }),
    ...(area && { area }), ...(shiny && { shiny }), ...(dead && { dead }), ...(cause && { cause }),
    ...(item && { item }), ...(moves?.length && { moves }), ...(isLevel(metLevel) && { metLevel }),
  };
}

// Older souldew graveyard and box records may not have a key. Its link is
// identified by encounter area. Never join by party position or species alone.
export function souldew(state: unknown, run: RunGame, settings: LinkSettings): LiveInfo {
  const data = obj(state);
  const source = obj(data.run);
  const runId = text(source.id);
  const players = rows(data.players);
  if (data.api !== 1 || !runId || (settings.run && settings.run !== "current" && runId !== settings.run))
    throw new ApiError("The souldew run changed. Reconnect to choose a run.", 409);
  gameFits(run, source.gen, obj(source.game).name);
  const slot = settings.player ?? "p1";
  const player = players.find((p) => p.slot === slot);
  if (!player) throw new ApiError("This souldew player is unavailable. Check the player slot.", 409);
  const encounters = rows(data.encounters);
  const caught = new Map(encounters.map((e) => [e.area, obj(obj(e.results)[slot])]));
  const killers = new Map(rows(data.graveyard).map((g) => [g.area, text(obj(g.killer).name)]));
  const partyRows = rows(player.party).filter((p) => !p.egg);
  const partyAreas = new Set(partyRows.map((p) => text(p.area)).filter(Boolean));
  const keyedArea = (p: Json) => text(p.area) && caught.has(p.area) && obj(caught.get(p.area)).outcome === "caught";
  function read(p: Json, dead = false) {
    const area = text(p.area);
    const encounter = caught.get(area);
    const metLevel = encounter?.level;
    const key = (keyedArea(p) || (!p.key && area)) ? "area-" + area : keyOf(p.key);
    return mon({
      key, species: text(p.name), name: text(p.nickname), level: p.level as number, hp: p.hp as number, maxHp: p.maxHp as number,
      shiny: yes(p.shiny), dead: dead || yes(p.dead) || killers.has(area), cause: killers.get(area), area: text(p.areaName),
      metLevel: isLevel(metLevel) ? metLevel : undefined, item: text(obj(p.item).name),
    });
  }
  const party = partyRows.map((p) => {
    const m = read(p);
    if (p.area && partyRows.some((other) => other !== p && other.area === p.area) && keyOf(p.key)) {
      m.key = keyOf(p.key)!;
      // A shared met area cannot identify which individual died.
      m.dead = yes(p.dead);
      if (!m.dead) delete m.cause;
    }
    return m;
  });
  const bench: LiveMon[] = [];
  const seen = new Set(party.map((m) => m.key));
  for (const group of [...rows(data.graveyard), ...rows(data.links)]) {
    const p = obj(obj(group.members)[slot]);
    const area = text(group.area);
    if (!area || partyAreas.has(area) || !p.name || p.egg || !isLevel(p.level)) continue;
    const m = read({ ...p, area, areaName: group.name }, group.state === "dead" || killers.has(area));
    if (!seen.has(m.key)) bench.push(m);
    seen.add(m.key);
  }
  const missed = encounters.flatMap((e) => caught.get(e.area)?.outcome === "missed" && text(e.name) ? [text(e.name)!] : []);
  const where = obj(player.location);
  const battle = obj(where.battle);
  const status = obj(source.status);
  const time = obj(player.playTime);
  const frame: Frame = {
    party, bench, missed,
    ...(typeof player.badges === "number" && { badges: player.badges }),
    ...(typeof time.h === "number" && typeof time.m === "number" && { time: time.h + ":" + String(time.m).padStart(2, "0") }),
    location: text(where.name), opponent: text(battle.name),
    wipe: status.state === "failed" && ["blackout", "wipe"].includes(String(status.reason)),
  };
  return { frame, run: runId, player: slot, label: text(player.name) ?? slot, offline: player.live === false };
}

function pokelinkMon(p: Json) {
  const key = keyOf(p.pid);
  const moves = [1, 2, 3, 4].flatMap((i) => text(obj(p["move" + i]).name) ?? []);
  const hp = obj(p.hp);
  return mon({
    key, species: text(p.speciesName), name: text(p.nickname), level: p.level as number, hp: hp.current as number, maxHp: hp.max as number,
    shiny: yes(p.isShiny), dead: yes(p.dead), area: text(p.locationMet), moves, item: text(obj(p.heldItem).name),
  });
}

// PokéLink sends one full player list, followed by partial slot updates. Keep
// exactly one user and reset the state on a new list, including on reconnect.
export function pokelink(run: RunGame, settings: LinkSettings) {
  let username = settings.player;
  let trainer: Json = {};
  let identity = "";
  const slots = new Map<number, Json>();
  const losses = new Map<string, LiveMon>();
  function replace(party: unknown) {
    for (const { slotId, pokemon } of rows(party)) {
      const slot = Number(slotId);
      if (!Number.isInteger(slot) || slot < 1 || slot > 6) throw new ApiError("Invalid PokéLink slot.", 422);
      if (!pokemon || yes(obj(pokemon).isEgg)) slots.delete(slot);
      else slots.set(slot, obj(pokemon));
    }
  }
  return (event: string, payload: unknown): LiveInfo | undefined => {
    if (event === "client:players:list") {
      const players = rows(payload);
      if (!username && players.length > 1) throw new ApiError("Choose a PokéLink username for this multiplayer session.", 409);
      const p = username ? players.find((p) => p.username === username) : players[0];
      if (!p || !text(p.username)) throw new ApiError("Waiting for the selected PokéLink player.", 409);
      username = text(p.username);
      trainer = obj(p.trainer);
      identity = keyOf(p.id) ?? username!;
      slots.clear();
      replace(p.party);
    } else {
      const data = obj(payload);
      if (!username || data.username !== username) return;
      const update = obj(data.update);
      if (event === "client:party:updated") replace(update.party);
      else if (event === "player:trainer:updated") trainer = { ...trainer, ...obj(data.trainer ?? update.trainer ?? data.update) };
      else if (event === "client:badges:updated") trainer.badges = update.badges ?? data.badges;
      else if (event === "player:party:death") {
        const p = pokelinkMon(obj(data.pokemon));
        losses.set(p.key, { ...p, dead: true });
      } else if (event === "player:party:revive") {
        const key = keyOf(obj(data.pokemon).pid);
        if (key) losses.delete(key);
      } else return;
    }
    const game = obj(trainer.game);
    gameFits(run, game.generation, game.friendlyName);
    const party = [...slots.entries()].sort(([a], [b]) => a - b).map(([, row]) => {
      const m = pokelinkMon(row);
      return losses.has(m.key) ? { ...m, dead: true } : m;
    });
    const bench = [...losses.values()].filter((m) => !party.some((p) => p.key === m.key));
    const badges = Array.isArray(trainer.badges)
      ? trainer.badges.flatMap((badge, i) => yes(obj(badge).value ?? badge) ? [i + 1] : [])
      : typeof trainer.badges === "number" ? trainer.badges : undefined;
    return { frame: { party, bench, badges }, player: username!, label: username!, run: identity };
  };
}
