// Standalone ES module. Works with Node 24 or same-origin browser fetch.
const runs = "/runs";
const run = runs + "/:id";
const paths = {
  info: "/", docs: "/docs", client: "/client.js", catalog: "/catalog", typeChart: "/type-chart",
  randomize: "/randomize",
  list: runs, create: runs, importRun: "/import", previewRun: "/import/preview", readV1: "/import/v1", readGameSave: "/import/game", get: run,
  stream: run + "/stream", controlStream: run + "/stream",
  exportRun: run + "/export", history: run + "/history",
  learnedMoves: run + "/learned-moves",
  romHack: run + "/rom-hack", gameProfile: run + "/game-profile", previewGameProfile: "/game-profile",
  compareAttempts: run + "/attempts",
  readTeamScreen: run + "/team-screen",
  catchAbilities: run + "/catch-abilities",
  catchMoves: run + "/catch-moves",
  runTypeChart: run + "/type-chart",
  randomizerReader: "/randomizer-reader.js", romReader: "/rom-reader.js", layoutReader: "/layout-reader.js",
  gameDefinition: run + "/game-definition", previewGameDefinition: "/game-definitions/preview",
  guide: run + "/guide", journal: run + "/journal", roster: run + "/roster", spreadsheet: run + "/spreadsheet",
  areas: run + "/areas", checkpoints: run + "/checkpoints", customTypes: run + "/custom-types", stats: run + "/stats", runReport: run + "/run-report", search: run + "/search", csv: run + "/csv", writeV1: run + "/v1", writeTeam: run + "/showdown", readTeam: run + "/showdown", types: run + "/types", analysis: run + "/analysis", command: run + "/commands",
  partner: run + "/partner", readSaveUpdate: run + "/save", readTrackedSave: run + "/track", readLive: run + "/live",
  access: run + "/access", changeAccess: run + "/access",
};
const posts = new Set(["compareAttempts", "readTeamScreen", "previewGameDefinition", "create", "randomize", "importRun", "previewRun", "readV1", "readGameSave", "readSaveUpdate", "readTrackedSave", "readLive", "previewGameProfile", "controlStream", "analysis", "types", "readTeam", "command", "changeAccess"]);
export const routes = Object.freeze(Object.entries(paths).map(([name, path]) =>
  (posts.has(name) ? "POST " : "GET ") + path + (name === "history" ? "?after=0" : ""),
));

export class NuzlockeError extends Error {
  constructor(status, message, key) {
    super(message);
    this.name = "NuzlockeError";
    this.status = status;
    this.key = key;
  }
}
const saveQuery = ({ boxes, matches, ...options } = {}) =>
  "?" + new URLSearchParams({
    ...options, ...(boxes && { boxes: JSON.stringify(boxes) }),
    ...(matches !== undefined && { matches: JSON.stringify(matches) }),
  });
