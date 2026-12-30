import { memoryLayout } from "../rom/layout.mjs";
import { ApiError } from "../api-input.ts";

export const portDefault = 47391;
export const compatible = ["red", "blue", "yellow", "gold", "silver", "crystal", "ruby", "sapphire", "emerald", "firered", "leafgreen"] as const;
export type Supported = typeof compatible[number];

export function createScript(origin: string, port = portDefault, layout?: unknown, adapter?: "radical-red-4.1") {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^https?:\/\/[a-z0-9.-]+(:\d+)?$/.test(origin))
    throw new ApiError("Choose a local port from 1024 to 65535.", 422);
  const token = crypto.randomUUID().replaceAll("-", "");
  // Only the issuing site, fresh token, validated port and preselected reader.
  const red = adapter === "radical-red-4.1" && layout === undefined;
  const reader = red ? radicalRed : layout === undefined ? cartridges : memoryReader(layout);
  const script = String.raw`-- Nuzlocke Generator v2 · mGBA local party reader
-- Keep this script private. Only load it in mGBA on your own computer.
-- It never writes to the game, saves, files or emulator controls.
local origin = "${origin}"
local token = "${token}"
local port = ${port}

local function hex(bytes)
  return (bytes:gsub(".", function(c) return string.format("%02x", string.byte(c)) end))
end

${reader}

local server, err = socket.bind("127.0.0.1", port)
if not server then console:error("Nuzlocke · port in use. Close the previous reader or choose another port."); return end
local ok
ok, err = server:listen(4)
if not ok then server:close(); console:error("Nuzlocke · could not listen on the selected port."); return end
local clients = {}
local frame = 0
local closed = false
local function close(client)
  if not clients[client] then return end
  clients[client] = nil
  client:close()
  closed = true
end
local function respond(client, status, body)
  local headers = {
    "HTTP/1.1 " .. status,
    "Access-Control-Allow-Origin: " .. origin,
    "Access-Control-Allow-Methods: GET, OPTIONS",
    "Access-Control-Allow-Headers: Authorization, Cache-Control",
    "Access-Control-Allow-Private-Network: true",
    "Access-Control-Max-Age: 300",
    "Cache-Control: no-store",
    "Connection: close",
    "Content-Type: application/json",
    "Content-Length: " .. #body,
    "", body
  }
  client:send(table.concat(headers, "\r\n"))
  close(client)
end
local function read(client)
  local state = clients[client]
  if not state then return end
  local part, err = client:receive(4096)
  if not part and err == socket.ERRORS.AGAIN then return end
  if not part or #state.text + #part > 8192 then close(client); return end
  state.text = state.text .. part
  if not state.text:find("\r\n\r\n", 1, true) then return end
  local request = state.text:lower()
  local verb = request:match("^(%a+) /v1/party http/1%.[01]\r\n")
  local function header(key) return request:match("\r\n" .. key .. ":[ \t]*([^\r\n]+)\r\n") end
  if not verb or header("host") ~= "127.0.0.1:" .. port or header("origin") ~= origin then
    respond(client, "403 Forbidden", "{}"); return
  end
  if verb == "options" then respond(client, "204 No Content", ""); return end
  if verb ~= "get" or header("authorization") ~= "bearer " .. token then
    respond(client, "403 Forbidden", "{}"); return
  end
  local success, data = pcall(snapshot)
  if not success or not data then respond(client, "503 Waiting", "{}"); return end
  respond(client, "200 OK", data)
end
server:add("received", function()
  -- Release closed sockets before reusing their file descriptors (mGBA 0.10.5).
  if closed and collectgarbage then collectgarbage("collect"); closed = false end
  local client = server:accept()
  if not client then return end
  local n = 0
  for _ in pairs(clients) do n = n + 1 end
  if n >= 6 then client:close(); closed = true; return end
  clients[client] = { text = "", expires = frame + 180 }
  client:add("received", function() read(client) end)
  client:add("error", function() close(client) end)
end)
callbacks:add("frame", function()
  frame = frame + 1
  for client, state in pairs(clients) do if frame > state.expires then close(client) end end
end)
console:log("Nuzlocke · ready on 127.0.0.1:" .. port .. " for " .. origin)
console:log("Private pairing code: " .. token)
`;
  const fileName = red ? "nuzlocke-radical-red-41.lua" : layout === undefined ? "nuzlocke-mgba.lua" : "nuzlocke-layout.lua";
  return { fileName, script, token, port };
}

