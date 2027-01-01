import { once } from "node:events";
import { createServer } from "node:net";
import { parseSave } from "../vendor/game-saves/index.mjs";
import { gameFile } from "./gym-save.mjs";

// Reuse party records in the existing save fixtures. These are layout tests,
// not claims that a game has been booted in an emulator.
const cartridges = {
  diamond: ["ADAE", 0x106fac, 0xd2ac], pearl: ["APAE", 0x106fac, 0xd2ac],
  platinum: ["CPUE", 0x101d2c, 0xd094],
  heartgold: ["IPKE", 0x11186c, 0xd088], soulsilver: ["IPGE", 0x11186c, 0xd088],
  black: ["IRBO", 0x2349b4], white: ["IRAO", 0x2349d4],
  "black-2": ["IREO", 0x21e3ec], "white-2": ["IRDO", 0x21e42c],
};
export const dsGames = Object.keys(cartridges);

export async function memory(game, source) {
  const [code, address, offset] = cartridges[game];
  const bytes = source ?? gameFile(offset ? "heartgold" : game.endsWith("-2") ? "black-2" : "black");
  const { activeBase = 0, detectedSaveFormat } = await parseSave(bytes);
  const file = bytes.subarray(activeBase);
  const ram = Buffer.alloc(0x400000);
  const party = offset ? 0x264000 + offset : address;
  const stride = offset ? 236 : 220;
  const where = offset ? (detectedSaveFormat === "Platinum" ? 0xa0 : 0x98) : 0x18e08;
  const trainer = party + (offset ? (game === "platinum" ? -0x28 : -0x24) : 0x60c);
  const at = offset ? (detectedSaveFormat === "Platinum" ? 0x78 : 0x74) : 0x19414;
  if (offset) ram.writeUInt32LE(0x02264000, address);
  ram.write(code, 0x3ffe0c);
  file.copy(ram, party - 8, where - 8, where + 6 * stride);
  file.copy(ram, trainer, at, at + 22);
  if (!offset) ram[party + (game.endsWith("-2") ? 0x82fc : 0x83fc)] = file[game.endsWith("-2") ? 0x21104 : 0x21204];
  const read = async (address, size) => ram.subarray(address - 0x02000000, address - 0x02000000 + size);
  return { ram, party, trainer, stride, read };
}

export function unovaBattle({ ram, party }, game = "black") {
  const globals = { black: 0x1f6398, white: 0x1f63b8, "black-2": 0x1dd87c, "white-2": 0x1dd8bc }[game];
  const main = 0x26976c, con = main + 0xc8, source = 0x26a22c, start = 0x26d6a4;
  const pointer = (at, to) => ram.writeUInt32LE(0x02000000 + to, at);
  pointer(globals, main);
  pointer(globals + 4, con);
  pointer(main, 0x25975c);
  pointer(con, main);
  pointer(con + 0x74, source);
  const count = ram[con + 0x1c] = ram[party - 4];
  ram.copy(ram, source, party - 8, party + count * 220);
  function swapLeads() {
    // White trainer battle. The source records move with the battlers.
    // The indices inside BattleMonCore continue to name field slots.
    ram.writeUInt32LE(1, 0x25975c);
    const a = ram.readUInt32LE(con + 4) - 0x02000000;
    const b = ram.readUInt32LE(con + 8) - 0x02000000;
    const first = source + 8;
    const original = Buffer.from(ram.subarray(first, first + 220));
    ram.copy(ram, first, first + 220, first + 440);
    original.copy(ram, first + 220);
    pointer(a, first + 220);
    pointer(b, first);
    pointer(con + 4, b);
    pointer(con + 8, a);
  }
  return { con, globals, swapLeads, add(i, { hp, maxHp, level }) {
    const at = start + i * 0x224;
    pointer(con + 4 + 4 * i, at);
    pointer(at, source + 8 + i * 220);
    ram[at + 0x19] = i;
    ram[at + 0x18] = level;
    ram.writeUInt16LE(maxHp, at + 0xe);
    ram.writeUInt16LE(hp, at + 0x10);
    return at;
  } };
}

// A loopback double for the small subset of the stub used by the reader.
// Split replies into packets and coalesce incoming acknowledgements.
export async function stub(t, ram) {
  const commands = [];
  const sockets = new Set();
  const server = createServer(socket => {
    sockets.add(socket);
    socket.setNoDelay(true);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let first = true, attached = false, buffer = "";
    socket.on("data", chunk => {
      buffer += chunk.toString("latin1");
      if (first && buffer.startsWith("+")) {
        socket.write("+");
        buffer = buffer.slice(1);
        first = false;
      }
      while (buffer) {
        if (buffer.startsWith("+")) { buffer = buffer.slice(1); continue; }
        const request = /^\$([^#]+)#[0-9a-f]{2}/.exec(buffer);
        if (!request) return;
        buffer = buffer.slice(request[0].length);
        commands.push(request[1]);
        // melonDS 1.1 enters a wait on attach. The initial continue carries
        // no address and has just an ACK, unlike memory reads.
        if (!attached) {
          if (request[0] !== "$c#63") return socket.destroy();
          attached = true;
          socket.write("+");
          continue;
        }
        const match = /^m([a-f0-9]+),([a-f0-9]+)$/.exec(request[1]);
        if (!match) return socket.destroy();
        const address = parseInt(match[1], 16) - 0x02000000;
        const hex = ram.subarray(address, address + parseInt(match[2], 16)).toString("hex");
        const sum = [...hex].reduce((sum, c) => (sum + c.charCodeAt(0)) & 255, 0);
        socket.write("$" + hex);
        setImmediate(() => socket.write("#" + sum.toString(16).padStart(2, "0")));
      }
    });
  }).listen(0, "127.0.0.1");
  const disconnect = () => { for (const socket of sockets) socket.destroy(); };
  t.after(() => { disconnect(); server.close(); });
  await once(server, "listening");
  return { commands, disconnect, port: server.address().port };
}
