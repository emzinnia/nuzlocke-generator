import { ApiError, object } from "../api-input.ts";
import { games, type Game } from "../games.ts";
import { radicalParty } from "../rom/cfru.ts";
import { openGameSave } from "../game-save.ts";
import { moveList } from "../moves.ts";
import type { Frame, LiveMon } from "./frame.ts";
import { compatible, type Supported } from "./mgba-script.ts";

const kanto3 = (game: Game) => game === "firered" || game === "leafgreen";

// Give the existing cartridge reader an in-memory copy containing just the party.
// Only the count, occupied party data and game layout matter. No file is created.
function partySave(game: Supported, count: number, data: Uint8Array) {
  const gen = games[game].gen;
  if (gen < 3) {
    const bytes = new Uint8Array(0x8000);
    bytes.set(data, gen === 1 ? 0x2f2c : game === "crystal" ? 0x2865 : 0x288a);
    return bytes;
  }
  const bytes = new Uint8Array(0x20000);
  const view = new DataView(bytes.buffer);
  const team = kanto3(game) ? 0x1034 : 0x1234;
  bytes[team] = count;
  bytes.set(data, team + 4);
  for (let n = 0; n < 14; n++) {
    const start = n * 4096;
    const footer = start + 0xff4;
    let sum = 0;
    if (n === 1) for (let i = 0; i < 3968; i += 4) sum = (sum + view.getUint32(start + i, true)) >>> 0;
    view.setUint16(footer, n, true);
    view.setUint16(footer + 2, (sum & 65535) + (sum >>> 16), true);
    view.setUint32(footer + 4, 0x08012025, true);
    view.setUint32(footer + 8, 1, true);
  }
  return bytes;
}
export function decodeRadicalParty(input: unknown, game: Game) {
  object(input, ["game", "count", "data", "trainerId", "badges"]);
  const { count, data, trainerId } = input;
  if (input.game !== "radical-red-4.1")
    throw new ApiError("Load the Radical Red 4.1 script for this run.", 409);
  if (Object.hasOwn(input, "badges") || typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > 6 ||
      typeof data !== "string" || data.length !== count * 200 || !/^[0-9a-f]+$/i.test(data) ||
      typeof trainerId !== "number" || !Number.isInteger(trainerId) || trainerId < 0 || trainerId > 65535)
    throw new ApiError("Waiting for a complete Radical Red party.", 422);
  let rows;
  try { rows = radicalParty(Uint8Array.from(data.match(/../g)!, x => parseInt(x, 16))); }
  catch (e) { throw new ApiError(e instanceof Error ? e.message : "Check the game and version.", 422); }
  if (!rows.length) throw new ApiError("Waiting for a party with a hatched Pokémon.", 422);
  const party: LiveMon[] = rows.map(m => {
    const { currentHp: hp, maxHp } = m.extraData.stats!;
    const name = m.nickname.toUpperCase() === m.species.toUpperCase() ? m.species : m.nickname;
    return {
      key: m.id, species: m.species, level: m.level, hp, maxHp,
      ...(name && { name }), ...(m.forme && { form: String(m.forme) }), ...(m.item && { item: m.item }),
      ...(m.shiny && { shiny: true }), ...(m.moves.length && { moves: m.moves }),
      ...(m.met && { area: m.met }), ...(m.metLevel && { metLevel: m.metLevel }),
    };
  });
  return { frame: { game, party } as Frame, trainerId: String(trainerId).padStart(5, "0") };
}

export type PartyPacket = { game: Supported; count: number; data: string; badges: number; trainerId: number };
export async function decodeParty(packet: unknown) {
  object(packet, ["game", "count", "data", "badges", "trainerId"]);
  const { game, count, data, badges, trainerId } = packet as PartyPacket;
  if (!compatible.includes(game) || !Number.isInteger(count) || count < 1 || count > 6)
    throw new ApiError("Waiting for a supported game with a party.", 422);
  const gen = games[game].gen;
  const size = gen === 1 ? 404 : gen === 2 ? 428 : count * 100;
  if (typeof data !== "string" || data.length !== size * 2 || !/^[0-9a-f]+$/i.test(data) ||
    !Number.isInteger(badges) || badges < 0 || badges > (gen === 2 ? 65535 : 255) ||
    !Number.isInteger(trainerId) || trainerId < 0 || trainerId > 65535)
    throw new ApiError("The game sent an incomplete party. Wait for play to resume.", 422);
  const bytes = Uint8Array.from(data.match(/../g)!, (x) => parseInt(x, 16));
  if (gen < 3 && count !== bytes[0]) throw new ApiError("Waiting for stable party data.", 422);
  const save = await openGameSave(partySave(game, count, bytes), { game });
  const { signals, change } = save.observe();
  const original = change.copy!.members;
  if (signals.length !== count || original.length !== count || original.some((m) => !m.slot))
    throw new ApiError("Waiting for stable party data.", 422);
  const party: LiveMon[] = original.flatMap((m, i) => {
    if (m.details?.egg) return [];
    const { hp, maxHp } = signals[i];
    if (hp === undefined || !maxHp) throw new ApiError("Waiting for party HP.", 422);
    const start = (gen === 3 ? i * 100 : 8 + i * (gen === 1 ? 44 : 48)) * 2;
    const at = (pos: number, length: number) => data.slice(start + pos * 2, start + (pos + length) * 2).toLowerCase();
    const key = gen === 3 ? at(0, 8) : gen === 1 ? at(12, 2) + at(27, 2) : at(6, 2) + at(21, 2);
    const d = m.details ?? {};
    return [{
      key, species: m.species!, name: m.name, level: m.level, hp, maxHp, moves: moveList(d),
      ...(d.item && { item: d.item }), ...(d.shiny && { shiny: true }),
      ...(d.met && { area: d.met }), ...(d.metLevel && { metLevel: Number(d.metLevel) }),
    }];
  });
  const positions = Array.from({ length: gen === 2 ? 16 : 8 }, (_, i) => i + 1);
  const frame: Frame = { game, party, badges: positions.filter((n) => badges & (1 << (n - 1))) };
  if (!party.length) throw new ApiError("Waiting for a party with a hatched Pokémon.", 422);
  return { frame, trainerId: String(trainerId).padStart(5, "0") };
}
