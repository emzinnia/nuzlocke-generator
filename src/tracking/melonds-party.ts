import { dsPartyMember } from "../../vendor/game-saves/index.mjs";
import { ApiError, object } from "../api-input.ts";
import { games } from "../games.ts";
import { badgeNotes } from "../journey.ts";
import { moveList } from "../moves.ts";
import { stats } from "../profile.ts";
import { isLevel, searchKey } from "../utils/pokemon.ts";
import { convert } from "../v1-save.ts";
import { liveSummary, type Frame, type LiveMon } from "./frame.ts";
import { dsFormats, type DSGame } from "./melonds.ts";

function stable(condition: unknown): asserts condition {
  if (!condition) throw new ApiError("Waiting for a complete, stable DS party.", 422);
}
const number = (value: unknown, max: number): value is number =>
  Number.isInteger(value) && Number(value) >= 0 && Number(value) <= max;

function decode(data: unknown, count: number, game: DSGame, repeat?: unknown) {
  const stride = games[game].gen === 4 ? 236 : 220;
  function unpack(value: unknown) {
    stable(typeof value === "string" && value.length === 2 * count * stride && /^[\da-f]+$/i.test(value));
    return Uint8Array.from(value.match(/../g)!, hex => parseInt(hex, 16));
  }
  const bytes = unpack(data);
  const second = repeat === undefined ? undefined : unpack(repeat);
  const ids = new Set<number>();
  return Array.from({ length: count }, (_, i) => {
    const record = bytes.subarray(i * stride, (i + 1) * stride);
    const pid = new DataView(record.buffer, record.byteOffset).getUint32(0, true);
    stable(pid && !ids.has(pid));
    ids.add(pid);
    const other = second?.subarray(i * stride, (i + 1) * stride);
    // Never combine slots or repair bytes. Only use a complete record with
    // the same personality, flags and stored checksum as the first read.
    if (other) stable(record.subarray(0, 8).every((byte, n) => byte === other[n]));
    const mon = dsPartyMember(record, dsFormats[game]) ?? (other && dsPartyMember(other, dsFormats[game]));
    stable(mon && mon.id === pid.toString(16) && typeof mon.species === "string" && !/^Species \d+$/.test(mon.species));
    const { currentHp, maxHp } = (mon.extraData as { stats?: Record<string, unknown> })?.stats ?? {};
    stable(mon.egg || (isLevel(mon.level) && mon.level <= 100 && number(maxHp, 999) && maxHp && number(currentHp, maxHp)));
    return { mon, pid, hp: Number(currentHp), maxHp: Number(maxHp) };
  });
}

type Row = ReturnType<typeof decode>[number];

// A level can rise before the field party is written back. Preserve the
// field moves and held item until the end of the battle.
function followLevel(field: Row, raised: Row) {
  const { mon, maxHp, pid } = raised;
  stable(pid === field.pid && mon.species === field.mon.species && !mon.egg && !field.mon.egg);
  stable(isLevel(mon.level) && isLevel(field.mon.level) && mon.level > field.mon.level && maxHp >= field.maxHp);
  const { stats, evs, exp } = mon.extraData as Record<string, unknown>;
  field.mon.level = mon.level;
  field.mon.extraData = { ...field.mon.extraData as object, stats, evs, exp };
  field.maxHp = maxHp;
}

export function decodeMelonDS(input: unknown) {
  object(input, ["game", "count", "data", "trainerId", "badges", "time", "battle", "repeat", "battleRepeat"]);
  const { count, data, trainerId, badges, time, battle, repeat, battleRepeat } = input;
  const game = input.game as DSGame;
  stable(typeof game === "string" && Object.hasOwn(dsFormats, game));
  const size = dsFormats[game] === "HGSS" ? 16 : 8;
  stable(number(count, 6) && count > 0 && number(trainerId, 65535) && number(badges, (1 << size) - 1));
  stable(typeof time === "string" && /^\d{1,5}:[0-5]\d:[0-5]\d$/.test(time));

  stable((repeat === undefined && battleRepeat === undefined) || games[game].gen === 4);
  stable(battleRepeat === undefined || battle !== undefined);
  const rows = decode(data, count, game, repeat);
  if (battle !== undefined) {
    if (games[game].gen === 4) {
      const copy = decode(battle, count, game, battleRepeat);
      copy.forEach(({ mon, pid, hp, maxHp }, i) => {
        const field = rows[i];
        stable(pid === field.pid && mon.species === field.mon.species && mon.egg === field.mon.egg);
        if (mon.egg) return;
        if (Number(mon.level) > Number(field.mon.level)) followLevel(field, copy[i]);
        if (maxHp === field.maxHp && mon.level === field.mon.level) field.hp = hp;
      });
    } else {
      stable(Array.isArray(battle) && battle.length === count);
      rows.forEach((field, i) => {
        const live = battle[i];
        object(live, ["pid", "hp", "maxHp", "level", "record"]);
        stable(live.pid === field.pid);
        if (live.record !== undefined) {
          const [copy] = decode(live.record, 1, game);
          stable(copy.pid === field.pid && copy.mon.species === field.mon.species && copy.mon.egg === field.mon.egg);
          if (!field.mon.egg && live.level !== field.mon.level) followLevel(field, copy);
        }
        if (field.mon.egg) return;
        stable(live.maxHp === field.maxHp && live.level === field.mon.level && number(live.hp, field.maxHp));
        field.hp = live.hp;
      });
    }
  }

  // Use the same names, forms, move spellings and hidden stats as a .sav import.
  if (rows.every(({ mon }) => mon.egg)) throw new ApiError("Waiting for a party with a hatched Pokémon.", 422);
  const pokemon = rows.map(({ mon }, position) => ({
    ...mon, position, types: undefined,
    nickname: searchKey(String(mon.nickname)) === searchKey(String(mon.species)) &&
      mon.nickname === String(mon.nickname).toUpperCase() ? mon.species : mon.nickname,
  }));
  const result = convert({
    game: { name: games[game].name }, trainer: {}, pokemon, box: [{ name: "Team", position: 0 }],
  }, badgeNotes.game);
  const members = result.change.copy!.members;
  stable(members.length === rows.length);
  const party = members.map((m, i): LiveMon => {
    const { mon, pid, hp, maxHp } = rows[i];
    const d = m.details ?? {};
    stable(m.slot && m.species && m.level === mon.level && Number(d["HP Stat"]) === maxHp);
    stable(stats.every(s => {
      const value = Number(d[`${s} Stat`]);
      return value > 0 && value <= 999;
    }));
    return {
      key: pid.toString(16), species: m.species, level: m.level, name: m.name,
      egg: !!mon.egg, ...(!mon.egg && { hp, maxHp }),
      moves: moveList(d), summary: liveSummary(d),
      ...(d.form && { form: d.form }), ...(d.item && { item: d.item }), ...(d.shiny && { shiny: true }),
      ...(d.met && { area: d.met }), ...(d.metLevel && { metLevel: Number(d.metLevel) }),
    };
  });
  // Platinum earns the Relic Badge third but uses the original Sinnoh flag positions.
  const order = game === "platinum" ? [1, 2, 5, 3, 4, 6, 7, 8] : Array.from({ length: size }, (_, i) => i + 1);
  const positions = order.flatMap((flag, i) => badges & (1 << (flag - 1)) ? [i + 1] : []);
  const frame: Frame = { game, party, time, badges: positions };
  return { frame, player: String(trainerId).padStart(5, "0"), battle: battle !== undefined };
}
