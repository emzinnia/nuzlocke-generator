// Downloaded as one private Node.js module with the pairing settings appended.
// No game files, emulator controls, or general-purpose memory requests are exposed.
import { createServer } from "node:http";
import { createConnection } from "node:net";

const host = "127.0.0.1";

// English cartridge codes and party locations. See docs/tracking.md for sources.
// Gen IV locates the current field save through a pointer. Gen V uses fixed RAM.
const layouts = {
  ADAE: ["diamond", 0x02106fac, 0xd2ac], APAE: ["pearl", 0x02106fac, 0xd2ac],
  CPUE: ["platinum", 0x02101d2c, 0xd094],
  IPKE: ["heartgold", 0x0211186c, 0xd088], IPGE: ["soulsilver", 0x0211186c, 0xd088],
  IRBO: ["black", 0x022349b4], IRAO: ["white", 0x022349d4],
  IREO: ["black-2", 0x0221e3ec], IRDO: ["white-2", 0x0221e42c],
};

function check(ok) {
  if (!ok) throw Error("Waiting for a stable party");
}

// melonDS 1.1 pauses the ARM9 on attach, even with "Break on startup"
// disabled. Release that pause once at the current PC, then only read.
function checksum(text) {
  let sum = 0;
  for (let i = 0; i < text.length; i++) sum += text.charCodeAt(i);
  return (sum & 255).toString(16).padStart(2, "0");
}

function arm9(port) {
  const socket = createConnection({ host, port });
  socket.setNoDelay(true);
  let pending;
  let buffer = "";
  function close() {
    socket.destroy();
    if (pending) {
      clearTimeout(pending.timer);
      pending.reject(Error("Check the melonDS ARM9 port and resume play"));
      pending = undefined;
    }
  }
  socket.on("error", close);
  socket.on("close", close);
  socket.on("data", chunk => {
    if (!pending) return close();
    buffer += chunk.toString("latin1");
    if (!pending.size) {
      if (buffer !== "+") return close();
    } else {
      // Some stubs also acknowledge the incoming request.
      if (buffer.startsWith("+")) buffer = buffer.slice(1);
      if (buffer.length > pending.size * 2 + 4 || (buffer && buffer[0] !== "$")) return close();
      const end = buffer.indexOf("#");
      if (end < 0 || buffer.length < end + 3) return;
      const hex = buffer.slice(1, end);
      if (hex.length !== pending.size * 2 || !/^[0-9a-f]+$/i.test(hex) ||
          checksum(hex) !== buffer.slice(end + 1).toLowerCase()) return close();
      socket.write("+");
    }
    clearTimeout(pending.timer);
    pending.resolve(Buffer.from(buffer.slice(1, -3), "hex"));
    pending = undefined;
    buffer = "";
  });
  function request(size, packet) {
    check(!socket.destroyed && !pending);
    return new Promise((resolve, reject) => {
      pending = { resolve, reject, size, timer: setTimeout(close, 1800) };
      socket.write(packet);
    });
  }
  let paired = false;
  async function read(address, size) {
    check(Number.isInteger(address) && address >= 0x02000000 && address + size <= 0x02400000);
    check(Number.isInteger(size) && size > 0 && size <= 512);
    if (!paired) {
      await request(0, "+");
      await request(0, "$c#63"); // continue without an address, acknowledged with '+'
      paired = true;
    }
    const body = "m" + address.toString(16) + "," + size.toString(16);
    return request(size, "$" + body + "#" + checksum(body));
  }
  return { read, close, get closed() { return socket.destroyed; } };
}

const pointer = address => !(address % 4) && address >= 0x02000000 && address <= 0x023ff000;

async function records(read, start, count, stride) {
  const parts = [], second = [];
  for (let i = 0; i < count; i += 2) {
    const at = start + i * stride;
    const length = Math.min(2, count - i) * stride;
    parts.push(await read(at, length));
    // A Gen IV record may be mid-update every other frame. Give the
    // browser's save decoder another chance to find a complete copy.
    if (stride === 236) second.push(await read(at, length));
  }
  const bytes = Buffer.concat(parts);
  const another = second.length ? Buffer.concat(second) : undefined;
  return { bytes, repeat: another && !another.equals(bytes) ? another.toString("hex") : undefined };
}