function memoryReader(profile: unknown) {
  const { source, address, code, bytes } = memoryLayout(profile);
  // Only these four constrained values enter Lua. No user names, ID tables
  // or game definitions. No selection of addresses from a request.
  return String.raw`-- One read-only GBA ${source.toUpperCase()} window. All offsets are relative to its start.
local function snapshot()
  if not emu or emu:getGameCode() ~= "AGB-${code}" then return nil end
  local bytes = emu:readRange(0x${address.toString(16).padStart(8, "0")}, ${bytes})
  if not bytes or #bytes ~= ${bytes} then return nil end
  return string.format('{"source":"${source}","code":"${code}","address":${address},"data":"%s"}', hex(bytes))
end`;
}

// English Radical Red 4.1. The two table pointers identify the published
// layout much more narrowly than the cartridge code shared by FireRed hacks.
// No ROM bytes, enemy team, PC, save block or badges leave the emulator.
const radicalRed = String.raw`-- Radical Red 4.1 · party only
local function snapshot()
  if not emu or (emu:getGameCode() or ""):sub(1, 4) ~= "AGB-" then return nil end
  if emu:read32(0x080da23c) ~= 0x09148bf0 or emu:read32(0x09148930) ~= 0x02029318 then return nil end
  local count = emu:read8(0x02024029)
  if count < 1 or count > 6 then return nil end
  local block = emu:read32(0x0300500c)
  if block < 0x02000000 or block > 0x0203f000 or block % 4 ~= 0 then return nil end
  local trainer = emu:read16(block + 10)
  local party = emu:readRange(0x02024284, 100 * count)
  return string.format('{"game":"radical-red-4.1","count":%d,"data":"%s","trainerId":%d}', count, hex(party), trainer)
end`;

const cartridges = String.raw`-- English cartridges. Party count, start of party, and badge flags.
-- Sources and supported versions are listed in docs/tracking.md.
local games = {
  AXVE = {"ruby",     0x03004350, 0x03004360, 0x02025734, 0x1320, 7},
  AXPE = {"sapphire", 0x03004350, 0x03004360, 0x02025734, 0x1320, 7},
  BPEE = {"emerald",  0x020244e9, 0x020244ec, 0x03005d8c, 0x137c, 7},
  BPRE = {"firered",  0x02024029, 0x02024284, 0x03005008, 0x0fe4, 0},
  BPGE = {"leafgreen",0x02024029, 0x02024284, 0x03005008, 0x0fe4, 0},
  AAUE = {"gold",    0xda22, 428, 0xd57c, nil, 0xd1a1},
  AAXE = {"silver",  0xda22, 428, 0xd57c, nil, 0xd1a1},
  BYTE = {"crystal", 0xdcd7, 428, 0xd857, nil, 0xd47b},
  ["9f7fdd53"] = {"red",    0xd163, 404, 0xd356, nil, 0xd359},
  ["d6da8a1a"] = {"blue",   0xd163, 404, 0xd356, nil, 0xd359},
  ["7d527d62"] = {"yellow", 0xd162, 404, 0xd355, nil, 0xd358},
}

local function snapshot()
  if not emu then return nil end
  local code = (emu:getGameCode() or ""):sub(-4)
  local layout = games[code]
  if not layout then layout = games[hex(emu:checksum(C.CHECKSUM.CRC32))] end
  if not layout then return nil end
  if layout[3] == 428 then
    local bank = emu:read8(0xff70)
    if bank ~= 255 and bank % 8 > 1 then return nil end
  end
  local count = emu:read8(layout[2])
  if count < 1 or count > 6 then return nil end
  local bytes, badges, trainer
  if layout[5] then
    local block = layout[4]
    local second = 0x02024ea4
    if block >= 0x03000000 then
      second = emu:read32(block + 4)
      block = emu:read32(block)
    end
    if block < 0x02000000 or block > 0x0203e000 or second < 0x02000000 or second > 0x0203f000 then return nil end
    trainer = emu:read16(second + 10)
    badges = math.floor(emu:read16(block + layout[5]) / (2 ^ layout[6])) % 256
    bytes = emu:readRange(layout[3], 100 * count)
  else
    -- Read through the names so an evolution or move can keep its original ID.
    trainer = emu:read8(layout[6]) * 256 + emu:read8(layout[6] + 1)
    bytes = emu:readRange(layout[2], layout[3])
    badges = emu:read8(layout[4])
    if layout[3] == 428 then badges = badges + 256 * emu:read8(layout[4] + 1) end
  end
  return string.format('{"game":"%s","count":%d,"data":"%s","badges":%d,"trainerId":%d}', layout[1], count, hex(bytes), badges, trainer)
end`;