// On a hosted server, pass { key } with the owner key; it is sent as a bearer token.
export function createClient(base = "https://v2.nuzlocke-generator.localhost/api/v1", { key: ownerKey } = {}) {
  const auth = ownerKey ? { Authorization: "Bearer " + ownerKey } : {};
  const root = base.replace(/\/$/, "");
  function path(template, id) {
    if (id !== "red" && !/^[a-f0-9-]{36}$/.test(id)) throw new TypeError("Invalid run ID.");
    return template.replace(":id", id);
  }
  async function request(route, input, key) {
    const options = { headers: { ...auth } };
    if (input !== undefined) {
      const binary = input instanceof Uint8Array;
      options.method = "POST";
      options.headers = {
        ...auth,
        "Content-Type": binary ? "application/octet-stream" : "application/json",
      };
      if (key) options.headers["Idempotency-Key"] = key;
      options.body = binary ? input : JSON.stringify(input);
    }
    // The route index calls the root "/", but the hosted rewrite matches /api/v1 exactly.
    const response = await fetch(route === "/" ? root : root + route, options);
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new NuzlockeError(response.status, body.error ?? response.statusText, key);
    }
    if (/^text\/(csv|javascript)\b/.test(response.headers.get("content-type"))) return response.text();
    return response.headers.get("content-type")?.startsWith("application/octet-stream")
      ? new Uint8Array(await response.arrayBuffer())
      : response.json();
  }
  return {
    info: () => request(paths.info),
    catalog: () => request(paths.catalog),
    randomizerReader: () => request(paths.randomizerReader),
    romReader: () => request(paths.romReader),
    layoutReader: () => request(paths.layoutReader),
    // What each type does to each other type.
    typeChart: ({ gen = 9, game } = {}) => request(paths.typeChart + (game === undefined ? "?gen=" + gen : "?game=" + encodeURIComponent(game))),
    list: () => request(paths.list),
    get: (id) => request(path(paths.get, id)),
    randomize: (options = {}) => request(paths.randomize, options),
    create: (options = {}, key = crypto.randomUUID()) => request(paths.create, options, key),
    // {action: "order", deathId, before} moves a standalone death before a journal entry, or to the end with null.
    // {action: "partySize", size, boxId?} moves any overflow to the named box in one edit.
    // Use {action: "event", event: {kind: "miss", step: "Route 1"}} for manual tracking.
    // Use {action: "bulk", members, values, destination?} or {action: "bulk", rows}
    // for a spreadsheet edit. {action: "removeMany", boxId} empties a box but keeps it.
    command: (run, input, key = crypto.randomUUID()) =>
      request(path(paths.command, run.id), { ...input, revision: run.revision }, key),
    history: (id, after = 0) => request(path(paths.history, id) + "?after=" + encodeURIComponent(after)),
    // Area steps can include trainers[{ name, team, fight? }] for Log fight.
    // On steps with in-game trades, trades[received] says what to give.
    previewGameDefinition: (definition) => request(paths.previewGameDefinition, definition),
    runTypeChart: (id) => request(path(paths.runTypeChart, id)),
    gameDefinition: (id) => request(path(paths.gameDefinition, id)),
    guide: (id) => request(path(paths.guide, id)),
    // The timeline's log: { markdown, entries }
    journal: (id) => request(path(paths.journal, id)),
    // A Soul Link partner: { run, pairs, prompts }
    partner: (id) => request(path(paths.partner, id)),
    access: (id) => request(path(paths.access, id)),
    // { action: "invite", role, label }, { action: "revoke", share },
    // { action: "link" } or { action: "join", secret }
    changeAccess: (id, input, key = crypto.randomUUID()) =>
      request(path(paths.changeAccess, id), input, key),
    learnedMoves: (id, options) => request(path(paths.learnedMoves, id) + "?" + new URLSearchParams(options)),
    catchAbilities: (id, options) => request(path(paths.catchAbilities, id) + "?" + new URLSearchParams(options)),
    catchMoves: (id, options) => request(path(paths.catchMoves, id) + "?" + new URLSearchParams(options)),
    roster: (id) => request(path(paths.roster, id)),
    spreadsheet: (id, options = {}) =>
      request(path(paths.spreadsheet, id) + "?" + new URLSearchParams(options)),
    stream: (id, preview = false) => request(path(paths.stream, id) + (preview ? "?preview=1" : "")),
    controlStream: (id, input, key = crypto.randomUUID()) =>
      request(path(paths.controlStream, id), input, key),
    // IDs of the Pokémon matching a search such as "type:water level>=20".
    search: (id, query) => request(path(paths.search, id) + "?q=" + encodeURIComponent(query)),
    // Encounter areas, trainers, trades (unless gifts is false) and what the run did in each.
    areas: (id, { gifts = true } = {}) => request(path(paths.areas, id) + "?gifts=" + gifts),
    // Badges and the run's own checkpoints.
    checkpoints: (id) => request(path(paths.checkpoints, id)),
    // The run's own types with their colors, and the moves it gives a type.
    customTypes: (id) => request(path(paths.customTypes, id)),
    // Average levels, causes of death, types and the run's own stats.
    stats: (id) => request(path(paths.stats, id)),
    runReport: (id) => request(path(paths.runReport, id)),
    compareAttempts: (id, others = []) => request(path(paths.compareAttempts, id), { others }),
    romHack: (id) => request(path(paths.romHack, id)),
    gameProfile: (id) => request(path(paths.gameProfile, id)),
    previewGameProfile: (profile) => request(paths.previewGameProfile, profile),
    csv: (id) => request(path(paths.csv, id)),
    // { text, notes }: nuzlocke.json for the original generator, and what it can't hold.
    writeV1: (id) => request(path(paths.writeV1, id)),
    // A team in Pokémon Showdown's text format. Reading one adds nothing.
    readTeam: (id, text) => request(path(paths.readTeam, id), { text }),
    writeTeam: async (id) => (await request(path(paths.writeTeam, id))).text,
    // Type matchups for the party, or for { party: [member IDs], abilities }.
    types: (id, input = {}) => request(path(paths.types, id), input),
    analysis: (id, input) => request(path(paths.analysis, id), input),
    previewRun: (bytes) => request(paths.previewRun, bytes),
    importRun: (bytes, key = crypto.randomUUID()) => request(paths.importRun, bytes, key),
    // Text of a nuzlocke.json from the original generator. Pass each run's file to importRun.
    readV1: async (text) => {
      const found = await request(paths.readV1, new TextEncoder().encode(text));
      const bytes = (file) => Uint8Array.from(atob(file), (c) => c.charCodeAt(0));
      return { ...found, runs: found.runs.map((r) => ({ ...r, file: bytes(r.file) })) };
    },
    // A save from Red to White 2: { game, fileName, boxes: { 2: "Dead" } }. Pass its file to importRun.
    readGameSave: async (bytes, options) => {
      const found = await request(paths.readGameSave + saveQuery(options), bytes);
      return { ...found, file: Uint8Array.from(atob(found.file), (c) => c.charCodeAt(0)) };
    },
    readLive: (id, input) => request(path(paths.readLive, id), input),
    readTeamScreen: (id, input) => request(path(paths.readTeamScreen, id), input),
    // Both save readers return the Gym party in command.entries[].team for a
    // new badge or command.teams[] to complete an existing win. Same options as readGameSave.
    readTrackedSave: (id, bytes, options) => request(path(paths.readTrackedSave, id) + saveQuery(options), bytes),
    readSaveUpdate: (id, bytes, options) => request(path(paths.readSaveUpdate, id) + saveQuery(options), bytes),
    exportRun: (id) => request(path(paths.exportRun, id)),
  };
}