// In a fight, the party in field memory can still have its pre-battle HP.
// Read only the player's party and require it to match the field slots.
// Unsupported formats and battle facilities fall back to the field party.
async function battleParty(read, code, header, party, count) {
  const address = {
    CPUE: 0x021bf680, IPKE: 0x021d1110, IPGE: 0x021d1110,
    IRBO: 0x021f6398, IRAO: 0x021f63b8, IREO: 0x021dd87c, IRDO: 0x021dd8bc,
  }[code];
  if (!address) return;
  const globals = await read(address, 8);
  const main = globals.readUInt32LE();
  if (!pointer(main)) return;
  if (party.length === 236 * count) {
    const system = await read(main + 0x2c, 0x40);
    if (system.readUInt32LE() > 1 || system.readUInt32LE(0x18) !== 2) return;
    const own = system.readUInt32LE(0x3c);
    if (!pointer(own) || !(await read(own, 8)).equals(header)) return;
    const { bytes: copy, repeat } = await records(read, own + 8, count, 236);
    for (let i = 0; i < count; i++)
      if (party.readUInt32LE(i * 236) !== copy.readUInt32LE(i * 236)) return;
    return { battle: copy.toString("hex"), ...(repeat && { battleRepeat: repeat }) };
  }

  // Gen V keeps the live HP in BattleMonCore. Its PartyPkm pointer links it
  // to the original personality, even when the active battler changes.
  const con = globals.readUInt32LE(4);
  if (!pointer(con) || con !== main + 0xc8) return;
  const setup = (await read(main, 4)).readUInt32LE();
  if (!pointer(setup)) return;
  const mode = await read(setup, 8);
  if (mode.readUInt32LE() > 1 || mode.readUInt32LE(4) !== 0) return;
  const team = await read(con, 0x78);
  if (team.readUInt32LE() !== main || team[0x1c] !== count) return;
  const own = team.readUInt32LE(0x74);
  if (!pointer(own) || !(await read(own, 8)).equals(header)) return;
  const { bytes: source } = await records(read, own + 8, count, 220);
  const hp = [];
  const seen = new Set();
  for (let i = 0; i < count; i++) {
    const at = team.readUInt32LE(4 + i * 4);
    if (!pointer(at)) return;
    const core = await read(at, 28);
    // A switch can reorder both lists. The core retains its original
    // field index, but its source can move inside the player's battle party.
    const index = core[0x19];
    const slot = core.readUInt32LE();
    const offset = slot - (own + 8);
    if (index >= count || hp[index] || offset < 0 || offset >= count * 220 || offset % 220 || seen.has(slot)) return;
    seen.add(slot);
    const record = source.subarray(offset, offset + 220);
    const pid = record.readUInt32LE();
    if (pid !== party.readUInt32LE(index * 220)) return;
    const changed = !record.equals(party.subarray(index * 220, (index + 1) * 220));
    hp[index] = {
      pid, level: core[0x18], maxHp: core.readUInt16LE(0xe), hp: core.readUInt16LE(0x10),
      ...(changed && { record: record.toString("hex") }),
    };
  }
  return { battle: hp };
}

export async function readParty(read) {
  const code = (await read(0x023ffe0c, 4)).toString("latin1");
  if (!Object.hasOwn(layouts, code)) return { waiting: "game" };
  const [game, address, offset] = layouts[code];
  const fourth = !!offset;
  const johto = code === "IPKE" || code === "IPGE";
  const party = fourth ? (await read(address, 4)).readUInt32LE() + offset : address;
  if (party % 4 || party < 0x02000040 || party > 0x023ff000) return { waiting: "party" };
  const header = await read(party - 8, 8);
  const count = header.readUInt32LE(4);
  if (header.readUInt32LE() !== 6 || count < 1 || count > 6) return { waiting: "party" };
  const stride = fourth ? 236 : 220;
  const trainer = party + (fourth ? (game === "platinum" ? -0x28 : -0x24) : 0x60c);
  const trainerId = (await read(trainer, 2)).readUInt16LE();
  let badges = (await read(fourth ? trainer + 10 : party + (game.endsWith("-2") ? 0x82fc : 0x83fc), 1))[0];
  if (johto) badges |= (await read(trainer + 15, 1))[0] << 8;
  let clock = await read(trainer + (fourth ? 18 : 16), fourth ? 4 : 8);
  if (!fourth) {
    // Gen V only copies the live clock back to the trainer block on save.
    // Both PlayTime structures carry the same packed date of the last save.
    const at = (await read(party + (game.endsWith("-2") ? 0x1d234 : 0x1b4f0), 4)).readUInt32LE();
    if (pointer(at)) {
      const current = await read(at, 8);
      if (current.readUInt32LE(4) === clock.readUInt32LE(4) && current.readUInt16LE() <= 999) clock = current;
    }
  }
  if (clock[2] > 59 || clock[3] > 59) return { waiting: "party" };
  const time = [clock.readUInt16LE(), clock[2], clock[3]].map((v, i) => i ? String(v).padStart(2, "0") : v).join(":");
  const { bytes, repeat } = await records(read, party, count, stride);
  const battle = await battleParty(read, code, header, bytes, count);
  if (!(await read(party - 8, 8)).equals(header)) return { waiting: "party" };
  return { game, count, trainerId, badges, time, data: bytes.toString("hex"), ...(repeat && { repeat }), ...battle };
}

export function bridge({ port, arm9Port, origin, token }) {
  let client, inFlight;
  async function sample() {
    if (!client || client.closed) client = arm9(arm9Port);
    try { return await readParty(client.read); }
    catch {
      client.close();
      return { waiting: "emulator" };
    }
  }
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    const finish = (status, payload) => {
      const body = payload ? JSON.stringify(payload) : "";
      res.writeHead(status, {
        "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body),
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      });
      res.end(body);
    };
    if (req.headers.host !== host + ":" + port || req.headers.origin !== origin || req.url !== "/v1/party")
      return finish(403);
    res.setHeader("Access-Control-Allow-Origin", origin);
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Headers", "Authorization");
      res.setHeader("Access-Control-Allow-Methods", "GET");
      res.setHeader("Access-Control-Allow-Private-Network", "true");
      return finish(204);
    }
    if (req.method !== "GET" || req.headers.authorization !== "Bearer " + token) return finish(403);
    // Two polling tabs must not interleave requests on the same debugger socket.
    inFlight ??= sample().finally(() => { inFlight = undefined; });
    const result = await inFlight;
    finish(result.waiting ? 503 : 200, result);
  });
  server.on("close", () => client?.close());
  return server.listen(port, host);
}

export function start(settings) {
  const server = bridge(settings);
  server.on("error", () => {
    console.error("Can’t start the reader. Close the previous one or choose another local port.");
    process.exitCode = 1;
  });
  server.on("listening", () => {
    console.log("Nuzlocke Generator · melonDS · " + settings.origin);
    console.log("Local port " + settings.port + " · ARM9 port " + settings.arm9Port);
    console.log("Pairing code (private) " + settings.token);
    console.log("Leave this window open. Press Ctrl+C to stop the reader, then turn off the GDB stub in melonDS.");
  });
}
