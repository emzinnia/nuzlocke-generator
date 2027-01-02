# Nuzlocke Generator API v1

Start the local preview with `npm start` from the v2 worktree using Node 24. The base URL is `https://v2.nuzlocke-generator.localhost/api/v1`. For a Node client, use `node --use-system-ca` if the Portless certificate is trusted in the system keychain.

Runs belong to an owner. On a **local server**, the machine running it is the owner of every run, including Trash: HTTP handlers require loopback, a local Host and same-origin browser requests. Do not expose a local server through a tunnel or public reverse proxy. On a **hosted server** (`HOSTED=1`), nobody is trusted by address. Each browser keeps an owner key, a 32-character base64url secret, and sees only the runs that key created. Send it as `Authorization: Bearer <key>`, or pass `createClient(base, { key })`. [Invite links](#shared-runs) give someone else access to a single run. Keep owner keys secret and review an agent's requested actions before giving it write access.

## JavaScript client

Use `await api.info()` to check the release and supported commands. For a direct HTTP request, send `GET /api/v1` without a trailing slash.

Use `api/client.mjs` from the checkout or copy the standalone ES module from `GET /client.js`. On the hosted site, downloading the module also requires the owner key. In the local editor, import it from `/api/v1/client.js` and pass `location.origin + "/api/v1"` as the base. For Node, the default base is the local Portless URL.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const { run } = await api.create({ title: "Squirtle run", starter: "Squirtle" });
const renamed = await api.command(run, {
  action: "set", member: run.members[0].id, field: "name", value: "Shell",
});
const next = await api.guide(renamed.run.id);
console.log(next.next, next.nextBoss, next.cap);
```

Pass the latest returned run to each `command(run, input, key?)`. The client supplies its revision. Methods `create(options, key?)`, `command` and `importRun(bytes, key?)` generate a unique key per call by default. Pass your own persisted key to retry after a network error. `NuzlockeError` exposes the HTTP `status` and `key` on server rejection. Other methods are `info()`, `catalog()`, `list()`, `get(id)`, `history(id, after?)`, `guide(id)`, `roster(id)`, `analysis(id, input)` and `exportRun(id)`. Files use `Uint8Array`.

<a id="randomize"></a>**Randomize a Nuzlocke.** Call `api.randomize(options?)` or send a JSON object to `POST /randomize` to preview a game and rules without creating anything. The browser equivalent, `window.nuzlocke.v1.randomize(options?)`, works offline and returns synchronously.

```js
const { games, randomizer } = await api.catalog();
const options = {
  games: randomizer.defaults.games.filter(id => games[id].region === "Johto"),
  min: 2, max: 5, always: ["dupes", "oneBall"], never: ["items"],
};
const first = await api.randomize(options);
const { roll, setup } = await api.randomize({ ...options, previous: first.roll, reroll: "rules" });
console.log(games[roll.game].name, roll.extras.map(id => randomizer.extras[id]));
const { run } = await api.create({ ...setup, title: "Lucky draw" });
```

The response is `{roll: {game, extras}, setup: {game, guided: true, rules}}`. Use `roll` to reroll, or pass `setup` to `create` with an optional title or starter. A retry of the same create request with the same idempotency key saves the selected result once. Only the resolved game and rules travel with the run. Game files stay unchanged.

| Optional field | Meaning |
| --- | --- |
| `games` | Nonempty array of distinct catalog game IDs. Defaults to all built-in games except ROM hacks. Include a hack by ID or pass one game to fix it. |
| `min`, `max` | Supply both for a range of extra rules, including required ones. Both limits are inclusive integers from 0 to 24. The editor starts at 2–5. Equal limits give an exact count. |
| `count` | Exact number of extras. Omit `min` and `max` when using this field. Existing API calls with no count or range still draw three extras. |
| `always`, `never` | Disjoint arrays of unique extra IDs to require or exclude. Both default to empty. |
| `previous` | A prior `roll` that fits these options. Avoids an immediate repeat when alternatives exist. |
| `reroll` | `"both"` by default. With `previous`, choose `"game"` to keep the exact set of rules or `"rules"` to keep the game and draw a new count and set. A fixed choice stays unchanged. |

`catalog().randomizer` provides `defaults` (fixed-count API options), `range` (the editor’s starting `{ min, max }`), `core`, `extras` (ID to label), `groups` (heading to extra IDs) and `unavailable` (extra ID to excluded game IDs). Use `api.randomize(randomizer.range)` for the editor’s initial draw. The two core rules `first` and `faint` are separate from the requested extras.

The first draw picks uniformly among games that support the required rules and the minimum. It then picks a count uniformly from the minimum through the smaller of the maximum and that game’s available pool. It includes each required rule once and draws the rest without replacement. Use `roll.extras.length` for the actual count. The IDs `nicknames`, `dupes`, `shiny`, `caps`, `set` and `items` use `rules.enabled`. All other extra rules go in `rules.notes` as editable text, one per line.

An unknown field or malformed object returns 400. Invalid IDs, duplicates, an invalid reroll or no compatible game return 422. Count errors also return 422, including a missing endpoint, mixing `count` with a range, a minimum below the number of required rules, a reversed range or a maximum above the number of extras left after exclusions.

<a id="save-previews"></a>**Preview a save.** Read a portable `.nuz` file without creating a run. The browser method runs entirely on the device.

```js
const preview = await api.previewRun(await readFile("black.nuz"));
console.table(preview.party);
console.log(preview.checkpoints.filter((mark) => mark.earned).map((mark) => mark.name));
```

`previewRun(bytes)` returns `{title, game, gameName, trainer, party, boxed, checkpoints}`. The game ID and display name can differ for a custom game. `trainer` includes `name` and `time` when known. The party is in slot order, with `name`, `species`, `level`, `types` and sprite `details` (form, shiny, egg, sprite and gender when present). `boxed` counts all Pokémon outside the party. Each checkpoint includes its `name` and `earned` status, as in [checkpoints](#checkpoints). Invalid or unsupported files return 422. The same summary appears as `preview` on each run read from a v1 backup and on a game save after box choices.

<a id="game-saves"></a>**Saves from the games.** Read one, choose where its PC boxes go, then import it:

```js
const bytes = await readFile("ruby.sav");
const { boxes } = await api.readGameSave(bytes, { fileName: "ruby.sav" });
for (const box of boxes) console.log(box.number, box.members.map((m) => m.name));
const { file } = await api.readGameSave(bytes, { game: "ruby", boxes: { 1: "Dead", 2: "own" } });
const { run } = await api.importRun(file);
```

`game` is a game ID, and `fileName` is a hint when it's omitted. `boxes` sends each box by number to `Boxed` (the default), `Dead`, `Champs`, `own` or `skip`. Over HTTP these are query parameters, with `boxes` as JSON. The result has `title`, `game`, `party` and `boxed` counts, `trainer`, `notes`, a [preview](#save-previews), a `file`, and `boxes` as `{number, count, names, members}`. Each source box keeps its first three species in `names` and all Pokémon in order in `members` with `name`, `species`, `level` and sprite `details`. Even skipped boxes appear here. 422 means the save can't be read as that game. See [what comes over](game-saves.md).

For [Odyssey 4.1.1](game-saves.md#odyssey), choose `"odyssey"`, `"odyssey-hard"` or `"odyssey-picnic"` explicitly. Each accepts an English 131072-byte in-game save with an optional 16-byte clock. The preview covers up to six party members and 14 PC boxes. Check `notes` for warnings, `preview.badgesRead` (false) and your mode. Gender and story progress need manual entry. The update and tracking methods below use the run’s edition. An incomplete latest copy can only be imported as a new run. A missing mode, unknown species or attempt to update from the recovered copy returns 422.

```js
const odyssey = await api.readGameSave(await readFile("Odyssey.sav"), {
  game: "odyssey-hard", boxes: { 14: "own" },
});
console.log(odyssey.notes, odyssey.boxes, odyssey.preview.party);
```

For [Radical Red 4.1](game-saves.md#radical-red), pass `"radical-red"` (Normal) or `"radical-red-hardcore"`. Both accept a 131072-byte English in-game save, optionally followed by 16 clock bytes. The file name and save signature cannot establish the mode. Review all 25 PC boxes and check the `notes` before importing. The file preview reports `badgesRead: false` and empty `checkpoints` when badge progress is unknown. A recovered copy can only create a new run. It omits the shared boxes 20–22. The tracking and save update previews use the mode of the run and surface `warnings`. Review every proposed change.

```js
const bytes = await readFile("run.sav");
const game = "radical-red-hardcore";
console.log((await api.catalog()).games[game].hack.saveInfo);
const draft = await api.readGameSave(bytes, { game, boxes: { 25: "own" } });
console.log(draft.notes, draft.preview.party, draft.preview.badgesRead);
```

```js
// After checking the preview, create the run once.
const { run } = await api.importRun(draft.file);
const newer = await readFile("later.sav");
const options = { boxes: { 25: "own" } };
const review = await api.readTrackedSave(run.id, newer, options);
const update = await api.readSaveUpdate(run.id, newer, options);
console.log(review.warnings, review.candidates, update.command);
```

The same options work with `editor.readGameSave`, `editor.readSaveUpdate` and `editor.tracking.readSave` in the current tab. These preview calls do not change a run. The HTTP client sends the game save to your server. The browser loads the save reader with the editor, so you can preview a file offline or after a release without sending it off the device.

For a hack with save support, `hack.saveInfo` in `GET /catalog` describes `language`, `bytes`, `maxTrailer`, `boxes`, `badges`, `selection`, `tracking` and the scope of testing (`verified`). Use the exact lengths above. A missing mode for a detected modified layout, invalid section checks, an unsupported ID or updating from a recovered copy produces 422. Tracking a different trainer ID returns 409.

For a Renegade Platinum 1.3.0 save, call `await api.readGameSave(bytes, { game: "renegade-platinum" })` for Complete or use `"renegade-platinum-classic"` for Classic. The browser accepts the same options. Omit the key to read a Platinum save as stock Platinum. The filename cannot select a hack. The response includes a note about edition ambiguity. A different save layout returns 422. Both `readSaveUpdate` and tracking use the run's chosen edition. See [save limitations](game-saves.md#renegade-platinum).

The import dialog remembers PC box choices in this browser. Both API readers still use `Boxed` for omitted choices. In the editor, pass the remembered choices explicitly or override any of them for just one read.

```js
const editor = window.nuzlocke.v1;
await editor.gameSaveBoxes(bytes, { boxes: { 3: "Dead" } });
const choices = await editor.gameSaveBoxes(bytes);
const preview = await editor.readGameSave(bytes, { boxes: { ...choices, 1: "own" } });
```

The browser's [hidden stats preference](game-saves.md#hidden-stats) starts on. Set it before importing or change it later, including offline. Each browser remembers its choice across runs. No command or revision is needed.

```js
const editor = window.nuzlocke.v1;
const previous = editor.showHiddenStats();
editor.showHiddenStats(false);
const { file } = await editor.readGameSave(bytes);
const { run } = editor.importRun(file);
const image = await editor.png();
editor.showHiddenStats(previous);
```

When off, the editor hides IVs, EVs and friendship, including in rendered team images and custom card lines. Save matching, battle calculations, HTTP responses, run snapshots and data exports retain the values. For Generations I and II, the existing `"HP IV"`, `"HP EV"` and corresponding stat keys hold DVs and stat experience as decimal strings. The v1 reader also accepts `extraData.dvs` and `extraData.statExp` with `hp`, `attack`, `defense`, `speed` and `special`.

To update a run from a newer save, read what changes and send the command it gives:

```js
const { changed, added, missing, excluded, command } = await api.readSaveUpdate(run.id, bytes, { boxes: { 1: "Dead" } });
for (const member of changed) if (member.moves) console.log(member.name, member.moves);
for (const row of excluded ?? []) console.log(row.member, row.name, row.fields);
if (command) ({ run } = await api.command(run, command));
```

`changed` lists `{id, name, changes, moves?}`, and `added` and `missing` are names. When move fields change, `moves` contains `learned` and `forgotten` arrays of names after the run’s rules are applied. Both are empty for a reorder or an alternate spelling. The command still applies those edits. There's no `command` when the run already matches. See [how Pokémon are matched](game-saves.md#updating-a-run).

When Strict mode filters incoming details, `readSaveUpdate`, `readTrackedSave` and `readLive` can include `excluded`, an array of `{ member, name, fields }`. Each entry gives the Pokémon’s ID, display name and excluded field values (for example `{ move2: "Smite" }`). The browser equivalents return the same values. Honor the player’s hidden stats setting when displaying them. Reorders and spellings are still handled by the move comparison above.

**Gym teams.** A save inside a Gym with its badge earned includes the party on that win in `readGameSave`’s portable file. Its `notes` name the leader. Both `readSaveUpdate` and `readTrackedSave` return the saved party in `command.entries[].team` for a new win or `command.teams[]` as `{win, team}` for an existing win missing its team. Each snapshot uses save order and the run’s member IDs, including Pokémon added by the same command. Existing teams stay intact. A save outside the Gym or without its badge supplies no team. The browser readers follow the same rules.

```js
const gymSave = await readFile("icirrus.sav");
const review = await api.readSaveUpdate(run.id, gymSave);
if (review.command) {
  const { run: updated } = await api.command(run, review.command);
  const { events } = await api.journal(updated.id);
  console.log(events.find(e => e.badge === "Freeze")?.team);
}
```

<a id="v1-saves"></a>**Saves from the original generator.** One backup can hold many runs, so read it first and import the ones you want:

```js
const { runs, skipped } = await api.readV1(await readFile("nuzlocke.json", "utf8"));
for (const run of runs) {
  console.log(run.title, run.notes);
  await api.importRun(run.file);
}
```

See [what carries over](v1-saves.md). HTTP requests stop at 4 MiB. The editor and `window.nuzlocke.v1` have no limit.

## First run with HTTP

This example creates a separate Red run, sets the starter's nickname and downloads a portable save. Save it as `example.mjs` and run it with Node 24.

```js
import { writeFile } from "node:fs/promises";
const api = "https://v2.nuzlocke-generator.localhost/api/v1";
async function post(path, input, key = crypto.randomUUID()) {
  const res = await fetch(api + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify(input),
  });
  const data = await res.json();
  if (!res.ok) throw Error(res.status + " " + data.error);
  return data;
}
const {run} = await post("/runs", {title:"My first API run", game:"red", starter:"Squirtle"});
const path = "/runs/" + run.id;
const change = await post(path + "/commands", {
  revision:run.revision, action:"set", member:run.members[0].id, field:"name", value:"Shell",
});
console.log(change.revision, change.run.members[0].name);
const file = await fetch(api + path + "/export");
if (!file.ok) throw Error(await file.text());
await writeFile(run.id + ".nuz", new Uint8Array(await file.arrayBuffer()), {flag:"wx"});
```

## HTTP contract

| Method and path | Result |
| --- | --- |
| GET / | API version, app release, routes and command field names |
| GET /docs | This document in Markdown |
| GET /client.js | Standalone JavaScript client |
| GET /type-chart?gen=9 | What each type does to each other type in a generation, as `{gen, types, factors}`. A row of `factors` is an attacking type. Supply `?game=renegade-platinum` to use a game’s chart. A game takes precedence over `gen`. Unknown game keys return 422. The browser API’s `typeChart()` starts from the active game and `typeChart(gen)` uses a standard generation. |
| GET /catalog | Game IDs, with a `hack` of `{base, version, by, id, mode, support, notes, engine?, starterPair?, reference?, typeColors?, saveInfo?, liveInfo?}` on [ROM hacks](rom-hacks.md), starter choices, trainer and Pokémon fields, flags, rules and packages, box styles, theme presets, [timeline options](#timeline-style), type colors, species and evolutions |
| GET /layout-reader.js | Standalone [custom party layout reader](#custom-party-layouts). `api.layoutReader()` returns its JavaScript source. |
| GET /randomizer-reader.js | Standalone [ZX log reader](#randomizer-logs). `api.randomizerReader()` returns its source text. |
| GET /rom-reader.js | Standalone [local GBA reader](#local-gba-reader) module as JavaScript. `api.romReader()` returns its source text. |
| POST /game-definitions/preview | Validate a [community game file](#community-game-files) as JSON and return `{choice, summary}` without saving it. |
| GET /runs/:id/type-chart | `api.runTypeChart(id)` returns `{gen, types, factors}` for this run, including [game file](#community-game-files) matchups. |
| GET /runs/:id/rom-hack | [ROM hack support](#rom-hack-support) for this game and version, or `null`. |
| GET /runs/:id/game-definition | The pinned definition as JSON. Returns 404 for games without one. |
| GET /runs | Array of summaries including `id`, `revision` and `deleted`. Filter Trash on the client. |
| POST /randomize | [Preview a game and rules](#randomize) as `{roll, setup}`. Read-only. |
| POST /runs | Create and return a run. Optional `title`, `game` (default `red`), `partySize` (1–30, default 6), `starter` (species name), `starterProfile`, `customGame`, `strict`, `trainer` and `rules`. Matches editor defaults. Red starts empty or with its starter. Pass `guided: true` to start any other built-in game the same way, using a name from `catalog.gameStarters`. That is what the editor does, and it is implied for a starter outside `catalog.starters.other`. Without it, other games use the six demo members. Simple custom games start empty and reject `guided`. A custom game with a definition starts with its optional chosen starter and accepts `guided: true`. |
| POST /import/game | Send a supported retail or ROM hack save as `application/octet-stream`. Creates nothing. [Options and result](#game-saves). |
| POST /runs/:id/live | Preview a [live game frame](#live-game-sources) as JSON. No writes or network connections. |
| POST /runs/:id/team-screen | Parse [party text or review corrected matches](#team-image). Owner only. JSON only. |
| POST /runs/:id/track | Compare a game save with the run and review death candidates. [Game tracking](#game-tracking). |
| POST /runs/:id/save | Send a newer save to see what it changes in a run. Same query as `/import/game`. Creates nothing. [Example](#game-saves). |
| POST /import/v1 | Send a `nuzlocke.json` from the original generator as `application/octet-stream`. Returns `{runs, skipped}` and creates nothing. Each run has a `title`, `game`, `party` and `boxed` counts, `notes` on what changes, and a `file` to send to `/import`: base64 here, bytes from the client. `skipped` lists damaged runs as `{title, reason}`. 422 means the file isn’t a v1 save. [Example](#v1-saves). |
| POST /import/preview | Send raw `.nuz` bytes as `application/octet-stream` for a [preview](#save-previews). Creates nothing. |
| POST /import | Send raw `.nuz` bytes as `application/octet-stream` to create an independent run. |
| GET /runs/:id | Complete server snapshot, including members, boxes, activity, optional trainer, rules, custom game and journal. ID `red` is the original demo. |
| GET /runs/:id/export | Current portable `.nuz` bytes. No sync metadata or browser themes. |
| GET /runs/:id/history?after=0 | Up to 100 edits in ascending revision order with IDs, action and applicable member, field or reference. Poll using the last revision, then fetch the run. Revisions can have gaps. |
| GET /runs/:id/roster | Game-specific species, types and moves. A species can have a game-local `number` or none. Includes newer and custom-compatible choices by default. [Strict mode](#strict-mode) adds a game schema and narrows choices. |
| GET /runs/:id/areas | [Encounter areas](#areas) in route order, with [local trainers](#area-trainers) and what the run did in each. |
| GET /runs/:id/custom-types | [The run’s own types and moves](#custom-types). `customTypes` in both clients. |
| GET /runs/:id/checkpoints | [Badges and the run's own checkpoints](#checkpoints), with which are earned. |
| GET /runs/:id/run-report | [Run report](#run-report) with party, badges, level cap, fights, deaths and encounters. |
| POST /runs/:id/attempts | [Compare selected attempts](#compare-attempts) and preview a fresh run. Owner only, read only. |
| GET /runs/:id/stats | [Run stats](#stats): average levels, the level cap, causes of death, types and custom stats. |
| GET /runs/:id/search?q= | [Search](#search) a run’s Pokémon. Returns `{revision, total, members}` with matching IDs. |
| GET /runs/:id/v1 | `{text, notes}`: the run as [`nuzlocke.json`](v1-saves.md#going-back) for the original generator, and what it can’t hold. `writeV1` in both clients. |
| GET /runs/:id/csv | The roster as CSV text: the party, then each box, with a column for every detail in use. |
| GET /runs/:id/spreadsheet | [Spreadsheet rows](#spreadsheet-order) for the party and each box. Optional query `?by=level&direction=desc`. |
| GET /runs/:id/learned-moves | Supply a `member` ID and `from` (previous level or `evolution`) for newly available moves. |
| GET /runs/:id/catch-abilities | Supply `species` and optional `form` and `gender` for the catch dialog’s ability choices and default. |
| GET /runs/:id/catch-moves | Supply `species`, integer `level` and optional `form` and `gender` to get up to four suggested move names for the current game. |
| GET /runs/:id/guide | Guided progress for any built-in game or community route, including next step, earned badges, cap, encounters by method, [trade requests](#trades), [local trainers](#area-trainers) and opponent teams. Preview assumes the first starter until one is recorded. A step can include `variants`, every party a fight can have keyed by the choice that decides it, and `alternatives`, steps it replaces such as the other rival. Custom games without a route return 422. |
| GET /runs/:id/journal | The timeline’s log as `{markdown, entries, events}`. [Result events](#result-events) drive the timeline image. `markdown` is the same text as **Copy log**, oldest first. `entries` are the raw log entries. |
| POST /runs/:id/types | [Team types](#types): how the party takes and deals each type. Reads only. |
| POST /runs/:id/analysis | Read-only battle comparison with optional [strategy search](#battle-strategy). Send `{"step":"Brock"}` for a fight from the run’s own guide, with an optional `starter` naming one of its `variants`, or `{"gen":9,"opponents":[{"species":"Pikachu","level":20}]}`. Optional `party` accepts distinct member IDs up to the run’s party size, including boxed members. Each custom opponent can include Pokémon `details`. Default mechanics follow the base game. Returns stats, types, moves, defenses, and per-move damage both ways, plus a [plan](#fight-plan). Matchup indices start at zero. Missing damage means unavailable. Optional [conditions](#conditions) change the fight, `turn` plays [a double battle’s turn](#battle-turn), and `fight` plays [a whole fight](#battle-fight). Estimates follow the same limitations as the editor. |
| GET, POST /runs/:id/showdown | [Read or write a team](#showdown) in Pokémon Showdown’s text format. |
| GET, POST /runs/:id/stream | [Read or control the local OBS output](#obs-party-source). |
| GET /runs/:id/game-profile | [Share the setup](#game-profiles) without the playthrough. |
| POST /game-profile | Validate a profile and preview the options for a new run. |
| POST /runs/:id/commands | One atomic edit with `revision`, `action` and the corresponding fields below. |
| GET, POST /runs/:id/access | [List, create or revoke invite links](#shared-runs) for one run. |

Send JSON objects with `Content-Type: application/json` except for binary imports. The request limit is 4 MiB. Reads show committed data. Gameplay writes go through the same SQLite log as the editor, update connected clients immediately, and return `{status,id,revision,run}`. The top-level ID identifies the edit. Create, copy and import return 201. Other successful edits return 200. Use `run.id` for the destination run. Link to it with `/#run=<id>`.

<a id="route"></a>**Route.** The guide is also a graph. Every step has a `chapter` (an index into `chapters`) and `optional`. A step on a branch adds `fork` (an index into `forks`) and `path` (which of its paths). Fork kinds are `any` (all paths, in any order), `either` (each path leads on) and `tracks` (stories that run side by side, with `names`). A step between tracks has a `fork` and no `path`.

```js
const { chapters, forks, steps } = await api.guide(run.id);
chapters[0]; // { title: "Brock", badges: ["Boulder"] }
forks[0]; // { kind: "any", paths: [["Route 24", "Route 25"], ["Misty"]] }
steps.filter((s) => s.optional && !s.complete).map((s) => s.step);
const { markdown } = await api.journal(run.id);
```

<a id="dupes"></a>**Dupes clause.** With `dupes` enabled, `GET /runs/:id/guide` and `window.nuzlocke.v1.guide()` include a `dupes` object on steps with duplicate encounters. Each key is the encounter name, including any form. Its value is the matching species in the run. Starters and steps without matches omit the field. These are warnings and you can still log the catch. Games without a guide return 422.

Pokémon lost in the current run still count for their whole evolution family. Pokémon lost in earlier runs never count, even when you play the same game again. Enabling `dupeChamps` alongside `dupes` adds families in Champs boxes.

```js
// Red with a Pidgeotto caught this run and a Raticate lost in an earlier run
const route1 = (await api.guide(run.id)).steps.find(s => s.step === "Route 1");
route1.dupes?.Pidgey; // "Pidgeotto"
route1.dupes?.Rattata; // undefined
```

<a id="area-trainers"></a>**Area trainers.** When a built-in game has opponents at a location, both `guide().steps` and `areas().areas` include a `trainers` array there. Each entry has a unique display `name`, a `team` of `{ species, level }` objects and, for a guided fight, its optional `fight` step key. Teams follow the game and recorded starter. Until a choice is known the preview uses the guide’s default. Ordinary trainers show their initial teams at normal difficulty. The list is a reference and includes opponents you may have already beaten. **Log fight** shows the species beside each trainer and groups repeats with a count. The API keeps every member in team order, including repeats. Save the trainer’s `name` alone as `opponent`.

```js
// With the HTTP client and a Pokémon Black run
const route = (await api.guide(run.id)).steps.find(s => s.step === "Route 7");
const mikey = route.trainers.find(t => t.name === "Youngster Mikey");
mikey.team; // [{ species: "Dwebble", level: 30 }, { species: "Simisage", level: 30 }]
const entry = { step: route.step, kind: "win", opponent: mikey.name, deaths: [] };
const { run: updated } = await api.command(run, { action: "log", entry });
```

Use the area’s `step` and supply `opponent` for a side fight. A `win` or `loss` leaves the catch available and does not complete a featured fight or award a badge. To record the featured fight, use its `fight` key as `step` and omit `opponent`. Unlisted opponents are welcome. Empty names and names over 60 characters are invalid (422). Areas with no known opponents and custom areas omit `trainers`. Custom games have no guide (422).

```js
// In the editor, including offline
const editor = window.nuzlocke.v1;
const area = editor.areas().areas.find(a => a.name === "Route 7");
const choices = area?.trainers ?? [];
const step = editor.guide().steps.find(s => s.step === area?.name);
if (step && choices.length) {
  const entry = { step: step.step, kind: "loss", opponent: choices[0].name, deaths: [] };
  editor.command({ action: "log", entry });
}
```

<a id="trades"></a>**In-game trades.** `guide()` steps and `areas()` entries for built-in games include `trades` wherever the guide lists a Trade encounter. Look up the Pokémon the player **receives**, including its form. The request applies only to the Trade method. The same species may also appear in the wild. With `gifts: false`, areas omit this field.

```js
// For a Pokémon Black run
const route7 = (await api.guide(run.id)).steps.find(s => s.step === "Route 7");
route7.encounters.Trade.Emolga; // [30]
route7.trades.Emolga; // { give: ["Boldore"] }
const map = await api.areas(run.id);
map.areas.find(a => a.name === "Route 7").trades.Emolga.give; // ["Boldore"]
```

A request with `give` accepts **one** of the listed Pokémon. Its optional `condition` applies to each choice and can be `"female"` or `"purified"`. Other requests have a single `kind` field.

| `kind` | What to give |
| --- | --- |
| `any` | Any Pokémon the game lets you trade |
| `league-club` | A Pokémon with the player as its original Trainer. Shiny and special Pokémon are excluded. |
| `gift` | Nothing. Colosseum’s Plusle keeps the existing `Trade` method for compatibility. |

The offline browser methods `window.nuzlocke.v1.guide()` and `window.nuzlocke.v1.areas()` return the same fields. These are display hints. A catch still takes the same `log` entry with `method: "Trade"` and never checks or removes the offered Pokémon. Custom games have no requests and still return 422 for `guide()`.

<a id="result-events"></a>**Result timeline.** Choose Timeline below the team image to turn it over. Scroll for the whole run. Choose Team to return to the same pan and zoom. The switch is local to this tab and starts on Team. Download PNG saves the entire visible side, including rows beyond the viewport. The timeline uses its own layout and shows only the open run, even for Soul Link.

```js
const editor = window.nuzlocke.v1;
editor.resultView("timeline");
const { events } = editor.journal();
const losses = events.filter(e => e.kind === "death");
const timeline = await editor.timelinePng(); // PNG Blob, independent of the selected side
editor.resultView("team");
```

Both `await api.journal(run.id)` over HTTP and `editor.journal()` return `events` in display order. Each has `step` and `kind` (catch, met, win, loss, death, note or miss). Optional fields include `member` (ID), `species`, `name`, `level`, `method`, `opponent`, `badge`, `note` and `cause`. Catches use the species and level recorded at capture. Fights appear for Gym Leaders, Elite Four, other bosses in the game's guide and any battle with a visible death. The win count covers these fights. Each fight and the deaths immediately following it share a `battleId` (the journal entry ID). Standalone deaths have no `battleId`. The API keeps these events separate for counting and filtering. The timeline preview and PNG group them under the opponent with the battle note and each cause of death. They use trainer portraits where available in Black, White, their sequels and Red/Blue, and show earned badges by name. Winning party sprites appear to the right of the portrait. Top-aligned retro reports reuse the styled profile, photo and badge artwork on the timeline. Other layouts use a compact title and badge strip. Skipped encounters and routine fights leave their notes as standalone commentary. Missed encounters remain visible. Hidden Pokémon and carried deaths are omitted.

For an extra battle at a story fight, `step` still identifies the guide stop. Use `opponent` for the trainer you fought. For example, a battle with `opponent: "Lady Colette"` at `step: "N · Nimbasa City"` appears under Nimbasa City in the journal and credits Lady Colette in the image.

Imported badge wins keep their original notes in `entries`. The timeline preview, PNG and `events` omit the automatic “Badge from your game save” and “Badge from your v1 save” captions on those wins. The badge and any edited note still appear.

When you log a guided win, the editor captures the party before moving casualties to Dead.
The win entry and its timeline event can include `team`, a list in slot order of `{ member, species, form?, gender?, shiny? }`.
The timeline omits hidden or removed members. Later evolutions and box changes leave the snapshot intact.
Older wins without a snapshot show no team. To supply a known historical team for such a win, use
`update` with `teams`. Use 1–30 distinct members, each with its species at the time.
Invalid team data returns 422. Missing members, incompatible species, and attempts to overwrite a recorded team return 409.

```js
const win = run.journal.find(e => e.kind === "win" && e.step === "Brock" && !e.team);
const starter = run.journal.find(e => e.kind === "catch" && e.step === "Starter");
await api.command(run, { action: "update", teams: [
  { win: win.id, team: [{ member: starter.id, species: starter.species }] },
] });
```

For manual records, a Pokémon’s met location can fill a skipped step with a `met` row. The original species comes from the Pokémon’s evolution line and the encounter table for that location, using the recorded level and method when available. Ambiguous rows omit the species. Unmatched met records and deaths known only from the Dead box appear separately at the end with `unplaced: true`. The original `entries` remain unchanged.

<a id="timeline-style"></a>**Timeline appearance.** Choose **Style → Timeline** or **Style** below the timeline. Older runs start with compact rows and the Night palette. Roomy restores the larger spacing. The team and timeline have separate controls and resets. A saved theme includes both. Choosing a built-in team preset in the editor leaves the timeline settings in place.

Use `(await api.catalog()).timeline` or `editor.catalog().timeline` for `defaults`, `layouts`, `densities`, `headers`, `widths`, `fonts`, `palettes`, `parts` and `maxCss`. Apply any combination of these fields with the shared `style` command. Invalid settings return 422. These changes leave the journal and its event order alone.

| Shared style field | Choices |
| --- | --- |
| `timelineLayout` | `Trail` connects events, `List` uses striped rows and `Cards` pairs neighboring encounters left to right when space allows. Battles and their casualties stay together. |
| `timelineDensity` | `Compact` or `Roomy`. Narrow previews wrap details below the name. |
| `timelineHeader` | `Auto` uses the team's top report banner when available and otherwise shows the title and badges. `Simple` always uses the title and badges. `None` hides the header. |
| `timelineWidth` | PNG width in pixels, one of `1080`, `1440` (default) or `1920`. Very long images scale down to stay within 10,000 pixels tall. |
| `timelineFont` | Heading and label font, one of `Pixel`, `Modern`, `Book`, `Mono`, `Rounded`. |
| `timelineBase`, `timelineAccent`, `timelineWin`, `timelineLoss` | Six-digit hex colors for the background, catches, victories and losses. Text adjusts for contrast. The Night, Paper, Forest, Berry, Frost and Ink palettes each supply these four fields. |
| `timelineTotals`, `timelineDetails`, `timelineSprites`, `timelineTrainers`, `timelineTeams`, `timelineNotes` | Booleans, all on by default. They control the totals bar, catch and met details, event sprites, trainer portraits, winning parties and notes. Hiding notes keeps causes of death. |
| `timelineCss` | Up to 256,000 UTF-16 code units of CSS for this image only. An empty string restores the responsive preview. |

For example, save a light timeline with two columns where space allows. Pass the current run, including its revision, to the HTTP client.

```js
const { timeline } = await api.catalog();
await api.command(run, {
  action: "style",
  style: { ...timeline.palettes.Paper, timelineLayout: "Cards", timelineFont: "Book" },
});
```

The browser can render a variation without saving or switching views. Pass a full theme to `timelinePng` or omit it to use the current style. Use `editor.setTheme(draft)` to apply the draft to the run. To reset only the timeline, merge `editor.catalog().timeline.defaults` into the current theme.

```js
const editor = window.nuzlocke.v1;
const draft = {
  ...editor.themes().current,
  timelineLayout: "List",
  timelineWidth: 1080,
  timelineCss: ".death .lead strong { color: var(--loss) }",
};
const png = await editor.timelinePng(draft);
```

Timeline CSS targets `.result`, `.summary` or `.banner`, `.mast`, `.events`, `.event`, `.marker`, `.lead`, `.facts`, `.battle`, `.winners`, `.casualty` and `.comment`. Select individual event kinds with `[data-kind="catch"]` or `[data-kind="death"]`. Palette variables include `--base`, `--ink`, `--accent`, `--win` and `--loss`. Custom CSS is rendered in an isolated image at the chosen width, with external resources blocked. The PNG and checkpoint ZIP use these settings. As with team themes, portable `.nuz` files omit styling.

<a id="areas"></a>**Encounter areas.** `areas` returns `{total, caught, missed, open, maps, areas}`. Each area has a `name`, `state`, the `members` met there, and `custom`, `hidden` and `gift` flags. Areas can include [local trainers](#area-trainers). Areas with in-game trades also list [what to give](#trades). Hidden areas stay in the list but not in the counts. A Pokémon counts through the timeline or its `met` detail, unless its `origin` is another game. One with `hidden` set counts as missed. `{ gifts: false }` (or `?gifts=false`) leaves out gifts and trades.

Add or hide areas through `trainer`, one name on each line. Each command replaces the whole list:

```js
({ run } = await api.command(run, { action: "trainer", key: "areas", value: "Secret Grove" }));
({ run } = await api.command(run, { action: "trainer", key: "hiddenAreas", value: "Route 1\nRoute 2" }));
```

**Region maps.** `maps` holds the game’s region maps, so you can draw your own. Each map has an `id`, a `name`, a `size` of `[width, height]` in grid squares and its `places`. Some also have `ground`, a list of land and water shapes to draw underneath, each with a `kind` and its `points`, `rivers`, lines of water that cross the land, and `named: true` when every place should show its name. A place has a `name`, a `kind` (`town`, `route`, `sea` or `spot`) and one shape measured from the top left: `at` is a point, `line` is a list of points, and `box` is `[x, y, width, height]`. An area’s `map` is the ID of the map with a place of the same name. Positions are for finding your way and aren’t to scale. Areas without a fixed spot, such as roaming Pokémon, have no `map`. Towns and routes with no encounters are on the maps too.

```js
const { maps, areas } = await api.areas(run.id);
const open = new Set(areas.filter((a) => a.map === maps[0]?.id && a.state === "open").map((a) => a.name));
maps[0]?.places.filter((place) => open.has(place.name)); // where to go next
```

The browser API has `areas(options)`.

<a id="checkpoints"></a>**Checkpoints.** `checkpoints` lists the game's badges and the run's own, in the order shown. Each has a `name`, `earned`, and `custom` and `corrected` flags. Badges add the `step` that awards them. Your own can have an `icon`.

Set them through `trainer`, one on each line as `[x] Name | icon`. The mark and icon are optional. A line with a badge's name says whether it was earned, whatever the timeline says. The command replaces the whole list:

```js
const value = "[x] Boulder Badge\n[ ] Beat it with no items | legend-ribbon";
({ run } = await api.command(run, { action: "trainer", key: "checkpoints", value }));
```

Badges come first, in the game's order, then your own. To change the order, name every badge in the list, using `[-] Name` for a badge that should keep following the timeline. Everything then goes where the list has it. For example, in a game with two badges, `"[-] First Badge\n[ ] Beat the rival\n[-] Second Badge"` puts the rival between them.

An icon is the name of a file in `src/img/checkpoints`, without its ending, or `own/name` for one of the run's images. Set those through the trainer field `pictures`, one on each line as `name | data:image/png;base64,…`. Names use lowercase letters, digits and hyphens. Each is a PNG or WebP of up to 256 × 256 pixels and 12,000 characters. A missing image shows a ribbon. Corrections change `earned` in the guide and which badges the image fades. They don't change the next fight or its cap, which follow the timeline.

<a id="custom-types"></a>**Types and moves.** `customTypes` returns `types` as `{name, color}` and `moves` as `{name, type}`. Naming one from the game changes it for this run. Set each list through `trainer`, one on each line:

```js
({ run } = await api.command(run, { action: "trainer", key: "types", value: "Cosmic #8b6fd1" }));
({ run } = await api.command(run, { action: "trainer", key: "moveTypes", value: "Star Fall | Cosmic" }));
```

They color the editor and join its suggestions. Analysis and team types still use the game’s own data.

<a id="stats"></a>**Run stats.** `stats` returns `average` and `levels` (per party and box), `cap` with the living Pokémon `over` it, `causes` and `types` as `{name, count}` from most to least common, `shiny`, and `custom` as `{label, value}`. Pokémon hidden from the image count only toward `causes`. Set the cap and custom stats through `trainer`:

```js
({ run } = await api.command(run, { action: "trainer", key: "levelCap", value: "50" }));
({ run } = await api.command(run, { action: "trainer", key: "stats", value: "Wipes: 2\nFavorite: Pip" }));
const { over, causes } = await api.stats(run.id);
```

The browser API has `stats()`.

<a id="compare-attempts"></a>**Compare attempts.** Send `{}` or `{ others: [run IDs] }` to `POST /runs/:id/attempts`. The named run is always included first. Choose one save per attempt. A copy only counts if you select it.

```js
const solo = await api.compareAttempts(run.id);
console.log(solo.choices); // other active runs of this edition
const earlier = solo.choices.find(r => r.title === "Attempt 1");
const report = await api.compareAttempts(run.id, earlier ? [earlier.id] : []);
console.log(report.totals, report.records.streak, report.opponents, report.causes);
// When the player explicitly wants a fresh attempt, pass retry.create to
// api.create with a title and optionally one of retry.starters.
// await api.create({ ...report.retry.create, title: "New attempt" }, crypto.randomUUID())
```

`choices` lists eligible IDs, titles and visible starters. `attempts` gives each selected run’s badges, checkpoints, next boss, wins, wipes, longest deathless streak (`best`), catches, deaths and guide completion. `totals` counts attempts, finishes, catches (`caught`), deaths and wipes. Only the guide’s completion fight counts as a finish. `records` includes `badges`, `streak` and `wins`, each with a `value` and all tied `runs` above zero. `opponents` groups fights with losses by step and opponent and ranks them by wipes and then deaths. `causes` groups recorded causes ignoring case and straight vs curly apostrophes. `summary` is the text used by Copy summary.

`retry` returns a clean game profile as `create` options without the manual cap, plus `starters`. If the setup cannot become a profile, it returns `error` instead. The read never creates a run. The usual owner, retry-key and validation rules apply to the separate create request. Use active runs from one game. Custom names and generations must match and any pinned game data must be identical. Unknown fields return 400, missing, deleted or inaccessible additional runs 404, a deleted base 409 and duplicate or incompatible choices 422.

In the owner’s editor, `window.nuzlocke.v1.compareAttempts(others?)` works offline for the open run. The default is its saved selection. Pass `[]` for the current run only. `attemptSelection()` reads the additional IDs remembered on this device. `attemptSelection(ids)` sets them and returns a copy. A bad selection throws 422, unavailable storage throws 507 on write, and guests cannot compare or change preferences (403). The UI saves a new attempt’s selection by passing the previous comparison’s IDs to this method after creation. Folder membership and shared data stay unchanged.

<a id="run-report"></a>**Run report.** `GET /runs/:id/run-report` returns the same read-only snapshot as **Game → Run report**. It takes no options. A missing or inaccessible run returns 404. The browser method also works offline.

```js
const report = await api.runReport(run.id);
// In the editor use window.nuzlocke.v1.runReport()
console.log(report.summary, report.next.over);
const wipeAttempts = report.fights.battles.filter(b => b.result === "wipe");
const lost = report.memorial.filter(m => m.cause?.includes("Poison"));
const open = report.encounters.areas.filter(a => a.state === "open");
```

- `summary` is the copyable text. `party` lists visible members in slot order. `badges` has earned and total counts with manual corrections. `next` includes the next guide boss, effective cap, suggested and manual caps and the active party members over the effective cap. Unavailable caps and bosses are null.
- `fights` counts wins, losses, explicit wipes, wins without a recorded death (`clean`), the current such streak and its best length. Losses include wipes. A loss or recorded death breaks a streak. `opponents` groups attempts by step and optional opponent, sorted by deaths, wipes and attempts. `battles` lists the newest first, with attempt number, result, casualties and causes, notes and any recorded team. The member IDs distinguish teammates after a rename or evolution.
- `deaths` counts distinct visible losses in this game, including Dead box members without journal entries. `memorial` lists newest first, followed by those of unknown order (`recorded: false`). Neither includes deaths carried from another game of a Generationlocke. These remain in the roster and raw journal. Levels are current roster values.
- `encounters` follows the same visible areas and gift rules as `areas`. It includes total, caught, missed and open counts, `areas` in guide order and `percent`, rounded from caught / (caught + missed) or null if none are resolved. Search by name, species, step, cause or opponent in the returned rows. Hidden Pokémon are omitted.

<a id="types"></a>**Team types.** Send `{}` for the party, or `{"party": [member IDs]}` to try a lineup up to the run’s party size. `abilities` (default true) counts recorded abilities such as Levitate. Returns `gen`, `members` and one row per attacking type: `factors` in member order (`null` when unknown), counts of `weak`, `resist` and `immune`, and `best`, the team's strongest hit on that type as `{member, move, factor}`. Members without recorded moves use likely level-up moves and have `estimatedMoves: true`. To save a swap, send `set` commands for `slot`.

```js
const { rows } = await api.types(run.id, { party: ids });
rows.filter((r) => r.weak > r.resist + r.immune).map((r) => r.type);
```

The browser API has `await types(options)`.

Both `types` and `analysis` skip unhatched eggs in the current party. Matchup indices follow the remaining members in slot order. Eggs keep their slots in the run, and bench suggestions skip them too. An explicit `party` array still lets you model a future lineup, including an egg’s species. For example, `await api.types(run.id, { party: [egg.id] })` previews that species without hatching it.

<a id="search"></a>**Search.** Words match the start of any word in a name or species. `field:value` looks in one field:

| Kind | Fields |
| --- | --- |
| Text | `name`, `species`, `type`, `tera`, `move`, `item`, `ability`, `nature`, `gender`, `form`, `box` (or `box:party`), `game`, `met`, `method`, `ball`, `status`, `linked`, `notes` |
| Number | `level`, `metlevel`, `friendship`, with `:`, `!=`, `>`, `>=`, `<`, `<=` or a range such as `level:10..20` |
| Yes or no | `shiny`, `egg`, `gift`, `alpha`, `mvp`, `hidden` |

Terms side by side must all match. Use `|` or `OR` for either, `!`, `-` or `NOT` to exclude, parentheses to group, quotes for spaces, and `*` or `?` as wildcards. A search that can't be read returns 422 with the reason. The limit is 200 characters.

```js
const { members } = await api.search(run.id, "(type:water | type:ice) level>=30 !box:dead");
const csv = await api.csv(run.id);
```

<a id="showdown"></a>**Showdown teams.** `writeTeam` gives the party as text for Pokémon Showdown. `readTeam` reads such text and adds nothing. Each entry in `pokemon` has a `species`, `name`, `level`, `details` and `notes`, and `skipped` lists blocks that couldn't be read. A set without a level is 100, as on Showdown. In a strict run, details the game doesn't have are left out and named in `notes`.

```js
const { pokemon } = await api.readTeam(run.id, pasted);
for (const { notes, ...set } of pokemon) ({ run } = await api.command(run, { action: "add", ...set }));
const text = await api.writeTeam(run.id);
```

Over HTTP, `GET` returns `{text}` and `POST` takes `{text}`. The browser API has `await readTeam(text)` and `await writeTeam()` for the open run.

<a id="conditions"></a>**Battle conditions.** `conditions` asks “what if” without changing the run. Party changes go by member ID and opponents’ by their place in the team, from `"0"`.

```js
const { matchups } = await api.analysis(run.id, {
  step: "Cynthia",
  conditions: {
    field: { weather: "Sand", crit: false, opponents: { stealthRock: true, spikes: 1 }, party: { reflect: true } },
    party: { [member.id]: { boosts: { Atk: 1 }, details: { item: "Choice Band" } } },
    opponents: { 2: { hp: 60, status: "par" } },
  },
});
matchups[0].deal[0]; // { name, damage: { min, max, hp, … }, ko: { n: 2, chance: 1, text: "guaranteed 2HKO after Stealth Rock…" } }
```

- **field** takes `weather` (`Sun`, `Rain`, `Sand`, `Hail`, `Snow`, `Harsh Sunshine`, `Heavy Rain`, `Strong Winds`), `terrain` (`Electric`, `Grassy`, `Misty`, `Psychic`), `gravity`, `trickRoom`, `crit` and `double`. A guided fight that’s a double battle in the game is `double` unless you say otherwise. Its `party` and `opponents` sides take `stealthRock`, `spikes` (0–3), `reflect`, `lightScreen`, `auroraVeil`, `tailwind` and `helpingHand`.
- **A Pokémon** takes `hp` (percent), `status` (`brn`, `psn`, `tox`, `par`, `slp`, `frz`), `boosts` (−6 to 6 for `Atk`, `Def`, `SpA`, `SpD`, `Spe`), `tera`, `level`, `moves`, `hits` and `details`. An empty detail removes it.
- Anything the generation doesn’t have returns 422.
- A Pokémon’s `moves` list the `stages` they change, such as `{ self: { Atk: 2 } }` for Swords Dance or `{ foe: { Def: -2 } }` for Screech. Pass them back as `boosts`.
- `ko` counts uses of the move. It is null when a KO takes more than nine uses or can’t be worked out. `chance` is left out when it’s only possible.
- `double` in the response says which rules it used.
- `nature` and `ivs` report known values, including any trial changes. `ivs` maps stat names to numbers and omits unknown values. `assumedIVs: true` marks an opponent whose IVs aren’t known, so they count as 31.

In guided [HeartGold and SoulSilver](battle-analysis.md#heartgold-and-soulsilver), [Black and White](battle-analysis.md#black-and-white) and [Black 2 and White 2](battle-analysis.md#black-2-and-white-2) runs, both APIs return the trainer's own IVs and nature. The resulting stats have `estimate: false`.

Use the current party order when supplying opponent indices. The editor remaps older HeartGold and SoulSilver plans saved in this browser, including switches and targets in branches. External plans should check the returned lineup before replay.

```js
const will = await api.analysis(run.id, { step: "Will" });
console.log(will.opponents.map(m => [m.species, m.nature]));
// Xatu (Relaxed), Jynx (Impish), Exeggutor (Naive), Slowbro (Brave), Xatu (Quirky)
```

```js
const { opponents } = await api.analysis(run.id, { step: "Lenora" });
opponents.map(m => [m.species, m.nature, m.ivs.HP]);
// [["Herdier", "Adamant", 6], ["Watchog", "Modest", 12]]
```

In Black 2 and White 2, `level` is the battle level. For Challenge Mode opponents, `statLevel` gives the original level used to calculate stats. A trial with a different `conditions.opponents[slot].level` uses that level for both and omits `statLevel`. This field is read-only. Sending it in a trial returns 400 for an unknown field.

```js
const input = { step: "Cheren · Challenge Mode" };
const { opponents: [patrat] } = await api.analysis(run.id, input);
// In the editor, use await window.nuzlocke.v1.analysis(input).
[patrat.level, patrat.statLevel, patrat.ivs.HP, patrat.nature, patrat.stats[0].value];
// [12, 11, 30, "Bold", "34"]
```

The Black 2 and White 2 guide marks Bianca's Route 1 and Cheren's Route 5 rematches with `memoryLink: true`. For those steps, pass the linked Black or White save's `starter` to choose a team from `variants`, even if this run has a recorded starter. Omitting it previews this run's starter, or the first variant if none is recorded. Hugh still follows this run's starter. The choice only affects the preview.

```js
const linked = { step: "Bianca · Route 1 rematch", starter: "Snivy" };
const bianca = await api.analysis(run.id, linked);
bianca.opponents[0].ivs.HP; // 30, versus 24 with Tepig or Oshawott
```

**Stats from the summary screen.** Pass any of `HP Stat`, `Atk Stat`, `Def Stat`, `SpA Stat`, `SpD Stat` and `Spe Stat` in the member's `details` as whole numbers from 1 to 999 written as strings. Gen I uses `SpA Stat` for Special. Use maximum HP for `HP Stat` and the percentage remaining for `hp`. The same input works with `window.nuzlocke.v1.analysis(input)`.

```js
const input = {
  party: [member.id],
  opponents: [{ species: "Snorlax", level: 50 }],
  conditions: { party: { [member.id]: { hp: 75, details: { "HP Stat": "178", "Atk Stat": "125" } } } },
};
const { party: [mine] } = await api.analysis(run.id, input);
mine.stats[mine.statNames.indexOf("Atk")]; // { value: "125", estimate: false }
```

Supplied values take precedence over IVs, EVs and nature for that calculation. Omit a stat to use its saved value or estimate. A numeric JSON value instead of a string returns 422. These trials leave the run unchanged.

**Critical-hit previews.** Set `crits` on a party member or opponent to preview individual attacks. For example, compare a critical Volt Switch with an ordinary Quick Attack.

```js
const trial = await api.analysis(run.id, {
  gen: 5,
  party: [member.id],
  opponents: [{ species: "Emolga", level: 25, details: { move1: "Quick Attack", move2: "Volt Switch" } }],
  conditions: {
    party: { [member.id]: { moves: ["Tackle", "Rock Blast"], crits: ["Rock Blast"] } },
    opponents: { 0: { crits: ["Volt Switch"] } },
  },
});
trial.opponents[0].moves[1].crit; // true
trial.matchups[0].take[1].damage; // critical range
trial.matchups[0].take[0].damage; // normal range
```

The same input works with `window.nuzlocke.v1.analysis(input)`. Use up to 12 distinct move names (up to 120 characters each) from that Pokémon’s current moveset. Unknown moves, duplicates, invalid lists and moves ineligible for a critical preview return 422. An empty list or omitted field clears the selection. The move description includes `crit: true` only for individually selected moves.

Selections affect damage ranges and knockout odds against each target, including the doubles `turn`. All strikes of a selected multi-hit attack use the critical setting. Defenses that prevent critical damage still apply. The separate `conditions.field.crit` switch applies to everyone. Individual previews leave `fight` and `strategy` outcomes alone. Use `result: "crit"` on a planned action to force a critical hit there.

**Multi-hit moves.** On either side, `hits` maps move names to whole numbers. Each entry applies to one Pokémon across matchups, doubles and planned turns. Use the same input with `window.nuzlocke.v1.analysis(input)` in the editor.

```js
const input = {
  gen: 9,
  party: [member.id],
  opponents: [{ species: "Snorlax", level: 50 }],
  conditions: {
    party: { [member.id]: { moves: ["Rock Blast"], details: { ability: "", item: "" }, hits: { "Rock Blast": 5 } } },
  },
  fight: { turns: [{ party: { [member.id]: { move: "Rock Blast", hits: 2 } }, opponents: { 0: { move: null } } }] },
};
const result = await api.analysis(run.id, input);
result.party[0].moves[0].hits; // { min: 2, max: 5, usual: 3, count: 5 }
result.matchups[0].deal[0].damage.hits; // 5
result.fight.turns[0].steps.find(s => s.side === "party").hits; // 2
```

For multi-hit moves, `min` and `max` reflect the generation, ability and held item. If they are equal the count is fixed. Omit the entry to use `usual`. The damage range covers all `count` strikes. An unknown or repeated move, a move outside the trial moveset, a fixed count, a fraction or a value outside the range returns 422. The existing `turn.moves[].hits` array still lists targets.

In Turn by turn, choose **Roll 2–5** to vary the count in each trial for that use of a move like Arm Thrust. The displayed plan and its `step.hits` keep the matchup count. Trials with a numeric count or no override keep using the selected count. This also works in saved plans, forks and called moves.

```js
// Use the Rock Blast example above.
input.fight.turns[0].party[member.id].hits = "roll";
input.fight.tries = 500;
const trial = await api.analysis(run.id, input);
trial.fight.odds.opponents[0]; // Fraction of trials in which the target fainted
```

The [two-to-five hit distribution](https://bulbapedia.bulbagarden.net/wiki/Multistrike_move) is 37.5%, 37.5%, 12.5%, 12.5% through Gen IV and 35%, 35%, 15%, 15% from Gen V. Skill Link fixes the count at five. [Loaded Dice](https://github.com/smogon/pokemon-showdown/blob/master/sim/battle-actions.ts#L880-L891) gives four or five with equal chances. The `"roll"` option is only for a named two-to-five hit move in a fight. Matchup settings, fixed-count moves and moves with separate accuracy checks like Triple Axel reject it with 422.

<a id="battle-turn"></a>**A double battle’s turn.** Send `turn` to play one turn with two out on each side. `{}` sends out the first two of each team. Party Pokémon go by member ID and opponents by their place.

```js
const { turn } = await api.analysis(run.id, {
  step: "Tate and Liza",
  turn: {
    party: [{ member: swampert.id, move: "Surf" }, { member: crobat.id, target: 1 }],
    opponents: [{ opponent: 0, target: crobat.id }, { opponent: 1, move: null }],
  },
});
turn.moves[0]; // In order: { member or opponent, move, target, reach, drawn, hits, speed, stopped }
turn.opponents[0]; // { opponent: 0, hp, left, min, max, chance } from everything that hit it
```

- Leave out `move` for the strongest one against the target. `null` means it doesn’t attack. Leave out `target` for the first foe.
- `reach` is `one`, `foes` or `all`. `target` is null unless it’s `one`. `drawn` means an ability such as Lightning Rod took the move.
- `stopped` means it’s certain to faint before it moves. `chance` is the chance to faint, from 0 to 1.
- A fight that isn’t a double battle returns 422, unless `conditions.field.double` is true.

<a id="battle-strategy"></a>**Find Optimal Strategy.** Pass `strategy: {}` to `POST /runs/:id/analysis`, `api.analysis(run.id, input)` or `window.nuzlocke.v1.analysis(input)`. Omitting the field skips the search. The UI setting only controls visibility. A search reads the same party, opponents and [battle conditions](#conditions) as Matchups. It changes no run, bag or saved plan.

```js
// From the browser console with a run and at least one battling party member.
const editor = window.nuzlocke.v1;
editor.showOptimalStrategy(true);
const battle = { opponents: [{ species: "Raticate", level: 20, details: { move1: "Quick Attack" } }] };
const options = { tries: 250, maxTurns: 16 };
const { strategy } = await editor.analysis({ ...battle, strategy: options });
const [best] = strategy.strategies;
console.log(best.deathless, best.won, best.faints);
const { fight } = await editor.analysis({
  ...battle, fight: { ...best.plan, tries: strategy.options.tries },
});
console.log(fight.turns, fight.odds);

// Supply quantities explicitly. Omit bag for an empty inventory.
if (strategy.bagItems.includes("Potion")) {
  const alternate = await editor.analysis({ ...battle, strategy: { ...options, bag: { Potion: 2 } } });
  console.log(alternate.strategy.strategies);
}
```

| `strategy` field | Accepted values |
| --- | --- |
| `leads` | Optional list of one party ID or two distinct IDs in doubles. One fixed lead in doubles leaves the second open. Omit to compare leads. |
| `bag` | Object mapping available item names to integer quantities from 1 to 999. Defaults to `{}`. The **No bag items in battle** rule forbids all entries. Both partners use the same bag. Held items come from the teams. |
| `ai` | Optional boolean. By default supported story encounters use trainer AI. Others use strongest attacks. `true` requires trainer AI and `false` selects strongest attacks. |
| `maxTurns` | Whole number from 1 to 30, default 16. Counts new turns, capped at 50 turns including the observed ones. |
| `tries` | Whole number from 1 to 500 per finalist, default 250. |
| `after` | Optional `{leads: {party: [...]}, turns: [...]}` from a [fight plan](#battle-fight). Supply all party leads and 1–49 played turns, including the active party actions. Omit the top-level `leads`. The starting bag must cover the played turns and all new uses. |

The extra `strategy` response has normalized `options`, `bagItems` available in this generation under the current rules, `explored` actions, `simulations` across screening and final trials, and up to three ranked `strategies`. Each has a replayable `plan` and fractions from 0 to 1. `deathless` counts wins with zero party deaths, `won` includes all wins, `lost` includes simultaneous wipes and `unfinished` counts battles still going at the limit. `faints` follows party order. `expectedDeaths` is the mean number of party members lost per trial. `meanTurns` includes played turns. Plans rank by `deathless` first and `won` second. See [how the search works](battle-analysis.md#find-optimal-strategy) for the limits of these estimates.

The returned `plan.turns` includes the expected follow-up attacks until the battle ends or the turn limit is reached. Reuse a turn with `after` to correct what happened. For example, set `opening.party[leadId].hits = 2` on Rock Blast to replay a two-hit result. Later uses can still roll independently. A pivot such as Volt Switch can report `step.pivot` with the incoming team index (`incoming`) and whether the switch `completed`. The end-of-turn team can differ if that Pokémon then faints.

```js
// Try the same battle after the first attack missed. Keep the original
// opponent choice and other assumptions unless you also specify changes.
const { leads, turns } = best.plan;
const opening = structuredClone(turns[0]);
const move = Object.values(opening.party).find(action => action.move);
if (move && fight.turns[0].steps.some(s => s.side === "party" && s.accuracy < 100 && s.accuracy != null)) {
  move.result = "miss";
  const after = { leads, turns: [opening] };
  const revised = await editor.analysis({ ...battle, strategy: { ...options, after } });
  console.log(revised.strategy.strategies[0].plan);
}
```

The search returns 400 for an invalid object or unknown field and 422 for unavailable AI, invalid leads, illegal quantities, prohibited items, unsupported teams or an impossible continuation, including a battle that has already ended. Normal Analysis errors for the selected teams and conditions still apply.

<a id="battle-fight"></a>**A whole fight.** Send `fight` to play a plan turn by turn, in single or double battles. Each turn starts from where the last one ended.

```js
const { fight } = await api.analysis(run.id, {
  step: "Cynthia",
  fight: {
    luck: "worst", // or "average" (the default) or "best", for your side
    leads: { party: [garchomp.id] },
    turns: [
      { party: { [garchomp.id]: { move: "Swords Dance" } }, opponents: { 0: { move: "Will-O-Wisp", result: "miss" } } },
      { party: { [garchomp.id]: { move: "Earthquake" } }, next: { opponents: [2] } },
      { party: { [garchomp.id]: { switch: starmie.id } } },
    ],
    tries: 200,
  },
});
fight.turns[0].steps[0]; // In order: { side, mon, kind, name, target, speed, accuracy, extra, strikes, notes, calls?, hits?, options?, forcedSwitch? }
fight.turns[0].after.party[0]; // { hp, max, status?, boosts, turns, spent?, … }
fight.over; // "party" or "opponents" for whoever won, "nobody", or null while it goes on
fight.odds; // { tries, won, lost, unhurt, party: [0.12, …], opponents: [1, …] }
```

- **Who.** In a plan, party Pokémon go by member ID and opponents by their place. In the answer, `mon` and `target` are places in `party` and `opponents`.
- **An action** has one of `move`, `switch` or `item`. Leave them all out for its strongest attack. `move: null` does nothing. `item` is a Potion, Super Potion, Hyper Potion, Max Potion, Full Restore, Full Heal or X item. `target` picks a foe in a double battle, `to` picks who U-turn or Roar brings in, and `calls` picks the move that Metronome, Assist or Sleep Talk uses.
- **`hits`** on a named move takes a number to override the matchup count for that turn, or `"roll"` to vary two-to-five hit moves in trials. If you supply `calls`, the count belongs to the called move. An invalid count or a missing move returns 422. Abilities and items can change mid-fight, so their limits apply when the move is used. The step reports the count used. A target’s `strikes` entry totals the damage from that use.
- **`result`** fixes an outcome for one move. Use a string for one choice or an array of one to three distinct choices in any order. Pick at most one roll (`low`, `average`, `high`), optionally with `crit` and one extra effect (`works`, or `par`, `frz` or `brn` for Tri Attack from Gen II). The roll uses the critical damage range when `crit` is set. `works` triggers the extra effect when possible. It can also mean waking up, thawing or using Protect twice in a row. The step’s `extra` gives the effect and its usual chance.
- `miss` and `stopped` each stand alone. `stopped` covers paralysis, confusion or infatuation. Empty arrays, duplicates, conflicting rolls, unknown values, a miss or stop paired with another choice, and arrays on a switch, item or `move: null` return 422.
- **`next`** lists who replaces the fainted at the end of that turn. Otherwise it’s the next in the team.
- **Retaliate** uses 140 base power instead of 70 if a Pokémon on the user’s side fainted on the previous turn, including from recoil. From Gen V, `before.faintedLastTurn` marks those sides with `party: true` or `opponents: true`. It’s absent after a turn without faints. This applies to planned turns, Strongest and trials. A standalone matchup uses 70 because it has no previous turn.
- **A strike** has `min`, `max` and `dealt`, `before` and `after` HP, and `chance`, how likely that hit was to knock it out if it lands.
- **`before` and `after`** hold the `field`, the turns left of anything that runs out in `clocks`, who’s `out`, both teams, and `coming`, attacks such as Future Sight that are still to land. A Pokémon’s `marks` are lasting effects such as `CONFUSION`, `TAUNT` or `MEAN_LOOK`, with the turns `left` where they run out. `sight` is its accuracy (`acc`) and evasion (`eva`) stages. `going` is a move that goes on by itself, such as Thrash or Rollout, with the turns `left`. `rage` is there while Rage builds.
- **`odds`** needs `tries`, up to 500. It plays the plan with random rolls, misses, critical hits, forced switches and effects. `won` and `lost` count outcomes through the last simulated turn. By default that is the last planned turn. `unhurt` means nobody in your party fainted, even if the battle is unfinished. The two teams’ lists are how often each one fainted. The same plan always gives the same odds.
- **`observed`** fixes the first N turns to the displayed preview in every trial. It accepts whole numbers from zero through the number of turns before the first fork. The default is zero. A strategy replanned with `after` sets this to the number of turns already played.
- **`finishBy`** optionally continues trials with automatic actions through the specified turn if the plan runs out. It accepts a whole number from 1 to 50. It never cuts off planned turns or adds rows to the preview. Invalid `observed` or `finishBy` values return 422.
- **Multi-hit criticals.** [Gen I repeats the first strike and Gen II onward checks each strike separately](https://bulbapedia.bulbagarden.net/wiki/Multistrike_move#Generation_II). Trials apply those checks to both fixed counts and `hits: "roll"` when the calculator provides individual strikes. To force every strike to be critical, set `result: "crit"` or turn on field criticals. A fixed damage roll without `"crit"` skips random criticals.
- **`ai: true`** has opponents choose as their game’s trainers do, wherever the plan doesn’t say. It covers story fights in Gen I to IV, except in Green, and returns 422 anywhere else. They attack, switch, use the items they carry, and pick who comes in next. Such a step has `options`, a list of `{ act, share }` with the likeliest first. They stay there when the plan sets something else. The plan goes with the likeliest, and `odds` draws a new one each time. It’s off unless you ask, because it gives away what a trainer is likely to do.
- The fight starts from `conditions`. Up to 50 turns. An unknown Pokémon or multiple actions for one Pokémon in a turn return 422.

For example, force Crunch’s highest critical roll and its Defense drop against Cynthia. In Generations II and III, Crunch lowers Special Defense (`SpD`). The same choices apply to the simulated fights in `odds` and to plans saved with `keepFightPlans`.

```js
const { fight: crunch } = await api.analysis(run.id, {
  step: "Cynthia",
  fight: {
    leads: { party: [garchomp.id] },
    turns: [{
      party: { [garchomp.id]: { move: "Crunch", result: ["high", "crit", "works"] } },
      opponents: { 0: { move: null } },
    }],
    tries: 200,
  },
});
const hit = crunch.turns[0].steps.find((s) => s.side === "party").strikes[0];
hit.crit; // true
hit.dealt; // highest critical damage, capped by remaining HP
crunch.turns[0].after.opponents[0].boosts.Def; // -1 if Spiritomb survives
```

The move’s `extra` is either `null` or `{ text, chance, choices? }`. The text is the outcome label and the chance is a percentage, rounded to one decimal place when needed. It reflects the battle generation, including an explicit `gen`, and modifiers such as Serene Grace. A forced `works` cannot give a move an effect it lacks in that game. In Gen I, `boosts.SpA` stores the single Special stage shown as **Spc**. In Gen VI, Diamond Storm checks once for each target hit and `works` forces every eligible check. From Gen VII it checks once for the entire move.

```js
// Choose a lead that exists in both generations, such as Smeargle. This leaves the run unchanged.
const leadId = run.members.find(m => m.slot).id;
const tryHit = async (move, gen, result) => {
  const { fight } = await api.analysis(run.id, {
    gen, party: [leadId], opponents: [{ species: "Snorlax", level: 100 }],
    fight: { turns: [{
      party: { [leadId]: { move, result } },
      opponents: { 0: { move: null } },
    }] },
  });
  return fight.turns[0].steps.find(s => s.side === "party");
};
(await tryHit("Acid", 3, "works")).extra; // { text: "−1 Def to foe", chance: 10 }
(await tryHit("Acid", 4, "works")).extra; // { text: "−1 SpD to foe", chance: 10 }
(await tryHit("Waterfall", 3, "works")).extra; // null
(await tryHit("Tri Attack", 3, ["high", "crit", "brn"])).extra.choices;
// [{ result: "par", chance: 6.7 }, { result: "frz", chance: 6.7 }, { result: "brn", chance: 6.7 }]
```

For **Tri Attack** from Gen II, replace `works` with one of `par` (paralysis), `frz` (freeze) or `brn` (burn) to specify the status. The picker uses the same `choices` returned by the API. Immunities remove choices without redistributing their chances. For example, `conditions.field.weather` set to `"Sun"` removes `frz` unless the target is sheltered or an ability suppresses weather. If a selected status becomes impossible the hit can still deal damage. A generic `works` uses the first eligible choice in the planned turn and draws among eligible choices in simulations. In Gen II only, `works` on an already frozen target can force a thaw. A Gen I status choice, two statuses, a status plus `works`, or a status on a switch, item, pass or unrelated named move returns 422. An automatic or called move only applies the requested status when it resolves to Tri Attack.

For a guaranteed stat change, the move’s `stages` describes it without a target. For instance, with a Gen V Venusaur that knows Growth, `conditions.field.weather` changes both the reported stages and the turn. The fight also accounts for active Pokémon that suppress weather.

```js
const venusaur = run.members.find(m => m.species === "Venusaur");
const sunny = await api.analysis(run.id, {
  gen: 5, party: [venusaur.id], opponents: [{ species: "Snorlax", level: 50 }],
  conditions: { field: { weather: "Sun" } },
  fight: { turns: [{
    party: { [venusaur.id]: { move: "Growth" } }, opponents: { 0: { move: null } },
  }] },
});
sunny.party[0].moves.find(m => m.name === "Growth").stages.self; // { Atk: 2, SpA: 2 }
sunny.fight.turns[0].after.party[0].boosts; // { Atk: 2, SpA: 2 }
```

The offline equivalent is `await window.nuzlocke.v1.analysis(options)` with the same object passed as the second argument above. See [move effects by generation](battle-analysis.md#move-effects-by-generation) for the other differences.

**Forced switches.** Dragon Tail, Circle Throw, Roar and Whirlwind draw from the living Pokémon off the field when the move takes effect. A Pokémon that just switched out can come right back in. Set `to` on the attacker's action to plan for a particular replacement. Use a party member ID when your Pokémon gets dragged out, or a zero-based opponent place when theirs does. Omit `to` to return to random selection.

```js
// A Black run with three party members. The second one switches in before Dragon Tail.
const [lead, sent, reserve] = run.members.filter(m => m.slot).sort((a, b) => a.slot - b.slot);
const { fight } = await api.analysis(run.id, {
  opponents: [{ species: "Druddigon", level: 35, details: { move1: "Dragon Tail" } }],
  fight: {
    turns: [{
      party: { [lead.id]: { switch: sent.id } },
      opponents: { 0: { move: "Dragon Tail", to: reserve.id } },
    }],
    tries: 200,
  },
});
fight.turns[0].steps.find(s => s.side === "opponents").forcedSwitch;
// On success, { side: "party", eligible: [0, 2], incoming: 2, mode: "chosen" }
```

The step includes `forcedSwitch` only if a switch happened. `eligible` and `incoming` are places on `side` before entry hazards. With no eligible pick in the plan, `mode` is `"only"` for a single replacement or `"random"` for several. The preview shows the first eligible Pokémon so later turns stay stable. Each simulation draws uniformly from its own eligible bench. A known pick that becomes active or faints falls back to the same behavior. An unknown ID or place returns 422.

**Forks.** A plan can split after its last turn. `forks` lists two or more ways on, each with its own `turns` and maybe its own `forks`:

```js
const { fight } = await api.analysis(run.id, {
  step: "Cynthia",
  fight: {
    turns: [{ party: { [garchomp.id]: { move: "Swords Dance" } } }],
    forks: [
      { turns: [{ party: { [garchomp.id]: { move: "Earthquake" } } }] },
      { turns: [{ party: { [garchomp.id]: { switch: starmie.id } } }, {}] },
    ],
    tries: 200,
  },
});
fight.forks[1]; // { turns, over, odds, forks? }
```

A fork in the answer holds only its own turns, numbered on from the ones before it. Its `odds` are for the whole way there. A fork needs at least one turn. A plan can end in up to 12 ways, each up to 50 turns long, and anything else returns 422.

The browser API keeps plans for the open run in this browser: `await fightPlans(step)` returns them and `await keepFightPlans(step, plans)` replaces them. Each is a `fight` without `tries`, plus a `name`, up to eight for each fight. They aren’t part of the run. An open Analysis window shows a change the next time it opens.

<a id="fight-plan"></a>**Fight plan.** Each matchup in an analysis has a `race`: `{result, move?, answer?, turns, survives, cost, faster}`. `result` is `safe`, `wins`, `risky`, `unknown` or `loses`, assuming the worst rolls for your party. `unknown` means it might win, but some of the opponent's damage can't be worked out. Needing more than 10 hits counts as `loses`. `turns` is hits to win, `survives` is hits it can take, and `cost` is the most health it can lose in percent. Null means never or unknown. The response's `plan` sums these up:

```js
const { party, opponents, plan } = await api.analysis(run.id, { step: "Brock" });
plan.covered; // Opponents someone in the party beats
plan.opponents[0]; // { opponent: 0, best: { member, ...race }, oneShots: [member, …] }
plan.threats; // Opponent indices nobody beats, most dangerous first
plan.bench; // Up to three boxed Pokémon that beat a threat: { id, name, species, level, covers }
```

See [battle estimates](battle-analysis.md#the-plan) for what the plan leaves out.

**Concurrency and retries.** Supply the last observed target run revision on each command, including copy, delete and restore. Use one unique `Idempotency-Key` header per intended write (1–128 letters, digits, periods, underscores, hyphens or colons). Persist that key and request body before sending. Retrying the same path and bytes with that key returns 200, `status: "duplicate"`, the original edit ID and revision, and the latest run snapshot, even after restart. Without a key, a repeated creation creates a new run. Keys span all routes. After a conflict, read the current run and reconsider the change before submitting a new request.

Errors use `{"error":"message"}`. Expect 400 for malformed input or unknown parameters, 403 for nonlocal requests, 404 for missing resources, 405 for unsupported methods, 409 for conflicts or key reuse, 413 for oversized requests, 415 for wrong media types, 422 for invalid values and 428 for missing revisions.

## Party size

`GET /catalog` includes `partySize: { min: 1, max: 30, default: 6 }`. The current value is in `GET /runs/:id/roster` and `window.nuzlocke.v1.roster().partySize`. In the run itself, omitted `partySize` means 6. Copies, backups and the next game of a Generationlocke keep the limit.

```js
const { run: start } = await api.create({ starter: "Pikachu", game: "yellow", guided: true, partySize: 8 });
const { run: pair } = await api.command(start, { action: "add", species: "Pidgey" });
const { run: solo, id } = await api.command(pair, { action: "partySize", size: 1, boxId: "0" });
await api.command(solo, { action: "reverse", ref: id });
```

The browser accepts the same command via `window.nuzlocke.v1.command({ action: "partySize", size: 12 })`. The server returns the edit ID and updated run. Reducing the limit keeps the first Pokémon in slot order, closes gaps when necessary and moves the rest to the specified box. Increasing it leaves the boxes alone. One undo restores the previous slots and limit. A changed lineup invalidates a queued shrink. New catches fill open places, then go to the first box. Game-save updates respect smaller limits. Custom opponent teams in Analysis remain limited to six.

Send a current revision and retry with the same idempotency key. A size outside 1–30, a fraction, or a missing or unnecessary destination returns 422. An unknown destination returns 404. An unchanged size, stale revision or conflicting change returns 409.

## Spreadsheet order

`GET /runs/:id/spreadsheet` and `api.spreadsheet(id, options?)` return committed rows without writing a revision or changing any editor’s view. Omit both options for original order. Use `by` with `name`, `species` or `level` and an optional `direction` of `asc` (default) or `desc`. The catalog lists the choices under `spreadsheet.fields` and `spreadsheet.directions`.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const result = await api.spreadsheet("red", { by: "level", direction: "desc" });
console.table(result.groups[0].members);
```

The response is `{revision, sort, groups}`. The `sort` value is `null` for original order or `{by, direction}`. Each group has `id`, `name` and an array of `members` with `{id, name, species, level}`. The party comes first with ID `party`, followed by every box in saved order, including empty boxes. Each group sorts independently. Name uses the nickname field, which starts as the species. Text uses English ordering, ignores case and accents and compares embedded numbers numerically. Levels are numeric. Equal values keep party slot order or the original order in their box.

In the editor, `window.nuzlocke.v1.spreadsheet()` reads this tab’s spreadsheet order, including pending local edits, even in Box Mode. Passing options switches the Pokémon panel to Spreadsheet Mode and sets its order until reset or reload. This affects only the current tab. The returned data is a detached snapshot.

```js
const editor = window.nuzlocke.v1;
const sorted = editor.spreadsheet({ by: "species" });
console.table(sorted.groups[0].members);
editor.spreadsheet({}); // Restore slot and box order.
```

Unknown keys and repeated HTTP parameters return 400. Invalid fields or directions, including a direction without a field, return 422. A missing run returns 404. The browser throws errors with the same `status` for invalid options and preserves the prior view.

## Bulk editing

Send one `bulk` or `removeMany` command to `POST /runs/:id/commands` with a current `revision` and an `Idempotency-Key`. The [JavaScript client](#javascript-client) supplies both. Use IDs from the same run snapshot or from a [spreadsheet](#spreadsheet-order) or search at that revision. The editor calls `window.nuzlocke.v1.command(input)` with the same fields, supports offline writes, and returns a detached `{id, run}` immediately. The browser’s `undo()` and `redo()` each apply to the whole batch.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const { run: start } = await api.create({ game: "red", starter: "Squirtle", guided: true });
const { run: pair, id: bird } = await api.command(start, { action: "add", species: "Pidgey", level: 4 });
const found = await api.search(pair.id, "box:party level<=10");
if (found.revision !== pair.revision) throw Error("Refresh the roster before editing.");
const { run: raised } = await api.command(pair, {
  action: "bulk", members: found.members, values: { level: "+2", gift: "1" },
});
const { run: edited } = await api.command(raised, {
  action: "bulk", rows: [
    { id: bird, values: { name: "Pip", level: 10 }, destination: "0" },
    { id: raised.members[0].id, values: { notes: "Starter", gift: "" } },
  ],
});
const clear = await api.command(edited, { action: "removeMany", boxId: "0" });
const restored = await api.command(clear.run, { action: "reverse", ref: clear.id });
console.log(restored.run.members.map(({ name, level }) => [name, level]));
```

**Apply one change** with `members` (a nonempty list of distinct member IDs) and `values`, `destination` or both. **Edit individual rows** with `rows: [{id, values?, destination?}]` instead. The app turns pasted cells into these rows. Use each ID only once. Omitted fields stay unchanged. Identical values are skipped.

- `GET /catalog` lists `bulkFields`. The run's `roster().schema` further restricts fields in Strict mode. Names and species are nonempty strings of up to 32 characters. Changing species updates a default nickname unless you supply a nickname. In Strict mode it also selects the new species’ fixed gender unless you supply `gender`.
- `level` accepts an integer from 1–255 (1–100 in Strict mode) or a signed integer string such as `"+2"` or `"-1"` relative to each Pokémon. An out-of-range result rejects the entire edit. Detail values are strings. Send `"1"` for true flags and `""` to clear a flag or optional detail. Gender accepts `Male`, `Female`, `Genderless` or `""`.
- `destination` accepts `"party"`, `"0"` for the first box, or a box UUID. Members already there keep their places. The command frees outgoing party slots first, then fills open positions in request order. All incoming Pokémon must fit. Use [partySize](#party-size) to make room.
- `removeMany` takes either `members` or one `boxId`, including `"0"`. It removes the selected Pokémon or everyone in that box, preserving the box. Their catches and losses leave the journal. Existing victory snapshots remain. To delete a box and keep its occupants, use `remove` with `boxId`.

HTTP returns 200 with `{status, id, revision, run}`. A retry with the same key and body returns the original edit ID. History records a bulk field edit as `update` and a deletion as `removeMany`. An overlapping field edit, a changed destination or an outdated box membership can block an offline write. Other players’ unrelated changes survive.

Expect 400 for mixed request forms or unknown fields, 404 for missing members or boxes, 409 for a stale revision, a full party, an empty box or an unchanged batch, and 422 for invalid levels, details, duplicate IDs or empty selections. If the edit or its undo exceeds 4 MiB, the command returns 413. Reduce the selection or number of fields and try again.

## Game tracking

In the editor, choose **Game → Connect game**. A watch uses a read-only file handle for this tab. A cartridge dump uses a single byte snapshot. Both compare supported retail and ROM hack saves locally. Emulators can delay writing a save to disk. Background reads require two matching samples and browsers may slow down background tabs. A save state or a ROM cannot substitute for an in-game save.

### Review a snapshot

Use the same planner over HTTP or in the browser. HTTP sends bytes to the server you chose. The editor's file watcher never sends the file or its name to the server.

```js
// Continue with api, run and bytes from the game save example.
const result = await api.readTrackedSave(run.id, bytes, { boxes: { 3: "Dead" } });
console.log(result.warnings, result.party, result.battles, result.candidates);
// Only include losses the player actually confirmed.
const confirmed = []; // e.g. [{ member: result.candidates[0].member, cause: "Poison" }]
if (result.hasChanges || confirmed.length) {
  const key = crypto.randomUUID();
  await api.command(run, { ...result.command, deaths: confirmed }, key);
}
```

`POST /runs/:id/track` accepts an octet stream and optional JSON query parameters `boxes` (same destinations as `/save`) and [`matches`](#correct-a-match). The paired version comes from the open run. The result has `trainer`, `trainerId`, `boxes` (number, count and sample names), `party` (member, name, species, level, slot, fallen, hp and maxHp where available), `changed`, `added`, `missing`, `battles`, `warnings`, `candidates`, `hasChanges` and a `command`. A candidate includes `member`, `name`, `species`, `level`, `reason`, `confirmed` and optional `cause`. Save evidence is always unconfirmed. A Pokémon in a PC box mapped to Dead goes to ordinary storage unless a loss is confirmed. A party member saved at zero HP stays alive by default. A [Gym team](#game-saves) requires both the badge and a save inside that Gym. The watcher never counts a missing Pokémon as dead or revives a fallen team member.

Send the returned `track` command with the original revision and a unique idempotency key. Keep its opaque `base` and add `deaths: [{ member, cause?, step? }]`. The cause takes 1–120 trimmed characters. A step must name a win or loss in this update. Without a step, the loss belongs to the optional `battle` or stands on its own. An accepted update is one history entry and one undo, including the Dead box if it needed creating. Reuse the same key and body for a retry. A different trainer ID, previously recorded death or stale review returns 409. Review again against the current run. Invalid saves, unsupported games and invalid choices return 422. Oversized writes return 413.

Eggs occupy party slots without an HP reading or loss candidate, including at 0 HP and in a PC box mapped to `Dead`. A tracking command that lists an unhatched egg in `deaths` returns 422. A later reading can show `"hatched"` in the matched member’s `changes` and clear its `egg` flag in the same edit. Check `identities` before accepting, especially if the run has several members of that species.

### Watch a save in this tab

```js
const t = window.nuzlocke.v1.tracking;
t.configure({ automatic: true, deaths: "review" });
// Call the picker from a user gesture in a browser that supports file handles.
const [handle] = await window.showOpenFilePicker();
await t.connect(handle);
const { pending } = t.state();
if (pending) console.log(pending.warnings, pending.candidates, pending.command);
// After checking the preview, apply only the progress or pass confirmed losses as argument two.
if (pending && !pending.stale) t.apply(pending.id, []);
t.pause();
t.pause(false);
await t.check();
t.disconnect();
```

- `await t.readSave(bytes, { boxes?, matches? }?)` previews without connecting. `await t.connect(bytes, fileName?)` checks a single dump using the browser's remembered box choices. A new dump can follow an accepted or skipped review. With a handle, the tab watches automatically until disconnected or closed. Switching runs or games disconnects.
- `t.state()` returns a detached snapshot of `connected`, `watching`, `paused`, `busy`, `error`, `options` and, when connected, the run ID, file name, trainer, trainer ID, last successful change time in milliseconds, update and death counts, box choices, PC list and party. A pending review adds `pending.id`, `pending.stale` and the preview fields. No handle or file bytes are returned.
- `applied` counts accepted edits during this connection. `losses` counts deaths accepted during this connection that remain in the journal. `party[].fallen` reflects the run's death records and Dead boxes. `t.subscribe` reports changes after Undo and Redo, even while paused. Undo dismisses that same loss signal until it clears. The observed `hp` can still be zero.
- `t.configure({ automatic?, deaths? })` sets tab preferences. Automatic progress defaults on after the first review. Warnings or potential losses hold the whole update for review. Use `deaths: "manual"` to keep logging losses yourself or `"review"` (default) to see suggestions. `await t.refresh(boxes?, remember = false)` recomputes the current review, optionally changing box choices. Passing true remembers the supplied choices for this trainer on this device.
- `t.apply(id, deaths = [])` takes the current review ID and only accepts listed candidates. Unchecked suggestions stay dismissed for this connection until the evidence clears. `t.skip(id)` skips this snapshot. `await t.check()` requests an immediate read of a watched file. Reading waits during a review or pause. `t.pause(boolean = true)` and `t.disconnect()` control the session. These operations return the new state. Applying an edit also returns its `id`. Guest connections are rejected with 403. Missing or stale reviews and file permission failures return 409.

### Copy tracked HP into a forecast

The **Use tracked HP** button takes a snapshot from the local connection. Call `tracking.analysisHP()` after accepting a save or live review. It returns `undefined` with no source or battlers, `{ reason }` if copying is unavailable, or a detached `{ conditions: { party } }` for battle analysis. You can reuse a snapshot without reconnecting or changing the run.

```js
const editor = window.nuzlocke.v1;
const snapshot = editor.tracking.analysisHP();
if (snapshot?.conditions) {
  const input = { ...snapshot, step: "Lenora", fight: { turns: [{}] } };
  const forecast = await editor.analysis(input);
  console.table(forecast.fight.turns[0].before.party);
  // A synced client can reuse the same values over POST /runs/:id/analysis.
  // await api.analysis(editor.get().id, input);
}
```

Each `conditions.party[memberId].hp` is the percentage `100 * currentHp / maxHp`, including fractions. Keep that precision to preserve, for example, 1 HP out of 305. The browser checks the entire non-egg party against the reviewed reading. A paused, offline, skipped, unmatched or pending reading, a missing max HP stat, a 0 HP party member or a conflicting edit prevents copying. The editor also checks the levels and maximum HP being tried. The snapshot covers health only. New samples leave existing forecasts alone. Closing the dialog ends the temporary override. The browser keeps current HP out of run data.

### Custom party layouts

`GET /catalog` includes `partyLayouts` with the format, schema, size limits and a synthetic example. Get the dependency-free ES module with `GET /layout-reader.js` or `await api.layoutReader()`. Save the reviewed module as `layout-reader.mjs` and run it on the device with the file. The server accepts no binary layout uploads. See the [complete schema and worked example](party-layouts.md).

```js
import { checkLayout, decodeLayout, exampleLayout, exampleSample } from "./layout-reader.mjs";
const layout = checkLayout(exampleLayout());
const { frame, fields, trainerId } = decodeLayout(exampleSample(), layout);
console.table(fields);
console.log(trainerId, frame.party, frame.bench);
```

`checkLayout(input)` returns a detached, normalized layout. `decodeLayout(bytes, input)` accepts Uint8Array and returns `{layout, frame, fields, trainerId?}`. Each header or party field reports `{name, at, hex, value}` with a byte offset from the start of the sample. The PC uses the same record format and skips HP. The reader throws with `status: 422` for a malformed layout, bad length or signature, overlapping fields, invalid values, duplicate identities or unknown IDs. A frame can carry `form` on each Pokémon. Use an actual sample and verify the selected run and trainer before sending the frame. Only selected data from the frame goes to the HTTP API.

```js
// api is a connected client. run is the current run snapshot.
const review = await api.readLive(run.id, { frame });
console.log(review.warnings, review.identities, review.candidates);
```

Apply the reviewed `command` with a current revision and a stable request key. Carry the returned `bindings` forward only after approval. Omit `previous` for separate manual reads. See [match correction](#correct-a-match) for `matches`, pending changes and stale errors.

The browser adds run-specific checks. These methods work offline. The following uses an author-supplied `profile` object and a `file` chosen by the player.

```js
const tracking = window.nuzlocke.v1.tracking;
const bytes = new Uint8Array(await file.arrayBuffer());
const chosen = tracking.checkLayout(profile);
const sample = tracking.readLayout(bytes, chosen);
console.table(sample.fields);
// After checking the sample, start a review. This does not apply an edit.
const state = tracking.connectLayout(bytes, chosen);
console.log(state.layout, state.pending?.warnings, state.pending?.identities);
```

Use `tracking.exampleLayout()` and `tracking.exampleSample()` to explore the format. The built-in example button only previews data. `tracking.readLayout` also checks the trainer ID when both sides have one and validates the party against the run. `tracking.connectLayout(bytes, layout)` starts a local file session and returns a detached tracking state with `layout: true`. Use `tracking.rematch`, `refresh`, `apply` and `skip` as for a saved game. While connected, pass only `tracking.connectLayout(newBytes)`. A repeated accepted sample creates no new edits. A failed read preserves the last valid party. Use `tracking.disconnect()` to change layouts. Samples require review even with automatic progress on. The layout and source keys stay out of shared run data. Guests cannot connect (403). A pending review, changed trainer or different layout can block a read (409).

### Correct a match

Save and live previews include `identities` and `matchOptions`. Each identity lists an incoming `row` (one-based), `species`, `name`, `level`, `slot`, `check` and, when available, PC `box`, met `area`, loss `reason`, matched `member` ID and explicit `choice`. Rows with no potential match and no choice can be omitted. Inspect rows with `check: true` before enabling automatic updates. `matchOptions[species]` lists eligible member IDs for that species and its earlier stages in this run. An absent list is empty. Fallen members cannot be revived.

```js
// The player decided the flagged row is a second catch.
const t = window.nuzlocke.v1.tracking;
const { pending } = t.state();
const row = pending?.identities.find(m => m.check);
if (row && !pending.stale) {
  const choices = Object.fromEntries(pending.identities.filter(m => m.choice).map(m => [m.row, m.choice]));
  choices[row.row] = "new"; // or an ID from pending.matchOptions[row.species]
  const { pending: revised } = await t.rematch(pending.id, choices);
  console.log(revised.id, revised.changed, revised.added, revised.candidates);
  // Check the revised candidates before calling t.apply(revised.id, confirmed).
}
```

`await t.rematch(id, matches)` replaces all choices for the pending reading. An empty object restores automatic matching. It returns a new state and review ID without editing the run. Only accepting the review remembers unique source identifiers for this connection. Refreshing the reading or changing PC destinations clears unaccepted choices. Recheck battle and loss decisions after any change. Missing or stale review IDs return 409.

For stateless reads supply `matches` as a JSON query parameter on `POST /runs/:id/track` or in the JSON body of `POST /runs/:id/live`. For example, call `await api.readTrackedSave(run.id, bytes, { boxes, matches: { 1: "new" } })` or `await api.readLive(run.id, { frame, matches: { 1: run.members[0].id } })`. The same options work with `t.readSave` and `t.readLive`. Reuse row numbers only with the exact same input and box mapping. Review and submit only the revised command. Carry forward only its accepted live bindings. Invalid rows, unrelated or duplicate targets and more than 64 choices return 422.

### Team image

**Game → Connect game → Team image** runs experimental English OCR locally. In an owner's browser call `window.nuzlocke.v1.tracking.recognizeTeam(image, options?)`. It takes a PNG, JPEG or WebP Blob or File up to 12 MiB and 16 megapixels, and resolves to text, possibly empty. Optional `crop` has integer pixel coordinates `{ x, y, width, height }` from the oriented image's top left. It must fit the image and be at least 20 by 10. Optional `signal` is an AbortSignal. Cancellation rejects with its reason. Invalid images or regions return 422, a timeout 408 and an unavailable engine 503. The worker and language data load from this site when first used. No image goes to the server.

```js
const t = window.nuzlocke.v1.tracking;
// file is a File supplied by the caller. Omit crop for a whole image.
const text = await t.recognizeTeam(file, { crop: { x: 0, y: 0, width: 500, height: 320 } });
const draft = t.readTeamScreen({ text });
console.table(draft.rows);
```

The same two read-only JSON operations are available as `t.readTeamScreen(input)` offline, `await api.readTeamScreen(run.id, input)` and `POST /runs/:id/team-screen`. The browser editor uses local operations. An explicit HTTP request sends the supplied text or rows to the server.

```js
// Example for a run with one Mudkip. Inspect the suggestions and correct them first.
const draft = await api.readTeamScreen(run.id, { text: "Mudkip Lv. 16 44/44\nPoochyena Lv. 10 0/31" });
const rows = [
  { member: draft.rows[0].member, level: 16 },
  { species: "Poochyena", level: 10, loss: true, cause: "Mach Punch" }, // player confirmed
];
const plan = await api.readTeamScreen(run.id, { base: draft.base, rows });
console.table(plan.items);
// After approval, submit plan.command using api.command(run, plan.command, retryKey).
// In the browser, use window.nuzlocke.v1.command(plan.command).
```

- `{ text }` takes up to 4,096 characters and returns `{ base, rows, ignored }`. Include an explicit level, as in `Pikachu Lv. 10 21/35`. Up to six recognized rows contain `text`, `label`, `level`, `possibleLoss`, optional `hp`, `maxHp` and a proposed `member`, `species` or nickname `name` when available. Check `warning` and `ignored` for ambiguous, lower-level or unparsed readings. HP and FNT never confirm a loss. No private image or text enters history.
- `{ base, rows }` takes that base and one to six explicit decisions. Omit skipped rows. Each decision requires `level` and either an existing `member` ID or a new `species` with optional `name`. Existing members keep their identity and slot. Levels cannot decrease. Strict runs use the game's species list. Only `loss: true` marks a loss, with optional `cause` up to 120 characters. The response has `items` for review and a normal guarded `track` command, or `command: null` when unchanged. The server still checks the current revision and supports retries and undo on submission.
- Unknown fields return 400. Guests cannot use these reads (403). Unknown members return 404. A stale base, deleted run or hidden or fallen member returns 409. Invalid rows, duplicates and invalid text return 422. If the run changes, review the text again.

### Live game sources

Read the [setup guide](tracking.md) for supported protocols and limits. The owner can make a local connection in the browser. Connection options never go to the hosted API.

```js
const t = window.nuzlocke.v1.tracking;
t.configure({ automatic: true, deaths: "review" });
const stop = t.subscribe(({ pending, live, error }) => console.log(pending?.id, live?.location, error));
t.startLive({ source: "souldew", port: 47390, token: myLocalToken, player: "p1" });
// Alternatively use t.startLive({ source: "pokelink", port: 3000, player: "Blue" }).
// After inspecting a pending review use t.apply(id, losses) or t.skip(id).
stop(); // stop listening for snapshots
t.disconnect(); // stop reading the game
```

`startLive` takes one of the four loopback sources or `{ source: "custom" }` for an app sending its own frames. Ports are 1024–65535. souldew accepts `run` (an eight-character ID or `"current"`), `player` (`p1`–`p4`), and a private token when required. PokéLink accepts a username as `player`. For melonDS use the [private DS reader](#local-melonds-reader). For mGBA use a [paired reader](#local-mgba-reader) with an optional [custom layout](#custom-mgba-windows). The result is the initial tracking state. The first snapshot arrives asynchronously. `subscribe` returns an unsubscribe function. The state's `live` object includes the source, player, label, source run, location, opponent, badges, time, wipe and offline signals where available, a waiting count in `queued` and connection text in `network`. Use `pause()`, `pause(false)`, `refresh()`, `apply`, `skip` and `disconnect` as for a save. The extra death mode `"automatic"` only handles confirmed live losses with automatic progress enabled.

Subscriptions publish waiting counts even while a review is pending. Frames that arrived before a pause keep their place. The first reading after a pause, reconnect or offline party starts a new HP comparison. Losses on that reading need confirmation. Refreshing the review preserves the reconnect warning.

```js
const t = window.nuzlocke.v1.tracking;
t.startLive({ source: "custom" });
const frame = { game: "black", party: [
  { key: "my-starter", species: "Oshawott", level: 12, hp: 32, maxHp: 32 },
  { key: "my-pidove", species: "Pidove", name: "Pip", level: 10,
    hp: 24, maxHp: 24, area: "Route 3", metLevel: 10 }
] };
const state = t.push(frame); // returns a detached snapshot
console.log(state.pending?.command);
```

`POST /runs/:id/live`, `await api.readLive(run.id, input)` and `t.readLive(input)` are read-only. Supply `{ frame, previous?, bindings?, matches? }`. See [Correct a match](#correct-a-match) for row choices. The result has the same party, change lists, candidates, battles, warnings, hasChanges and command as the [save review](#review-a-snapshot), plus `bindings` mapping source keys to member IDs. If the frame omits `bench`, `boxesRead: false` means the PC is unknown. A supplied empty `bench` represents an empty bench. Save and connection previews can also report `badgesRead: false` when progress is unknown. After accepting the command, carry these bindings and the previous frame forward for that player and run. Clear previous HP on disconnect. The browser session does this automatically.

```js
const review = await api.readLive(run.id, { frame });
if (review.hasChanges && !review.candidates.length && !review.warnings.length) {
  const saved = await api.command(run, review.command);
  const later = structuredClone(frame);
  later.party[1].hp = 0;
  const next = await api.readLive(saved.run.id, { frame: later, previous: frame, bindings: review.bindings });
  console.log(next.candidates);
}
```

- A frame requires the complete nonempty `party` in slot order, up to this run's party size. Optional fields are `game` (run game ID), `bench` (up to 1,024 known boxed Pokémon), `location`, `opponent`, `badges` (count or array of one-based badge positions), `time` (hours:minutes with optional seconds), `wipe` (boolean) and `missed` (area names).
- Every Pokémon needs a unique stable `key` (1–128 characters), `species` and `level`. Optional fields are `name` (nickname), `form` (form label), `hp` and `maxHp` together, `shiny`, `item`, `moves` (up to four names), `area`, `metLevel`, `dead` and `cause`. Supplying a known area and met level can fill an open catch. Supplying a current location alone cannot.
- Optional `egg: true` reserves a slot without HP or death data. `egg: false` explicitly reports a hatch for a matched egg. Omit it if unknown. Eggs do not count toward a wipe. A clock going backwards starts a fresh HP comparison and warns about a possible rewind.
- Optional `summary` contains string-valued profile details. Accepted keys are `ability`, `nature`, `gender`, `ball`, `origin`, `friendship` (0–255) and each of `HP`, `Atk`, `Def`, `SpA`, `SpD`, `Spe` with a space and `Stat` (1–999), `IV` (0–31) or `EV` (0–255). Use decimal strings such as `{ "HP Stat": "92", "Def IV": "0" }`. The HP stat must match `maxHp` if present. Strict mode still filters incoming details. A supplied game of origin marks a transfer for encounter matching. Eggs and transfers cannot fill an open catch.
- Bad input returns 400 or 422. A different source, a paused connection or a pending review can block an operation with 409. An offline client can push its own frames. External connections require a running source. Reading a frame never contacts a URL from its data.

### Review a battle

A `track` command for a guided run accepts `battle: { result, step, opponent?, note?, team? }`. Use `"win"`, `"loss"` or `"wipe"` for the result. Use a guide fight for `step`, or a guide location with an `opponent` (1–60 characters) for an extra fight. A note is 1–240 characters. By default, the command takes a snapshot of the reviewed party before applying the deaths. Set `team: false` to omit it. A matching proposed win takes the note and team in place. A previously logged guide win or conflicting badge returns 409. Unknown fields return 400 and invalid results or guide choices return 422. As with every `track` request, use the original run revision, review base and a single idempotency key.

```js
const t = window.nuzlocke.v1.tracking;
const p = t.state().pending;
// In Black, after verifying that this was a loss to Lenora
const battle = { result: "wipe", step: "Lenora", note: "Last stand", team: true };
const deaths = p.candidates.filter(c => c.name === "Pip").map(({ member }) => ({ member, cause: "Retaliate" }));
t.apply(p.id, deaths, battle);
// Equivalent for a preview from api.readLive or api.readTrackedSave
// await api.command(run, { ...preview.command, deaths, battle });
```

A wipe appears in `journal` as `kind: "loss", wipe: true`. Unchecked Pokémon stay alive. Reported wipes can supply unconfirmed candidates even after healing. Manual death mode leaves the list empty. A single newly earned badge flag with a consistent live party can supply a team automatically. A badge count cannot. The browser can reopen the current party for a battle review with `await t.refresh()`. Portable files with wipe flags or teams on extra fights or losses use [schema 18](save-format.md).

### Local melonDS reader

For an English Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2 or White 2 run, follow [the debugger precautions and setup](tracking.md#melonds) first. Only an owner can pair. Keep the downloaded file and code private.

```js
const t = window.nuzlocke.v1.tracking;
const reader = await t.melonDSBridge(); // local port 47392, ARM9 port 3333
const link = document.createElement("a");
link.download = reader.fileName;
link.href = URL.createObjectURL(new Blob([reader.script], { type: "text/javascript" }));
link.click();
setTimeout(() => URL.revokeObjectURL(link.href), 30000);
// In the download folder, run node nuzlocke-melonds.mjs with Node.js 24.
// Back in the same tab, after the reader starts
t.configure({ automatic: true, deaths: "review" });
t.startLive({ source: "melonds", port: reader.port, token: reader.token });
```

`await t.melonDSBridge(port?, arm9Port?)` returns `{ script, fileName, token, port, arm9Port }` with a fresh 32-character lowercase hex token and the current page origin embedded in the script. Supply different integer ports from 1024 to 65535. Only the script uses `arm9Port`. `t.startLive` takes the local reader port and token. The browser waits for two matching observations, ignoring clock ticks. Inspect `t.state().live`, `party` and `pending`. The source label distinguishes battle and field HP. Confirm or skip the first reading before relying on automatic progress. `t.disconnect()` stops polling. Stop the reader separately and disable GDB.

For Gen V, the reader returns battle HP in the original field party order even after a switch. Each source record must occupy a distinct slot in the player's battle party and match the corresponding field Pokémon's personality value. A mismatch falls back to field HP.

For a single local observation, use the reader directly. Call this in place of `startLive` with the same reader running.

```js
const response = await fetch("http://127.0.0.1:" + reader.port + "/v1/party", {
  headers: { Authorization: "Bearer " + reader.token },
  redirect: "error", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
});
if (response.ok) {
  const { frame, player, label } = await t.readMelonDS(await response.json());
  const review = t.readLive({ frame });
  console.log(label, player, review.candidates);
}
```

The reader accepts only paired `GET /v1/party` requests and CORS preflights from the issuing origin, at the exact loopback host and port. Wrong credentials, origin, host, method or path return 403. A 503 response carries `{ waiting }` with `"emulator"`, `"game"` or `"party"`. A 200 response is a local packet for `await t.readMelonDS(packet)`.

- Required fields are `game` (run game ID), `count` (1–6), `trainerId` (0–65535), `badges` (8-bit flag mask, 16 bits for Johto), `time` (`H:MM:SS`) and `data` (hex party records, 472 characters each for Gen IV, 440 for Gen V).
- Optional `battle` supplies the matching battle party as Gen IV hex or a Gen V array of `{ pid, level, hp, maxHp, record? }` in field slot order. In Gen V, `record` is a 440-character hex party record when the battle copy differs. Earlier readers can omit it when level and maximum HP still match.
- Battle HP follows a level increase only when a complete matching record verifies the new level and stats. Field moves and held items remain until the game writes them back. A field reading can miss a faint. The reader does not report PC contents or infer a cause.
- Gen IV packets can also carry `repeat` or `battleRepeat`, a second hex reading of `data` or `battle` respectively. The decoder accepts a second copy only for a matching slot header and validates each whole record. Omit both in Gen V.
- The result is `{ frame, player, run, label }`. The player is the five-digit public trainer ID and `run` is the game ID. Unsupported games, ports, corrupt records and inconsistent fields fail with 400 or 422. A game or trainer mismatch fails with 409. If the source changes, reconnect explicitly.

Pairing and packet decoding stay in the browser and local process. For an HTTP client, use the normalized `frame` with `POST /runs/:id/live` and the regular `track` command as above. Never include the reader token, script, GDB connection or raw packet in a server request.

### Local mGBA reader

```js
const t = window.nuzlocke.v1.tracking;
const reader = t.mgbaScript(); // optional port, default 47391
const link = document.createElement("a");
link.download = reader.fileName;
link.href = URL.createObjectURL(new Blob([reader.script], { type: "text/plain" }));
link.click();
setTimeout(() => URL.revokeObjectURL(link.href), 30000);
// After loading the downloaded script in mGBA, with this tab still open
t.startLive({ source: "mgba", port: reader.port, token: reader.token });
```

`mgbaScript(port?)` returns `{ script, fileName, token, port }` bound to the current page origin. Each script has a different private 32-character lowercase hex token. Use it only with the matching local script. An invalid port, token, extra player or source run, or unsupported game is rejected (422). Once started, observe `state().live.network` or subscribe for pairing errors and game or trainer changes. The built-in reader requires a supported [English game](tracking.md#mgba) on the same machine. English Radical Red 4.1 has a built-in preset. For another GBA hack, pass a [custom mGBA window](#custom-mgba-windows).

For a one-off comparison while the script is running, use the same local reader and pass a normalized frame to the existing review API. The local script allows its own origin and host, preflight and authenticated GET requests only.

```js
const response = await fetch("http://127.0.0.1:" + reader.port + "/v1/party", {
  headers: { Authorization: "Bearer " + reader.token },
  redirect: "error", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer"
});
if (response.ok) {
  const { frame, player } = await t.readMGBA(await response.json());
  const preview = t.readLive({ frame });
  console.log(player, preview.candidates);
}
```

`readMGBA(packet)` checks the current game and trainer, then returns `{ frame, player, run, label }`. The five-digit trainer ID is the player and the game key is the source run. The local packet has `game`, `count` (1–6), `data` (hex party block of 404 bytes for Gen I, 428 for Gen II or 100 per occupied slot for Gen III), `badges` (flag bits) and `trainerId` (0–65535). The reader skips eggs. Mismatched runs return 409 and malformed or incomplete parties are rejected. HTTP 503 from the script means to wait for gameplay and a party. HTTP 403 means to check the site, port and pairing code. Keep the script, raw party and token local. Only the normalized frame is needed for `POST /runs/:id/live`.

### Radical Red in mGBA

Open a Normal or Hardcore run before calling `mgbaScript`. Use the same download, pairing and one-off example above. The run selects the script. To check availability before connecting, use the HTTP client’s `(await api.catalog()).games[game].hack?.liveInfo` or the browser catalog.

```js
const editor = window.nuzlocke.v1;
const game = editor.get().game;
const info = editor.catalog().games[game]?.hack?.liveInfo;
if (info?.adapter === "radical-red-4.1") {
  console.log(info.language, info.tracking, info.verified);
  console.log(editor.tracking.state().live?.preset);
}
```

For both modes, `liveInfo` gives `{ emulator: "mGBA", testedVersion: "0.10.5", adapter: "radical-red-4.1", language: "English", verified: "synthetic", tracking: "review", party: true, boxes: false, badges: false }`. The session’s `live.preset` equals the adapter. Use `nuzlocke-radical-red-41.lua` with the correct game version. The reader checks two layout markers. HTTP 503 can also mean an incompatible build.

The local packet is `{ game: "radical-red-4.1", count, data, trainerId }` with 1–6 records, 200 hex characters per record and an integer ID from 0 through 65535. Omit `badges`. `readMGBA` returns the chosen run’s game key in `frame.game` and `run`. Wrong adapters or trainer IDs give 409. Invalid, unmapped or all-egg parties give 422. The connected browser session requires review for every proposed edit and loss, even if automatic tracking is enabled. PC and badges are unknown. For a stateless review use `readLive({ frame })` in the browser or `api.readLive(run.id, { frame })` from the client. Omit `previous` and confirm possible losses manually.

### Custom mGBA windows

For a custom GBA build, use a [memory layout](party-layouts.md#follow-a-custom-gba-game) in the browser. The layout and credential stay on the local machine. These methods work on community game definitions too. A file layout is valid for file samples only. A memory layout accepts an exact byte sample for preview as well as a paired mGBA session.

```js
const t = window.nuzlocke.v1.tracking;
const layout = t.exampleMemoryLayout(); // Synthetic TEST build. Use your own layout in play.
const preview = t.readLayout(t.exampleSample(), layout);
console.table(preview.fields);
const reader = t.mgbaScript(47391, layout);
// Save reader.script as reader.fileName and load it privately in mGBA as above.
// Connect only after checking the memory range and game code.
const first = t.startLive({ source: "mgba", port: reader.port, token: reader.token, layout });
console.log(first.live.layout, t.currentLayout().address);
```

`mgbaScript(port?, layout)` uses the same return shape as the built-in reader. The script reads a single EWRAM or IWRAM range on a matching GBA game. `startLive` validates and copies the profile before opening a connection. A layout on any other live source is rejected (422). A live layout sets `state().live.layout` to true. `currentLayout()` returns a detached profile for either an active file layout or a live memory layout, otherwise `undefined`. Credentials, scripts and sample bytes are omitted. `pause()`, `pause(false)` and `disconnect()` control live reads. Updates always wait for review. A disconnect cancels outstanding requests.

The private reader returns `{code, source, address, data}`. The first three values must equal the profile's validated code, region and numeric address. `data` is a hex string with two digits per byte. HTTP 503 means the matching game is unavailable. `await t.readMGBA(packet, layout)` checks the current run, then returns `{frame, player, run, label}`. The source run is the four-character game code. The player is the decimal trainer ID without leading zeros, or `"unknown"` if unmapped. Trainer mismatches return 409. Invalid profiles and packets return 422. Missing or mismatched addresses, incomplete data and unmapped IDs leave the last valid reading in place.

The [standalone reader](#custom-party-layouts) has the same profile and packet validation. `partyLayouts` in the catalog includes the inclusive address pairs under `regions`, `maxWindow` and `memoryExample`. Use `memoryLayout(input)` for a normalized memory profile and `decodeWindow(packet, layout)` for the same shape as `decodeLayout`. A standalone client checks trainer identity itself, waits for two identical decoded observations and reviews each change with the player. Keep the pairing code and raw bytes away from the run server.

```js
import { memoryLayout, exampleMemoryLayout, exampleSample, decodeWindow } from "./layout-reader.mjs";
const layout = memoryLayout(exampleMemoryLayout());
const { code, source, address } = layout;
const data = Array.from(exampleSample(), n => n.toString(16).padStart(2, "0")).join("");
const sample = decodeWindow({ code, source, address, data }, layout);
console.log(sample.trainerId, sample.frame.party.map(m => [m.species, m.level]));
```

## Manual events

Use the normal revisioned command endpoint with `{action: "event", event}`. The browser method works offline on the open run. HTTP clients pass the current run and a retry key as usual. Read `areas(id)`, `checkpoints(id)` and the run’s party for available choices. The run report includes `events` with `id`, `kind`, `step`, `title` and `detail` in reverse journal order, plus `checkpoints` with names and earned flags for custom milestones.

```js
const { run } = await api.create({
  game: "emerald", customGame: { name: "Cloudbreak", gen: 6 },
  trainer: { areas: "Cove\nCliffs", checkpoints: "[ ] Summit" }
});
const caught = await api.command(run, { action: "event", event: {
  kind: "catch", step: "Cove", species: "Wingull", name: "Scout", level: 8
}});
const battle = await api.command(caught.run, { action: "event", event: {
  kind: "battle", step: "Cliffs", opponent: "Avi", result: "loss",
  deaths: [{ member: caught.run.members[0].id, cause: "Rock Slide" }]
}});
console.log((await api.runReport(battle.run.id)).events);
// In the editor, for the active run
// window.nuzlocke.v1.command({ action: "event", event: { kind: "note", note: "New route" } })
```

- `catch` requires an open visible area as `step`, `species` and numeric `level`. Optional `name`, `method` (default Other) and `note`. The first free party slot is used, then storage. Strict runs check the encounter table at listed locations. Use the exact species key from the guide, e.g. `Raticate (Alolan)`. The roster keeps the species and form separately. `miss` takes an open `step` and optional `note`.
- `battle` takes `result` (win, loss or wipe), a guide fight as `step` or an explicit `opponent` at a place, optional `team` (default true), `note` and `deaths`. Games without a guide require the opponent. With an opponent, omit `step` for the whole run. A wipe never infers deaths. `death` requires a nonempty `deaths` array. Both use `{member, cause?}` for each fallen party member.
- `checkpoint` accepts the `name` of an unearned custom checkpoint and an optional next `levelCap` (1–255). It adds a journal note and changes the trainer settings together. `note` takes `note` (1–240 characters) and optional `step` for a visible area.
- Bad keys and invalid fields return 400 or 422. A stale revision, duplicate encounter or already earned checkpoint returns 409. No changes are made on failure. Each accepted event is one undoable edit. The older `log` action still checks guided entries.

Live frames can refer to visible added areas in `missed` or a member’s `area` with `metLevel`. An explicit miss takes precedence over later inferred catches. Pinned game files use their own badge order. Games without a guide ignore base badge flags. A tracking review may include a battle with an explicit opponent at a visible area or `step: "Run"`. On games without built-in badges, the stream badge option shows custom checkpoint counts. Alerts say “Checkpoint reached” without revealing the checkpoint name.

## Game profiles

The browser methods `gameProfile(id?)` and `previewGameProfile(profile)` work offline. The standalone client has the same methods with a required run ID on export. The first reads `GET /runs/:id/game-profile`. The second sends the profile itself to `POST /game-profile`. Both are read only. The profile starts a new run only when you pass the returned `create` options to the usual create method.

```js
const profile = {
  format: "nuzlocke-game-profile", version: 1,
  game: "emerald", customGame: { name: "Cloudbreak", gen: 6 },
  partySize: 4, levelCap: 16, baseAreas: false, areas: ["Harbor", "Summit"],
  checkpoints: [{ name: "Gale", icon: "champion-ribbon" }],
  types: [{ name: "Wind", color: "#527cab" }],
  moves: [{ name: "Gust", type: "Wind" }], rules: { enabled: ["first", "faint", "caps"] }
};
const plan = await api.previewGameProfile(profile);
console.log(plan.name, plan.areas, plan.checkpoints);
const { run } = await api.create(plan.create);
const exported = await api.gameProfile(run.id);
console.log(JSON.stringify(exported, null, 2));
```

- Required fields are the format, version and a `game` ID from the catalog. The catalog’s `gameProfile` also gives the browser file limit in bytes. A listed game keeps its built-in guide and may use `strict: true`. A custom game needs a `customGame` name of up to 48 characters and integer roster `gen` from 1 through 9. It uses the base artwork and has no built-in guide or strict mode.
- A profile can carry a [game file](game-definitions.md) in `customGame.definition`. The name, base game and generation must match. The profile keeps the full guide, version and public game notes. You can also pass a bare game file to `await api.previewGameProfile(definition)` to start with the default rules.
- Optional integers are `partySize` (1–30, default 6) and `levelCap` (1–255). With `baseAreas` true by default, `areas` adds to the base list. Set it false to use only the listed places. `hiddenAreas` excludes named places in either case. Use strings up to 80 characters each. `checkpoints` accepts objects with a name up to 60 characters and an optional icon key. All start unearned. Automatic badges stay with the built-in game.
- `types` and `moves` use the same records as the custom types endpoint. `rules` accepts `enabled` and optionally `preset` with known name and clause indices. Defaults are the classic rules. Personal notes, wording, trainer details, pictures, source connections, team and timeline are excluded.
- A successful preview returns the normalized `profile`, display `name`, visible `areas` and `checkpoints` as name lists, and detached `create` options. Lists use the normal trainer field limits. Extra keys and malformed objects return 400. Unsupported versions, duplicate names and invalid options return 422. Reading an unknown run returns 404. Use the usual idempotency key for creation retries.

## OBS party source

Each run can publish one independent local [Browser Source](https://obsproject.com/kb/browser-source). The link stays with that run. Closing the editor is fine while the server is running. Keep the URL private. Its fragment authorizes a viewer to receive released images on this computer. The viewer origin serves only its page, script and read-only WebSocket. It has no editor API or library sync. The trusted editor API can still administer all local sources.

Use the standalone client to set up a hidden source. This example leaves an existing source alone.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const id = "red";
const { stream } = await api.catalog();
const config = stream.defaults;
config.theme.art = "Sprites";
config.levels = true;
const previous = await api.stream(id);
const source = previous.version ? previous : await api.controlStream(id, {
  action: "configure", version: 0, config,
});
const dimensions = stream.layouts[source.config.layout];
// Paste source.url into OBS privately. Use dimensions.width and dimensions.height.
```

In the editor, use the current run, its style and the browser's saved themes. This example previews a customized style without publishing anything.

```js
const editor = window.nuzlocke.v1;
const draft = editor.streamConfig("Classic");
draft.layout = "side";
draft.theme.art = "Sprites";
const svg = await editor.streamPreview(draft);
const state = await editor.stream(true);
// After reviewing the draft, explicitly publish with
// await editor.controlStream({ action: "live", version: state.version,
//   revision: editor.get().revision, config: draft });
```

- `GET /runs/:id/stream` returns `{available,version,mode,config,url,connections,lastAck,stalled}`. The initial state is hidden at version 0 with null config and URL. Acknowledgement is the latest connected viewer's frame receipt in Unix milliseconds, or 0. A pending frame over three seconds marks the source stalled. Add `?preview=1` to include `image`, the current audience SVG or null. Use `stream(id, preview?)` in the standalone client or `stream(preview?)` in the editor.
- `POST /runs/:id/stream` accepts `{action,version,revision?,config?}` and requires an `Idempotency-Key`. Use `controlStream(id, input, key?)` or editor `controlStream(input, key?)`. Both generate a key if omitted. A successful response adds `status` of `accepted` or `duplicate` to the latest state. Reuse the same key and bytes for a retry. The version changes for controls and trash, independently of gameplay edits. Missing version or key returns 428, invalid configuration returns 400 or 422, and an unavailable listener returns 503. Stale versions, mismatched run revisions, unavailable transitions and conflicting keys return 409.
- `configure` creates or updates a hidden source. `test` shows the bundled demo party. `live` publishes the confirmed party or applies a revised look. These three actions require the full config. Omit config for `hold` (freeze a live frame), `resume` (go live with the stored settings), `hide` (blank) and `rotate` (blank and invalidate the old link). Both `live` and `resume` require the latest run revision. Source writes require a connection. They never enter offline replay, undo, copies or portable saves.
- Start with `catalog().stream.defaults` or browser `streamConfig(theme?)`. Choose `layout` from `strip`, `side`, `break` and set the booleans `names`, `levels`, `tiles`, `transparent`. Theme values are the image theme's `design`, `art`, `font`, six-digit hex `background`, `card`, `ink`, `accent`, and integer `gap` and `radius` from 0 to 64. Editor themes accept the current theme by default, a preset or saved name, or a full image theme. The returned config is a detached copy with extra fields and CSS excluded. `streamPreview(config?, sample?)` works offline with cached art and returns a static SVG string. Pass true for a demo party.

All layouts also accept optional progress fields. Omitted fields keep older configurations private. `badges`, `cap`, `deaths`, `catches` and `memorial` (all booleans, default false) show earned badges, effective level cap, death count, last logged non-starter catch and last recorded death. The latter two use species unless `names` is enabled. Missing values display a dash. `alerts` (boolean, default false) briefly announces newly recorded selected events. A wipe is announced with the death counter. Old events do not replay when starting the source. No journal notes or causes are included. `delay` is a whole number of seconds from 0 to 120, default 0. The first live frame is delayed too. Test is immediate. Hold discards the buffer and freezes the last released picture without the alert, possibly blank. Hide and rotation stop queued frames immediately.

On the hosted site **Stream** opens a private capture window on this computer. The HTTP stream endpoints still return 403. Only the owner in the active tab can use the browser methods below. Start from a click so the browser can open a window.

```js
const ed = window.nuzlocke.v1;
const config = { ...ed.streamConfig(), badges: true, cap: true, deaths: true,
  catches: true, memorial: true, alerts: true, delay: 10 };
// Call from a user gesture, such as the click handler of a local integration.
async function showParty() {
  const { version } = await ed.capture();
  return ed.controlCapture({ action: "live", version, revision: ed.get().revision, config });
}
async function stopShowing() {
  const { version, mode } = await ed.capture();
  if (mode !== "hidden") await ed.controlCapture({ action: "hide", version });
}
```

`capture(preview?)` and `controlCapture(input)` use the same state fields, actions and revision checks as the local source. The window has `url: null`, zero or one connection and an image decode time as `lastAck`. There are no network requests for these controls or retry keys. A stale version, blocked pop-up, absent run or unsynced transition to live returns 409. Guests and local servers get 403. Only synced run changes enter this output. Closing the window, reloading or leaving the run ends capture. Green screen on the hosted page corresponds to `transparent: true` in the config. The SVG stays transparent and the window supplies a green backdrop.

## Shared runs

An invite gives one person access to one run without an account. Only that run's owner can manage its invites: the local machine, or the owner key that created the run. An **editor** can change that run. A **viewer** can only read it. Neither can create, delete or restore runs, or see any other run. Only local clients can manage invites.

```js
const { share, secret } = await api.changeAccess(id, { action: "invite", role: "editor", label: "Sam" });
const { shares } = await api.access(id);
await api.changeAccess(id, { action: "revoke", share: share.id });
```

| Request | Result |
| --- | --- |
| GET /runs/:id/access | `{shares}`, oldest first. Each share has `id`, `run`, `role`, `label`, `created` and `revoked` (null or milliseconds since the epoch). Secrets are never listed. |
| POST /runs/:id/access `{"action":"invite","role":"editor"}` | 201 with `{status:"accepted", share, secret}`. `role` is `editor` or `viewer`. Optional `label` is 1–40 characters and defaults to the role name. |
| POST /runs/:id/access `{"action":"revoke","share":"<id>"}` | 200 with `{status:"revoked", share}`. Connected guests using that share are disconnected. Revoking again returns the same share. |

The server stores only a hash of each secret, so the 201 reply is the only time it's returned. Retrying an invite with the same `Idempotency-Key` and body returns 200, `status: "duplicate"` and the same secret, even after a restart. Reusing the key with a different body returns 409. Expect 404 for a missing or deleted run, or a share that belongs to another run.

**Owner socket.** On a hosted server, the editor offers the subprotocol `nuzlocke.owner.<key>` from the page's own origin. The first message has `scope: {role: "owner"}` and that key's runs in `others`. Creating a run over this socket assigns it to the key. Publications carry `after`, as for guests. Edits to runs the key doesn't own return `forbidden` with revision 0. Connections without a key are refused. OBS sources are local only and return 403.

**Sync socket.** A guest opens `/sync` from the page's own origin and offers the WebSocket subprotocol `nuzlocke.share.<secret>`. The first message has `scope: {run, role}`, the run in `others`, `protocol` and `head`. It never includes `state` or other runs. Each publication carries `after`, the revision the guest last received, because revisions are global and skip other runs' edits. A ping returns that same per-guest `head`. An edit outside the role or run returns `{id, status: "forbidden", runId, revision}` and changes nothing. A revoked, unknown or deleted share closes with code 4403. Clients should keep pending edits locally and stop reconnecting.

**Presence.** Every connection receives `{count, people}` when someone joins, leaves or changes how they appear. Owners see everyone, with `run` and `share` (the invite's ID) on each guest. A guest sees the owners and the guests of its own run. Each entry has a connection `id`. The recipient's own entry has `self: true`.

After the first message, a connection may send `{"identity":{"name":"Sam","icon":"Eevee","shiny":false}}` to choose how it appears. `name` is up to 24 characters and may be empty. `icon` is a species name. A chosen name replaces the invite label, and entries then include `icon` and `shiny`. Without one, a guest's `name` is its invite label and an owner's is `Owner`. Send it again after reconnecting.

**Pointers.** `{"cursor":{"run":"<id>","at":[["stage",0.25,0.5]]}}` shares a pointer position with everyone who can see that run. `at` lists one to three places, most specific first, as `[region, x, y]` fractions of that region's content. Regions are `stage` (the image), `picker`, `profile`, `roster-actions`, `editor-tabs`, `style-panel`, `trainer-panel`, `game-panel`, `roster-panel`, `details`, `result`, `timeline` and `header`. Recipients get `{cursor: {id, run, at}}`, where `id` matches a presence entry, and `{cursor: {id, gone: true}}` when it leaves the page. Positions are never stored. The server forwards about 30 a second per connection and drops the rest. A malformed identity or pointer closes the connection with 1008.

**Guest page.** Opening `/#share=<secret>` runs the editor as a guest of that run. It keeps a separate local copy, hides run management, Stream and Share, and is read-only for viewers.

### Soul Link

A Soul Link joins two runs, usually with different owners. Each owner gets a view link to the other's run, so both stay live and neither can change the other's.

```js
const { secret } = await mine.changeAccess(myRun, { action: "link" });
// The partner, with their own client and run:
await theirs.changeAccess(theirRun, { action: "join", secret });
const { run, pairs } = await mine.partner(myRun);
```

| Request | Result |
| --- | --- |
| POST /runs/:id/access `{"action":"link"}` | 201 with `{status:"accepted", share, secret}`. Works like a viewer invite, and its share has `link: true`. Accepts `label` and `Idempotency-Key`. 409 if the run already has a partner. |
| POST /runs/:id/access `{"action":"join","secret":"…"}` | 201 with `{status:"accepted", link}`. Gives a view link to this run back to the partner. Repeating it returns 200 and `status:"duplicate"`. 404 if the invite is unknown, revoked or an ordinary view link. 409 if it was already used, belongs to this run, or either run already has a partner. |
| GET /runs/:id/access | Also has `link: {share, partner, secret, created}` once linked: this run's share, the partner's run ID, and the view secret for it. |
| GET /runs/:id/partner | `{run, pairs, prompts}`: the partner's whole run, each linked pair as `{member, partner, status}`, and what the [linked rules](#soul-link) ask of this run. 404 without a partner. |

Unlink by revoking `link.share`. That ends both sides. A run has one partner at a time. Owner sockets receive `{link: {run}}` when a run's Soul Link begins or ends; read `/access` again for the details.

**Linked Pokémon.** To pair two Pokémon, set `linkedTo` to the partner's name and pass `link` as `"<partner run ID>/<partner Pokémon ID>"`. The ID is stored in the `linkedId` detail, so it survives renames, copies and save files. Setting `linkedTo` without `link` clears it. Only one player needs to set it. If both do and they differ, each run keeps its own choice.

```js
await mine.command(current, { action: "set", member, field: "linkedTo", value: "Biscuit", link: run.id + "/" + run.members[1].id });
```

**Automatic pairs.** Without a `linkedTo` on either side, the first catch in an area pairs with the partner's first catch in the same area. The area is `met`, or else the journal step. These pairs are worked out on each read and never stored. Setting or clearing `linkedTo` on either Pokémon ends the automatic pair, and `reverse` restores it.

**Linked rules.** `prompts` lists what the run's rules ask for now. With the Soul Link ruleset, its clauses switch each one on: 2 for missed areas, 3 for losses, 4 for moving together and 5 for primary types. Other rulesets use 2, 3 and 4. Each prompt has a stable `id` and a `kind`:

| Kind | Meaning | To resolve |
| --- | --- | --- |
| `loss` | `partner` died, at `step` if known. | Move `member` to a Dead box, then set `cause`. |
| `missed` | The partner missed the area in `step`, so `member` has no pair. | Set `slot` to a storage box. |
| `box` | `partner` is boxed and `member` is in the party. | Set `slot` to a storage box. |
| `party` | `partner` is in the party and `member` is boxed. | Set `slot` to `"party"`. |
| `types` | `members` and the partner's `partners` share the primary `type`, across both parties or within a living pair. | Change either party. |

```js
const { prompts } = await mine.partner(myRun);
const ask = prompts.find((p) => p.kind === "box");
if (ask) await mine.command(current, { action: "set", member: ask.member, field: "slot", value: current.boxes[0].id === "0" ? 0 : current.boxes[0].id });
```

**Losses.** A pair's `status` is `alive`, `match-loss` (the partner died and this Pokémon hasn't), `partner-to-match` (the reverse) or `lost`. Nothing dies automatically. To match a loss, set `slot` to a Dead box, then set `cause`. If there's no Dead box, use `box` with `assign`. Status compares the two runs as they are now, so undoing a death clears it.

<a id="image-sections"></a>**Image sections.** The style's `sections` lists the parts of the run to draw around the team: `trainer`, `badges`, `boxes`, `fallen`, `record` and `rules`, in any order. Older styles have none, and `[]` removes them.

```js
await api.command(run, { action: "style", style: { sections: ["trainer", "badges", "rules"] } });
```

Trainer draws the name, title, ID, times, money and a built-in portrait. Portraits from the web are left out, so an image never contacts another site. Badges draws the game’s badges and the run’s own [checkpoints](#checkpoints). Custom games draw only their own. Boxes draws each box that has Pokémon, in box order. Fallen (**Dead** in the Style tab, titled with your dead box’s name) lists the lost in the order the log records them, with the place and cause. Either one replaces its part of the strip under the team. The image grows past 1,080 pixels to fit. Soul Link leaves sections out. In custom CSS, target `.trainer`, `.badges`, `.badge.unearned`, `.boxes`, `.box[data-box]`, `.fallen`, `.stored-pokemon`, `.record` or `.rules`.

Custom result CSS can select a `.stored-pokemon` by its saved `data-gender` (`Male`, `Female` or `Genderless`). An unset gender omits the attribute. For example, add these rules to the style’s `css` to show symbols in Boxes.

```css
.stored-pokemon[data-gender="Male"] b::after { content: " ♂"; }
.stored-pokemon[data-gender="Female"] b::after { content: " ♀"; }
```

**Run summaries.** In Style, choose a Result preset. Generations uses round portraits with a right sidebar. League puts a header over three columns. Journey puts the trainer on the left and draws portrait memorials. All three use the bundled Pixel font, type colors and wrapping rows. Grid fits up to three cards per row and Rows fits up to two. With these presets, Boxes groups stored Pokémon separately from champions, Dead draws the full memorial, and clearing either option hides that group. Record includes the five most common causes and types, and follows the rules when they sit with the trainer. Hidden Pokémon stay out of the image and counts.

Apply the full preset from the HTTP catalog to get its colors, card fields and layout together. A patch containing only `design` keeps the previous settings.

```js
const league = (await api.catalog()).presets.find(p => p.design === "League");
const updated = await api.command(run, { action: "style", style: league });
```

The editor API can also render a preset without changing the run.

```js
const editor = window.nuzlocke.v1;
const png = await editor.png("Generations");
editor.setTheme("Journey");
```

**Result photo.** These three presets accept an optional `photo` in the shared style. It goes above the party in the top layout and in the sidebar for Left or Right. Add photo resizes a local file. For API calls, supply a PNG or WebP data URL with base64 encoding, at most 640 pixels per side and 120,000 characters including the prefix. Invalid formats, oversized images and web URLs return 422. The photo travels with the shared style and any saved theme containing it. Like other theme settings it is absent from portable `.nuz` exports. Use an empty string to remove it.

```js
const { readFile } = await import("node:fs/promises");
const photo = "data:image/png;base64," + await readFile("victory.png", "base64");
await api.command(updated.run, { action: "style", style: { photo } });
```

<a id="image-layout"></a>**Image layout.** These settings are optional, and Soul Link ignores them:

| Setting | Values |
| --- | --- |
| `aside` | `Top`, `Left` or `Right` of the team, for the trainer and badges |
| `rules` | `Below` or `Above` the team, or with the `Trainer` |
| `band`, `header` | Whether the header has a color of its own, and which. Its text turns black or white to suit. |
| `moves` | `Line`, `List` or `Colors`, which uses the run’s [types](#custom-types) |
| `width`, `height` | 1,080–2,400 and 720–2,400 pixels. Height sets a minimum. Reports and expanded teams grow to fit their content, including custom CSS spacing and text wrapping. The saved height stays the same. |

An image more than 1.15 times as tall as it is wide has two columns. In custom CSS, target `.band`, `.beside`, `.move[data-type]` or `.upright`.

**Custom CSS.** The style's `css` accepts up to 256,000 UTF-16 code units (JavaScript `css.length`). The editor and shared style API use the same limit. Larger values return HTTP 422 without changing the style. The 4 MiB request limit still applies. Like other result settings, CSS stays with the shared run and is omitted from portable `.nuz` exports.

<a id="emerald-artwork"></a>**Emerald artwork.** Reference `--emerald-sprite` in result `css` to load the original [Pokémon Emerald graphics](https://github.com/pret/pokeemerald/tree/d2e25d26edb99e4341377c8c42af1c41e452a635/graphics) for that theme. The standard, Generations, League and Journey layouts support these images. Set `art` to `"Sprites"` to use the native front as the image source. The theme travels as CSS through the existing `style` command. The app supplies the artwork at render time, including in PNGs and checkpoints.

```js
const editor = window.nuzlocke.v1;
const theme = editor.themes().current;
editor.setTheme({ ...theme, art: "Sprites", css: theme.css + `
  .sprite { content: var(--emerald-sprite, normal); image-rendering: pixelated }
  .bench-sprite { image-rendering: pixelated }` });
const team = await editor.png();
const timeline = await editor.timelinePng();
```

- The front sprite uses the original 64×64 frame for species through #386, including shiny colors, supported forms and Eggs. With Types visible, `--emerald-type-1` and `--emerald-type-2` provide the 32×16 labels when all the types are available.
- Boxed, fallen and champion Pokémon use full-color 32×32 PC icons. The game uses the same icon for both shiny and ordinary Pokémon.
- Reports use matching ball and held item icons. The trainer profile and badges use Emerald artwork where available. The timeline uses front sprites for encounters and battle teams, plus trainer portraits for supported Emerald fights. If the evolution stage at an encounter is unknown, the timeline uses the recorded ball when available. Notes use the Letter icon. The usual theme visibility settings still apply.
- Unsupported species, forms and graphics keep the usual fallback. The offline worker caches the pack with the other app assets. Other themes keep their current artwork. To rebuild it from the linked revision, run `node tools/pack-emerald-art.mjs /path/to/pokeemerald`.

**Black and White artwork.** Referencing `--bw-` in result CSS enables Black and White artwork on party cards in the standard and Generations, League and Journey layouts. The renderer supplies `--bw-sprite` and `--bw-scale` for supported Pokémon through #649, including shiny colors and available forms. Eggs and unsupported species retain their regular artwork with this fallback. With the Types field selected, `--bw-type-1` and (for dual types) `--bw-type-2` hold badge images if all types are among the original 17. The shared style stores just the CSS.

```js
const editor = window.nuzlocke.v1;
const theme = editor.themes().current;
editor.setTheme({ ...theme, art: "Sprites", css: theme.css + `
  .sprite {
    content: var(--bw-sprite, normal);
    transform: scale(var(--bw-scale, 1));
    image-rendering: pixelated;
  }` });
```

**Soul Link image.** Set the run's style to `{"layout":"Soul Link"}` to draw both teams in one image, one half dark and one light, with linked pairs in the same row. The halves use the theme's `background` and `ink`, darker first; the untouched Classic colors become pure black and white. Card `fields` apply to both teams, except `linkedTo` and the stat tables. `title` shows each run's title in place of its game. Your team is on the dark half, unless you play White or White 2 and your partner plays Black or Black 2. Without a partner, or for a guest of the run, the same theme draws as a grid. In custom CSS, target `.duo`, `.pair`, `[data-side="black"]`, `[data-side="white"]` or `[data-fallen]`.

```js
await mine.command(current, { action: "style", style: { layout: "Soul Link" } });
```

**Soul Link page.** Opening `/#link=<secret>` asks which run to link, or starts a new one with the partner's game and rules.

**Share dialog.** The header's Share button offers one link to edit, one to watch and one Soul Link. Each is created on first copy and reused from that browser until revoked. Links from the dialog have the role as their label. The dialog lists every active link, with how many people are using it.

## Pinwheel Clause

In Black and White, the guide and Areas list `Pinwheel Forest (Outside)` before Lenora and `Pinwheel Forest (Inside)` after her. Each has its own marker, methods, levels and completion state. Use the exact step name from `guide()` for each catch, miss or skip. Black 2 and White 2 keep a single stop.

```js
const forest = (await api.guide(run.id)).steps.filter(s => s.step.startsWith("Pinwheel Forest"));
const outside = forest.find(s => s.step === "Pinwheel Forest (Outside)");
await api.command(run, { action: "log", entry: {
  kind: "catch", step: outside.step, method: "Walk", species: "Tympole", level: 14
} });
```

Older journals keep their original `Pinwheel Forest` entries. The guide uses species, encounter method and level to assign them to one side. Ambiguous entries, including misses and skips, default to Outside. To play with one encounter overall, skip the other stop.

## Skip for now

Use **Skip for now** above the encounter choices or inside the catch form to advance while keeping the area open. **Missed encounter** closes it. To return later, choose the skipped step from Journey step and catch normally. This works even if a fossil or gift has no level yet.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const { run } = await api.create({ game: "black", guided: true, starter: "Oshawott" });
const step = "Nacrene City";
const { run: later } = await api.command(run, { action: "log", entry: { kind: "skip", step } });
const guide = await api.guide(later.id);
console.log(guide.next, guide.steps.find(s => s.step === step).skipped);
```

HTTP and browser `guide()` steps include `skipped: true` until the step is completed. The existing `log` command requires the current revision over HTTP. Completed steps conflict (409) and the starter cannot be skipped (422).

## Catch details

In Settings, **Ask for details on catch** opens a form for guided encounters, starters and the Add Pokémon picker. It defaults to on. Turn it off to add Pokémon immediately. The setting is local to the browser and never changes what an API write saves.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const { run } = await api.create({
  game: "red", starter: "Bulbasaur", starterProfile: { name: "Fern" },
});
const species = "Pidgey", level = 3;
const moves = await api.catchMoves(run.id, { species, level });
const { ability } = await api.catchAbilities(run.id, { species });
const details = Object.fromEntries(moves.map((move, i) => ["move" + (i + 1), move]));
if (ability) details.ability = ability;
const result = await api.command(run, {
  action: "log", name: "Breeze", details,
  entry: { kind: "catch", step: "Route 1", method: "Grass", species, level },
});
console.log(result.run.members.at(-1));
```

`catchAbilities` returns `{choices, ability}`. The catch dialog selects the sole ability, such as Mummy for Yamask in Black. With multiple choices, `ability` is an empty string until you choose one. Strict mode offers the listed abilities and Unknown. Free edit keeps the text field. Games without abilities, custom games without a Pokédex and unknown species return an empty list and an empty string. Pass the base species and optionally its form and gender (Male, Female or Genderless). Invalid names or gender return 422. Repeated or unknown parameters return 400. The lookup is read-only. Include your choice in `details.ability` to save it.

`catchMoves` reads the most recent distinct level-up moves through the given level in learning order. It returns an empty array for missing data, including unsupported forms and custom games without a Pokédex. Pass a base species and optional separate form. Invalid names or levels (1–255, up to 100 in strict mode) return 422. Repeated or unknown query fields return 400.

Use `name` for a nickname and `details` for optional string fields `gender` (Male, Female or Genderless), `nature`, `ability`, `ball`, `shiny` ("1") and `move1` through `move4`. Omit empty fields. For a guided starter, create and next accept `starterProfile: { name, details }` with the same optional fields. The encounter determines the form. A manual `add` accepts these fields alongside its level and destination. The entire catch is one edit. Invalid profiles, strict mode violations or profiles on other log entries return 422. A stale revision returns 409. Retry with the original idempotency key.

To offer move swaps, keep the level before a series of edits and query the updated member once.
For example, after the catch above, level up Breeze and choose the first new move for the free slot.

```js
const bird = result.run.members.at(-1);
const raised = await api.command(result.run, {
  action: "set", member: bird.id, field: "level", value: 12,
});
const choices = await api.learnedMoves(raised.run.id, { member: bird.id, from: bird.level });
if (choices.length) {
  await api.command(raised.run, {
    action: "moves", member: bird.id, moves: [...moves, choices[0].move],
  });
}
```

`learnedMoves` returns distinct `{ move, level }` entries in learning order, excluding known moves.
An integer `from` excludes that level and includes the current level. After evolving, pass `from: "evolution"`
for evolution-only moves (level 0) and moves learned by the evolved species at its current level above 1.
For a combined level-up and evolution, query each stage before changing species and merge the choices.
The editor prompts only for local strict-mode edits. API commands never open a prompt.
Missing learnset data returns `[]`. Unknown members return 404, invalid IDs or starting levels return 422,
and repeated or unknown query fields return 400.

## Commands

Use stable IDs from the snapshot, never an array index. Ignore internal `versions` fields. The server supplies edit IDs, field bases and undo patches. An agent can store its own successful edit IDs to undo just its own changes.

| Action | Parameters |
| --- | --- |
| rename | `title`, 1–64 characters |
| copy | Optional `title`. Creates a new snapshot with fresh sync versions. |
| next | `game` and optional `customGame`, `title`, `starter`, `starterProfile`, `strict` and `members`. Starts the next game of a Generationlocke as a new run and returns it (201), leaving this one unchanged. `members` lists the Pokémon to carry over; without it, the party and any earlier Champs go, plus all the fallen if this run already brought some from an earlier game. They keep their IDs, levels and details and record this game as their `origin`. Champs and dead boxes come along with their names and styles, even when empty. The living go to the first Champs box, or a new one named Champs, and earlier Champs stay in theirs. The fallen stay in their dead box, or a new one named Dead, with their cause of death, as a `death` entry in the new journal whose `id` is the Pokémon’s, and a `Died at: Falkner, HeartGold` line in `extra`. Those entries aren’t shown in the timeline or counted as the new game’s deaths. Rules carry over, as do strict mode (unless `strict` is sent), the trainer's `name`, `title` and `image`, and custom types. The new run is guided unless it's a custom game. |
| delete / restore | Move to or from Trash. Deletion is reversible. |
| game | `game` from the catalog, optional `customGame: {name,gen}` for a custom roster generation 1–9 or the full `customGame` from a [game file preview](#community-game-files). Omitting `customGame` switches to the base game. Optional boolean `strict` defaults to false. |
| package | `name` from `catalog.packages`. Applies defaults while preserving custom rules. |
| rules | Full `rules` object. Start from `catalog.classicRules` when unset. `enabled` contains rule keys from `catalog.ruleLabels`; `dupeChamps` (Champs' lines count as dupes) applies only alongside `dupes`. `notes` holds one rule per line, optional `unchecked` lists unchecked zero-based nonblank lines. Optional `preset: {name,clauses}` uses catalog clause indices. Optional `wording` replaces the text of built-in rules, by rule key or clause index, up to `catalog.maxWording` characters each: `{"faint": "Fainted Pokémon are released", "3": "…"}`. A reworded rule works the same. To reset every rule, send `catalog.classicRules`. |
| style | Supply a `style` patch such as `{"accent":"#ff6a00","layout":"Rows"}`. The [image theme](#browser-api) accepts `design`, `background`, `card`, `ink`, `accent`, `layout`, `art`, `font`, `gap`, `radius`, `title`, `fields`, `detail`, `css`, `photo`, [`sections`](#image-sections), [team layout](#image-layout) and [timeline settings](#timeline-style). Omitted settings keep their value, so two people changing different settings both keep their changes. The run's `style` holds the result. A run without one uses the Classic preset. |
| trainer | `key` from `catalog.trainerFields` and string `value`. Empty clears. IDs keep leading zeros. `image` accepts a portrait name or HTTP(S) URL. |
| box | `name`, optional `style: {background,inheritFrom}` from the catalog. Include `boxId` to edit an existing box. On creation, optional `assign` moves a member by ID into the new box. |
| partySize | `size` (integer 1–30). Supply `boxId` only when the change displaces Pokémon. See [Party size](#party-size). |
| add | `species`, optional numeric `level`, `name`, `details` (any [catalog](#http-contract) details but `linkedId`) and `destination` (default `"party"` or a box ID). A full party sends the member to the first box. The edit ID becomes the member ID. |
| set | `member` ID, `field`, `value`, and optional `link` with `linkedTo` (see [Soul Link](#soul-link)). Fields include `name`, `species`, `level` (1–255), `slot`, `cause` and every `catalog.details` key. Set `slot` to a position from 1 through the party size, `"party"` for first available, numeric 0 for the first box or another box UUID. Dex number follows species. Detail strings clear with `""`. Flags use `"1"` or `""`. Neutral gender is `"Genderless"`. Set `cause` after a death or a move to a Dead box. `deathDate` is still accepted for older clients, but the editor no longer shows it. |
| evolve | `member` and optional `species`. A single known evolution is automatic. Choose from `catalog.evolutions` on a branch. A regional `form` leaves only the evolutions that form has. Use `set` for custom species. |
| moves | `member` and an ordered `moves` string array replacing the whole moveset in one edit. Use `[]` to clear. |
| log | `entry` with `kind`, `step` and optional `note`. `step` and its options must come from the guide for the run’s current game. For `catch` include `species`, `method` and numeric `level` exactly as listed. Catch commands can also supply `name` and `details` alongside `entry` (see [Catch details](#catch-details)). A regional form such as `Vulpix (Alolan)` joins the roster as Vulpix with its `form` detail set. The new member ID equals the edit ID. For `win` or `loss` supply `deaths` as a list of party IDs (possibly empty), optional `causes` keyed by ID, and optional `opponent` for a [local trainer](#area-trainers) or other side fight. Omit `opponent` to record the featured boss and earn the badge on victory. Other kinds are `skip`, `miss` and `note`. |
| event | A [manual event](#manual-events) in `event` for a catch, miss, battle, death, checkpoint or note. |
| track | A [tracking preview](#game-tracking) with its `base`, optional `boxes`, `members`, `added`, `entries`, `teams` and `trainer` as in update, and confirmed `deaths`. |
| update | Any of `members`, `added`, `boxes`, `entries`, `catches`, `teams` and `trainer`, applied and undone together. `members` is `[{id, values}]`, where `values` takes any `set` field except `cause` and `linkedTo`, and `slot` is a party slot from 1 through the party size or a box ID. `added` is `[{id, species, name, level, slot, box?, details?}]` with new UUIDs and `slot` 0 outside the party. `boxes` is `[{id, name}]`, `entries` are timeline entries with IDs, and `trainer` is `[{key, value}]`. If any part no longer fits, none of it applies. |
| bulk | `members` with `values` or `destination`, or a list of `rows`. See [bulk editing](#bulk-editing). |
| removeMany | `members` or `boxId`. Deletes the selected Pokémon or clears a box in one reversible edit. See [bulk editing](#bulk-editing). |
| duplicate | `member`. The copy goes beside the original with the same details, except its Soul Link. It takes an open party slot, or the first box. The edit ID becomes the member ID. |
| remove | `member` or `boxId`. A Pokémon’s catch leaves the log, which opens that area again, and so does its death. A box’s Pokémon move to the first box, which can’t be removed. |
| order | Give one of `member`, `boxId` or `deathId`. Set `before` to the next ID or `null` for last. A Pokémon moves within its own party or box. The party keeps the slots it fills. The first box stays first. A standalone death moves within the journal. |
| reverse | `ref` is an accepted edit ID in this run. Undo consumes the reference. Reverse the returned edit ID to redo. Overlapping changes can block a reversal. |

To move a death logged late, use the IDs of the death and the following entry from the same run’s `journal`.
The example places a starter’s death immediately before the Route 1 catch. It preserves the cause, the roster and every other entry.

```js
const starter = run.journal.find(e => e.kind === "catch" && e.step === "Starter");
const loss = run.journal.find(e => e.kind === "death" && e.deaths[0] === starter.id);
const nextCatch = run.journal.find(e => e.kind === "catch" && e.step === "Route 1");
const input = { action: "order", deathId: loss.id, before: nextCatch.id };
const moved = await api.command(run, input);
// To undo, use await api.command(moved.run, { action: "reverse", ref: moved.id }).
```

The browser accepts the same `input` in `window.nuzlocke.v1.command(input)`. HTTP returns the edit ID and updated run.
Combining targets returns 400, an unknown source returns 404 and a malformed destination returns 422.
A stale revision, missing destination, unchanged order or move before the Pokémon’s own catch returns 409.
Battle casualties stay with the battle. Deaths carried from another game stay outside this timeline. Neither can be moved separately (409).

To correct a skip when the Pokémon already exists, pass `catches` to `update`.
Each item links a skip entry ID to an existing member ID and supplies the original species, method and level.
The catch keeps the skip’s position and note. The roster stays intact. Invalid fields return 422.
A missing skip, duplicate encounter, incompatible evolution or encounter table mismatch returns 409.

```js
const skip = run.journal.find(e => e.kind === "skip" && e.step === "Route 1");
const patrat = run.members.find(m => m.details?.met === "Route 1" && m.species === "Patrat");
await api.command(run, { action: "update", catches: [
  { skip: skip.id, member: patrat.id, species: "Patrat", method: "Walk", level: 2 },
] });
```

To start the next game of a Generationlocke, send `next` to the finished run. `members` is optional. List everyone to bring the fallen too.

```js
const { run: black } = await api.command(heartgold, { action: "next", game: "black", starter: "Snivy" });
black.members.filter((m) => m.box); // the HeartGold team, in Champs
```

Example for a guided catch after reading the run and the guide.

```json
{"revision":7,"action":"log","entry":{"kind":"catch","step":"Route 1","method":"Grass","species":"Pidgey","level":3}}
```

## Game build matching

The standalone [reader module](rom-data.md#match-a-rom-or-patch) from `GET /rom-reader.js` (client `romReader()`) checks the exact bytes on your own device. There is no upload route. You can inspect the `gameBuilds` and `maxBuildBytes` exports or find them in `catalog().gameDefinitions.romReader`.

```js
import { readFile } from "node:fs/promises";
import { matchGameBuild, gamesForFingerprint } from "./rom-reader.mjs";
const { fingerprint, games } = await matchGameBuild(await readFile("my-game.bps"));
console.log(fingerprint, games, gamesForFingerprint(fingerprint));
```

Pass a nonempty Uint8Array of at most 256 MiB. The returned `fingerprint` is the full lowercase SHA-256 hex string. `games` contains the matching game IDs and is empty when no published build matches. The same game file can have more than one mode. Use the player's explicit choice when creating the run. Invalid bytes and malformed fingerprints return 422.

The browser adds local matches. The example assumes a file you selected in your own integration and a known Odyssey Hard patch.

```js
const editor = window.nuzlocke.v1;
const found = await editor.matchGameBuild(new Uint8Array(await file.arrayBuffer()));
if (!found.games.length && !found.remembered && !found.unavailable) {
  await editor.rememberGameBuild(found.fingerprint, { game: "odyssey-hard" });
}
const saved = await editor.rememberedGameBuilds();
console.log(saved.map(({ fingerprint, name }) => [fingerprint, name]));
```

`rememberGameBuild(fingerprint, choice)` takes only `{game, customGame?}`, including a validated definition when supplied, and returns `{fingerprint, choice}`. Use `editor.previewGameDefinition(definition).choice` for a community file. List entries also include `name`. A subsequent check adds the stored `remembered` choice. These operations never change a run. Call `await editor.forgetGameBuild(found.fingerprint)` to remove the local copy. A duplicate or published match returns 409. Unknown fields return 400 and invalid games return 422. A storage failure sets `unavailable` on a lookup and returns 503 on a storage operation.

## Local GBA reader

Choose a [supported English cartridge layout](rom-data.md) and keep the game on the caller's device. `GET /rom-reader.js` supplies the same dependency-free module used by the editor. `GET /catalog` supplies `gameDefinitions.romReader` with `minBytes`, `maxBytes`, `layouts` and a `dictionary` of familiar spellings for species, abilities and moves. No endpoint accepts a ROM. On Node 24, save the module from your trusted server and review it before importing it.

```js
import { writeFile } from "node:fs/promises";
await writeFile("rom-reader.mjs", await api.romReader(), { flag: "wx" });
```

```js
import { readFile } from "node:fs/promises";
import { readGameRom } from "./rom-reader.mjs";
const { romReader } = (await api.catalog()).gameDefinitions;
const result = await readGameRom(await readFile("./my-game.gba"), romReader.dictionary);
console.log(result.base, result.revision, result.warnings);
console.log(result.definition.dex.species[0]);
```

In the editor, pass a `Uint8Array` to `await editor.readGameRom(bytes, options)`. It uses the built-in dictionary and validates the draft. For example, with an input file from a local file picker:

```js
const bytes = new Uint8Array(await file.arrayBuffer());
const result = await window.nuzlocke.v1.readGameRom(bytes, { evolutions: false });
console.log(window.nuzlocke.v1.previewGameDefinition(result.definition).summary);
```

The optional last argument accepts `levels` and `evolutions`. Omit a field for automatic offsets, pass `false` to skip, or pass a four-byte-aligned integer file position (e.g. `0x32937c` for Emerald level moves). Both interfaces return a promise for `{base, code, revision, fingerprint, addresses, warnings, definition}`. The fingerprint is a lowercase SHA-256 hex string. The addresses are the accepted byte offsets. A failed optional auto-detection gives a warning and omits the table. Invalid arguments, failed header or core table checks and invalid explicit offsets reject with `status: 422`. Web Crypto requires HTTPS or localhost in a browser.

Review the resulting schema 2 object and give it a stable ID, name and version. Only send `result.definition` to `api.previewGameDefinition()` if you want to share those tables with the server. Use the returned choice in a normal run creation or game change. A preview is read-only.

## Randomizer logs

Use [a supported ZX log](randomizer-logs.md) locally. `(await api.catalog()).gameDefinitions.randomizer` and `editor.catalog().gameDefinitions.randomizer` give `{ tool, version, maxBytes, games }`. The editor accepts UTF-8 text up to 4 MiB. For example, with a browser `File` called `file` and the editor open, inspect trainer names and preview one selected team.

```js
const editor = window.nuzlocke.v1;
const text = await file.text();
const scan = editor.scanRandomizerLog(text);
console.log(scan.base, scan.version, scan.counts);
console.table(scan.trainers);
const trainers = scan.trainers.filter(t => t.size > 0 && t.size <= 6).slice(0, 1).map(t => t.id);
const result = editor.readRandomizerLog(text, { trainers });
console.log(result.warnings, editor.previewGameDefinition(result.definition).summary);
```

The standalone client provides the same parser as a dependency-free JavaScript module. Save the source in a new file on a trusted machine.

```js
import { writeFile } from "node:fs/promises";
await writeFile("randomizer-reader.mjs", await api.randomizerReader(), { flag: "wx" });
```

```js
import { readFile } from "node:fs/promises";
import { scanRandomizerLog, readRandomizerLog } from "./randomizer-reader.mjs";
const { romReader } = (await api.catalog()).gameDefinitions;
const text = await readFile("./emerald.log", "utf8");
const { counts, trainers } = scanRandomizerLog(text);
const ids = trainers.filter(t => /leader/i.test(t.name) && t.size > 0 && t.size <= 6).map(t => t.id);
const result = readRandomizerLog(text, romReader.dictionary, { trainers: ids });
console.log(counts, result.definition.steps.length, result.warnings);
```

`scanRandomizerLog(text)` returns `{ base, version, counts, trainers }`. The version is the randomizer version. Counts cover `traits`, `movesets`, `evolutions`, `encounters` (sets) and `starters`. Each trainer has `{ id, name, size }`. No teams are selected by default.

`readRandomizerLog(text, dictionary, options?)` returns `{ base, version, definition, warnings }`. The browser method uses the built-in dictionary, so omit that argument. Options are booleans `traits`, `movesets`, `evolutions` and `encounters` (each defaults to true for present sections) and `trainers`, an ordered array of distinct trainer numbers. Turning off a section leaves its data out. Trainer levels and moves appear only for selected battles. A route gets the logged starter choices or the standard choices at level 5. With no route, the draft needs a Pokédex.

The browser validates the complete game file before returning it. The standalone module returns a draft. After review, submit only `result.definition` to `await api.previewGameDefinition(result.definition)` for full validation and a `choice`. Use that choice to create a run when ready. The raw log stays local. The approved definition contains spoilers and selected trainer names. No reader endpoint accepts a log upload. Unsupported games, invalid text, duplicate trainer numbers, bad selected rows or a draft beyond the game-file limits throw locally. The browser methods and server definition validator use 422 for invalid data.

## Community game files

`GET /catalog` includes `gameDefinitions` with `format`, `schema` (1 for guides), `schemas` (all supported versions), `maxBytes`, `example`, `dexExample`, `romReader`, `randomizer` and the blank builder `draft`. Send a [definition](game-definitions.md) to `POST /game-definitions/preview` as the JSON body. Use an object with `format`, `schema`, `id`, `name`, `version`, `base`, `starters`, `steps` and optional `region`, `mode`, `by`, `notes`, `maps`. A valid preview returns `choice: {game, customGame: {name, gen, definition}}` and `summary: {starters, areas, trainers, badges, maps}`. Starters and badges are lists of names. The other schema 1 summary fields are counts.

```js
import { createClient } from "./api/client.mjs";
const client = createClient();
const { example } = (await client.catalog()).gameDefinitions;
const { choice, summary } = await client.previewGameDefinition(example);
const { run } = await client.create({ ...choice, guided: true, starter: summary.starters[0] });
console.log((await client.guide(run.id)).cap); // 14
console.log((await client.analysis(run.id, { step: "Marin" })).double); // true
const file = await client.gameDefinition(run.id);
file.version = "1.1";
file.steps[2].cap = 17;
const next = await client.previewGameDefinition(file);
const edit = await client.command(run, { action: "game", ...next.choice });
console.log((await client.guide(run.id)).cap); // 17
await client.command(edit.run, { action: "reverse", ref: edit.id });
```

Use `choice` unchanged with create, next or a revision-checked game command. These writes use ordinary retry receipts and conflict rules. A run and its copies each pin the full definition. A pending catch made against an older game revision requires review if the game changes. Read just the definition via `GET /runs/:id/game-definition` and share the JSON as `<id>.game.json`. This omits the run, team, history and player settings. A definition is visible to people who can read the run.

The browser supports the same workflow offline. Previewing and editing the returned object changes nothing in the run until a write.

```js
const editor = window.nuzlocke.v1;
const { choice } = editor.previewGameDefinition(editor.catalog().gameDefinitions.example);
editor.create({ ...choice, starter: "Treecko" });
console.log(editor.guide().cap, editor.areas().maps);
const json = JSON.stringify(editor.gameDefinition(), null, 2);
```

The [visual builder](game-definitions.md#build-a-game) edits this plain object locally. Start with a detached template from `editor.catalog().gameDefinitions.draft` or the HTTP client. The blank template still needs a title, stable ID and game data before preview. Edit arrays in play order, expand level ranges to numbers, and use the same area name for trainer locations and map pins. A script can keep or discard an unfinished object without writing to the server.

```js
const { draft } = (await api.catalog()).gameDefinitions;
Object.assign(draft, { id: "coral-bay", name: "Coral Bay" });
draft.starters.push({ species: "Mudkip", level: 5 });
draft.steps.push(
  { area: "Harbor", encounters: [{ species: "Zigzagoon", method: "Grass", levels: [2, 3, 4, 5], rate: 100 }] },
  { trainer: "Marin", area: "Harbor", team: [{ species: "Wingull", level: 10 }], badge: "Tide" }
);
draft.maps = [{ name: "The inlet", width: 12, height: 8, places: [{ area: "Harbor", x: 1, y: 2 }] }];
const checked = await api.previewGameDefinition(draft);
console.log(checked.summary, JSON.stringify(checked.choice.customGame.definition));
```

Schema 2 requires a `dex` object. See [the fields, inheritance rules and limits](game-definitions.md#pokédex). The summary adds `dex: {mode, species, forms, moves, types}`. Counts describe the supplied rows. With `mode: "only"` Strict mode limits catches to those listed. With `"extend"` the base game supplies its remaining species. Free editing includes extra names from the shared catalog. For manual tracking, supply empty arrays for both `starters` and `steps` and omit the starter on create. Guide requests then return 422.

```js
const { dexExample } = (await api.catalog()).gameDefinitions;
const { choice, summary } = await api.previewGameDefinition(dexExample);
const { run } = await api.create({ ...choice, strict: true, starter: "Glimfin" });
const { types, factors } = await api.runTypeChart(run.id);
console.log(summary.dex, factors[types.indexOf("Prism")][types.indexOf("Rock")]); // 2
const result = await api.analysis(run.id, { step: "Mira" });
console.log(result.rules.definition, result.matchups[0].deal[1].damage);
```

The current browser run's `await editor.typeChart()` uses the same chart. Pass a generation number to get a standard chart. `editor.roster()` or `await api.roster(run.id)` includes supplied stats, types, local numbers, abilities, moves, level moves, evolutions and forms. The `moves` suggestions carry each move’s type. The complete raw data comes from `gameDefinition`. Catch suggestions, type reports, profiles, move offers, and analysis use the pinned data. In a custom Pokédex battle `rules.definition` gives the file ID and version and `approximation` explains the base mechanics. A missing run returns 404.

Invalid schema versions, extra fields, duplicate stops, unknown locations, invalid levels or rates, and mismatched base games return 422. The normalized definition is limited to 1 MiB. A malformed HTTP body returns 400. A request over the 4 MiB transport limit returns 413. Reading a missing definition returns 404. A stale write returns 409. Custom games without a definition keep their existing behavior.

## ROM hack support

Use `GET /runs/:id/rom-hack`, `await client.romHack(id)` or the editor’s `window.nuzlocke.v1.romHack(id?)` to check the selected version. Omit the browser ID for the open run. A missing run returns 404. Standard and simple custom games return JSON `null`. A game file always gets its own support report, even if its base game has a reader.

```js
const { run: hardcore } = await client.create({ game: "radical-red-hardcore", guided: true });
const coverage = await client.romHack(hardcore.id);
console.log(coverage.name, coverage.mode, coverage.version);
console.log(coverage.saveInfo.formats, coverage.saveInfo.boxes); // [".sav", ".srm"], 25
console.log(coverage.liveInfo?.emulator, coverage.liveInfo?.testedVersion); // mGBA, 0.10.5
console.log(coverage.exports.gameSave); // false
```

The response combines the coverage fields below with `game` (run’s game key), `name`, `source` (`"built-in"` or `"game-file"`), `manual`, `saveStates` and `exports` flags for `run`, `profile`, `definition` and `gameSave`. The last flag means writing back to the game. An absent `saveInfo` or `liveInfo` means no built-in reader of that kind. User-defined layouts are separate.

- `saveInfo` lists the language, typical `formats` by extension, original size in `bytes` and optional trailer. A `"clock"` adds exactly `maxTrailer` bytes. A `"footer"` can add up to `maxTrailer`. The reader checks the file contents. `selection: "explicit"` requires a game choice. `party` and `badges` are booleans and `boxes` is the number of PC boxes. For repeated saves, `tracking: "review"` requires review. `"supported"` allows automatic routine progress after the initial review.
- [`liveInfo`](#radical-red-in-mgba) describes the emulator, version tested, available fields and review requirement. For both reader types, `verified: "synthetic"` means test records were used. No private file data, pairing details or trainer data appear in this report.

## ROM hack coverage

```js
const { games } = await client.catalog();
const { mode, version, support, notes } = games["radical-red"].hack;
console.log(mode, version, support.save, notes);
```

In the editor use `window.nuzlocke.v1.catalog()`. Each game key identifies a fixed mode and version. The shared `hack.id` identifies their Pokémon data. The fields `encounters`, `timeline`, `strict`, `analysis` and `save` under `support` use `"yes"`, `"partial"` or `"no"`. Read `notes` for limitations. Save support refers to reading the game's own files. All editor runs can still be exported. Use the run's roster in both free and Strict modes to find hack-exclusive Pokémon. The global catalog retains National Dex numbers.

Use `client.typeChart({ game })` for the type matrix. In `roster(id).species`, editions that supply stats add `baseStats: {hp, atk, def, spa, spd, spe}`, `abilities: string[]` and `evolutions: [{species, method?}]` for base species and their forms. No method means the requirement is unspecified. Partial battle support adds `approximation` to analysis. In `guide(id).steps` and `areas(id).areas`, optional `rates[method][species]` are documented encounter percentages, before player rules. Missing entries are unknown. Levels use the game's published ranges.

```js
const game = "renegade-platinum";
const { run } = await client.create({ game, starter: "Turtwig", strict: true });
const route = (await client.guide(run.id)).steps.find(s => s.step === "Route 201");
console.log(route.rates.Night.Hoothoot); // 10
const { types, factors } = await client.typeChart({ game });
console.log(factors[types.indexOf("Dragon")][types.indexOf("Fairy")]); // 0
```

The optional `hack.reference` is an external reference URL and `hack.typeColors` supplies additional type colors. A guided run with `hack.starterPair` and a chosen starter records both partners, lead first. An unknown starter returns 422. Pass `guided: true` and omit `starter` to start empty. The guide’s `cap` is `null` where there is no cap, including Odyssey Picnic. An optional `forms` array on a roster species gives each form’s `name`, `number`, `types`, `baseStats`, `abilities` and optional `evolutions`.

```js
const options = { game: "odyssey-picnic", guided: true, starter: "Minun", strict: true };
const { run: picnic } = await client.create(options);
console.log(picnic.members.map(m => m.species)); // Minun, Plusle
console.log((await client.guide(picnic.id)).cap); // null
const dex = await client.roster(picnic.id);
console.log(dex.species.find(m => m.name === "Minun").forms[0].types); // Electric, Aether
```

In the editor use `const editor = window.nuzlocke.v1`, then `editor.create(options)`, `editor.guide()` and `editor.roster()` for the active run.

## Strict mode

Read `GET /catalog` → `strictGames` for supported standard games. This is every built-in game. Pass `strict: true` on create or in a game command. The run and run list include `strict: true` when active. Set it to false or omit it in a game command to turn it off. Custom games cannot enable it. Switching preserves existing member data. An unsupported game, a non-boolean value or a restricted edit returns 422. Stale revisions return 409.

```js
import { createClient } from "./api/client.mjs";
const api = createClient();
const { run } = await api.create({ game: "red", starter: "Bulbasaur", strict: true });
const { schema } = await api.roster(run.id);
console.log(schema.learnsets.Bulbasaur, schema.evolutions.Bulbasaur);
const edited = await api.command(run, {
  action: "moves", member: run.members[0].id, moves: ["Tackle", "Growl"],
});
await api.command(edited.run, { action: "game", game: "red", strict: false });
```

The browser equivalents are `window.nuzlocke.v1.create(input)`, `command(input)` and `roster()`. The active roster includes a `schema` with species names, compatible `learnsets` and `evolutions` keyed by species, editable detail keys in `fields`, `balls`, `methods`, `locations`, `maxMoves`, `maxLevel`, `maxDV` and `maxStatExperience`. The Game panel uses `expShareLabel` and `hiddenRules` for version-specific labels and checklist visibility. The global catalog remains complete. Other keys are additive and vary by game:

- `game` and `gen` identify the schema. `ivLabel` and `evLabel` name what the game stores in `IV` and `EV` fields. `maxIV` and `maxEV` are their limits, and `maxTotalEV` is present where a total applies. `maxDV` and `maxStatExperience` are only present in Gens I–II.
- `learnsets` has an entry for every species, plus one such as `Vulpix (Alolan)` for each form with its own moves. The member’s `form` picks the entry, or `gender` for species such as Meowstic. A species only found in a regional form lists that form’s moves. `Hidden Power` also accepts typed names such as `Hidden Power Fire`.
- `abilities` is keyed the same way. A form without an entry has its species’ abilities. `items` lists known held items. A value outside the editor’s item catalog is accepted, and an item known only from other games is rejected.
- `fixedGenders` maps species with one possible gender to `"Female"`, `"Male"` or `"Genderless"` (Neutral in the editor). Gen I omits the map. Species with more than one gender, including those with separate male and female forms, have no entry.

In Strict mode, `add`, `log` with a catch and guided starters fill a missing `details.gender` in the same edit. This works with the catch prompt turned off. Explicit values on a catch are preserved. When `set` or `evolve` changes the species to one with a fixed gender, the two fields change and undo together. Older catches with a blank field show the default in Info without changing the saved run. Free edit leaves the choice open.

```js
const { run: black } = await api.create({ game: "black", guided: true, strict: true });
const roster = await api.roster(black.id);
console.log(roster.schema.fixedGenders.Vullaby); // "Female"
const caught = await api.command(black, { action: "add", species: "Vullaby" });
console.log(caught.run.members[0].details.gender); // "Female"
```

The response is large in later games, up to about 700 KB of JSON for `schema`, so fetch it once per game.

Roster move suggestions include level-up moves at any level, machines, tutors, egg moves and in-game gifts, including previous stages. Use `moves` to replace the whole list or remove earlier custom entries.

Red uses the existing keys for compatibility. `SpA` stores Special, `IV` stores DVs (0–15) and `EV` stores stat experience (0–65535). Each is a string, e.g. `"SpA IV": "13"`. The derived HP DV uses the low bits of Attack, Defense, Speed and Special in that order. Leave `HP IV` and `SpD` unwritten. Gen II works the same way except that `SpD Stat` is its own value. Its `SpD IV` and `SpD EV` follow `SpA`. Raw snapshots preserve earlier values even for hidden fields. Disable strict mode to edit them.

## Browser API

Use `window.nuzlocke.v1` in the editor page. If it is absent, wait for the window event `nuzlocke:ready`. This event signals local readiness. Use `sync()` to check whether the server is connected. You can also drive this API from a local browser extension or Playwright. A run's style travels with the run, so `setTheme` changes it for everyone on a shared run. A new browser profile has its own saved themes and preferences.

```js
const editor = window.nuzlocke.v1;
const {run: attempt} = editor.create({title:"Local test", starter:"Bulbasaur"});
editor.command({action:"trainer", key:"name", value:"Leaf"});
editor.setTheme("Classic");
const shades = await editor.spritePalette("Pikachu", { shiny: "1" });
editor.setTheme({ ...editor.themes().current, accent: shades.at(-2) });
const overlay = editor.streamConfig();
overlay.theme.ink = editor.catalog().typeColors.Dark;
overlay.theme.accent = editor.catalog().games.red.color;
editor.setTheme({...editor.themes().current, detail:"{trainerName} · {species}"});
const image = await editor.png(); // PNG Blob
const save = editor.exportRun();  // Uint8Array with pending local edits
const checkpoint = await editor.checkpointZip("01"); // File named 01.zip
const archiveBytes = await checkpoint.arrayBuffer();
await editor.save();              // IndexedDB write barrier
```

Methods that edit shared data use the editor's local queue. They update the editor immediately, including offline. The HTTP API sees them after synchronization. No method needs DOM selectors. Finish any uncommitted text input before issuing an edit to the same field.

A successful `await editor.save()` covers the local queue, including changes from an offline tab. Server confirmation arrives separately. The browser stores pending edits and the confirmed history in the same strict transaction when processing a receipt. Closing a tab after the save barrier preserves unacknowledged edits for the next connection.

| Method | Behavior |
| --- | --- |
| `list()`, `get(id?)`, `open(id)` | List local runs, read a detached snapshot (default current), or switch the active run. |
| `previewRun(bytes)` | [Preview a portable save](#save-previews) locally. Pass a `Uint8Array`. |
| `randomize(options?)` | [Roll a game and rules](#randomize) on the device. Pass the returned `setup` to `create` to save it. |
| `create(options?)`, `importRun(bytes, title?)` | Create and open a run. Use a `Uint8Array` for imports. |
| `search(query)`, `await csv()` | [Search](#search) the open run, or read its roster as CSV text. Neither changes the search box. |
| `await readTeam(text)`, `await writeTeam()` | Read a [Showdown team](#showdown), or write the party as one. |
| `await readGameSave(bytes, options?)` | Read a supported retail or ROM hack save, as [over HTTP](#game-saves). Pass its `file` to `importRun`. |
| `await gameSaveBoxes(bytes, options?)` | Read or update [remembered PC box destinations](game-saves.md#remembering-pc-boxes) in this browser, keyed by game and trainer. Returns a fresh number-to-destination map for occupied boxes. Accepts the same `game` and `fileName` hints as `readGameSave`. Pass `boxes` to change specific destinations. Use `"Boxed"` to reset one. Invalid or absent boxes and writes without a trainer ID throw 422. A storage write failure throws 507. |
| `tracking` | [Watch a save, connect a live source and review possible deaths](#game-tracking) in this tab. |
| `await readSaveUpdate(bytes, options?)` | What a newer save changes in the open run. Pass its `command` to `command`. |
| `await readV1(text)` | Read a `nuzlocke.json` from the original generator, as [over HTTP](#v1-saves) with no size limit. Pass a run’s `file` to `importRun`. |
| `command(input)` | Apply a command to the active run using the current local field versions. Omit `revision`. Returns `{id,run}` like create and import. Copy opens the new run. Use `undo()` and `redo()` for the editor's own history instead of `reverse`. |
| `await checkpointZip(name)` | Render a ZIP File from the active run at call time, including offline edits. For `"01"`, `01.zip` contains `01-team.png`, `01-timeline.png` and `01.nuz` using the same exports as `png()`, `timelinePng()` and `exportRun()`. Both full images are included regardless of the visible side and zoom. Pass a filename stem of 1–64 characters after trimming. Empty names, reserved device names, path separators, invalid filename characters and trailing dots give a 422 error. This browser operation neither downloads the file nor changes the suggested name. |
| `nextCheckpointName()` | Read the name suggested by Download checkpoint for this run on this device. It starts at `"01"`. Starting a numbered download in the UI advances it with leading zeros preserved. Other names leave it unchanged. |
| `save()`, `exportRun()` | Await a boolean indicating local persistence, or read portable bytes. |
| `sync()`, `subscribe(listener)` | Read status, connected count, `people`, confirmed server snapshot, pending conflict and `canKeep`. Each person has `id`, `name`, `role` (`owner`, `editor` or `viewer`), `icon` and `shiny` once they chose a Pokémon, `self` on your own connection and, for owners, the guest's `run` and `share`. Listeners run on editor run or sync updates, including presence. Call the returned function to unsubscribe. |
| `resolve(id, "mine" \| "theirs")`, `retry()` | Use the current conflict ID. Mine is available only when `canKeep` is true. For a contested catch, mine keeps it in a box. Retry resumes after local storage failure. |
| `catalog()`, `roster()`, `guide()`, `journal()`, `await analysis(input)` | Same lookup and battle data as HTTP, using local state. |
| `spreadsheet(options?)` | Read or set the local [spreadsheet order](#spreadsheet-order) and return grouped rows. |
| `await gameSaveBackups()` | List [original game saves](#original-game-saves) in this browser, newest first. |
| `await backupGameSave(bytes, fileName, game?)` | Keep the original file and return its entry. |
| `await readGameSaveBackup(id)` | Return the original file as a fresh `Uint8Array`. |
| `await deleteGameSaveBackup(id)` | Permanently remove one local game save backup. |
| `await backups(runId?)` | Automatic restore points in this browser, newest first: `{id, run, title, at, revision, size, total, party, style?}`. `at` is in milliseconds. Omit the ID for every run, including deleted ones. |
| `await backup(runId?)` | Back up a run now. Returns the new restore point, or `null` if nothing changed since the last one. |
| `await readBackup(id)` | The restore point as `.nuz` bytes. |
| `await restoreBackup(id, title?)` | Open a restore point as a new run and return `{id, run}`. The original stays as it is. A damaged one throws with status 422. |
| `await storage()`, `await keepStorage()` | Read `{persisted, usage, quota, low}`, or ask the browser not to clear this site's data. Resolves to whether it agreed. |
| `folders()` | Read a detached array of `{id, name, runs}`. Each `runs` array contains run IDs, including members currently in Trash. |
| `createFolder(name, runId?)` | Return the new folder ID. Optionally move a run into it in the same edit. |
| `renameFolder(id, name)`, `deleteFolder(id)` | Rename a folder or dissolve it without deleting any runs. Both return `undefined`. |
| `moveRun(runId, folderId)` | Move an existing run into one folder or pass `null` to unfile it. Returns `undefined`. |
| `await spritePalette(species, details?)` | Read up to eight distinct opaque sprite colors, sorted from dark to light as `#rrggbb`. Pass a member’s details for its form, shiny, egg or sprite override. Invalid details raise 422. Unknown species use the fallback sprite. Available offline. Game colors and type swatches are in `catalog().games[id].color` and `catalog().typeColors[type]`. |
| `themes()`, `setTheme(nameOrObject)` | Read the run's current style, presets and this browser's saved themes. Apply, for everyone on the run, a preset name, saved name or complete valid theme. Edit a copy of the current theme for custom colors, layout, fields and CSS. The built-in presets are Classic, Generations, League and Journey. For compatibility, v1 still accepts the retired names when no saved theme has that name. |
| `saveTheme(name)`, `deleteTheme(name)` | Save or replace a browser-local theme, or delete it. Return a success boolean. |
| `resultView(optionalSide)` | Read or set the [result view](#result-events). Returns `"team"` or `"timeline"`. Unknown sides throw an API error with status 400. |
| `await timelinePng(theme?)` | Render the complete [styled timeline](#timeline-style) to a PNG Blob. Accepts a preset name, a saved theme name or a full theme. Defaults to the current style. The team image and shared theme stay unchanged. |
| `await png(optionalTheme)` | Render the full image to a Blob with the editor renderer. The optional theme overrides this render only. Champs (in a box named Champs or styled as Champs), boxed and fallen Pokémon (in a dead box or with a recorded death) appear as one line of sprites under the team, capped per group so it fits. Each group is titled with its box’s name, or Champs, Boxed or Dead when it spans several; the `hidden` detail leaves a Pokémon out. |
| `partner()` | The open run's [Soul Link](#soul-link) partner as `{run, name, online, pairs, prompts}`, live or last seen, or `null`. `run` holds the whole team, so a template can draw both side by side. |
| `await linkInvite()`, `await linkJoin(secret)` | Owner only. Create a Soul Link invite, with its `url`, or link the open run to a partner's. |
| `resolvePrompt(id, decision?)` | Do what a prompt from `partner().prompts` asks, or pass `"ignore"` to hide it in this browser until its cause comes back. Ignored prompts stay in `prompts`. `types` can only be ignored and `loss` can only be accepted. Throws if the prompt no longer applies. |
| `matchLoss(memberId)` | Move a Pokémon whose partner died to Dead and record why. Two edits, as the prompt in the timeline does. Throws if there is no loss to match. |
| `await access()`, `await invite(role, label?, key?)`, `await revoke(shareId, key?)` | Owner only. List, create or revoke [invite links](#shared-runs) for the active run. `invite` also returns `url`, the link to send. Set `VITE_SHARE_ORIGIN` when guests reach this Mac by another address. |
| `identity(next?)` | Read or change how you appear to others on a shared run: `{name, icon, shiny}`. Pass any of the keys. `icon` must be a species name and is stored in its catalog spelling. Saved in this browser and sent on every connection. An invalid identity throws 422. |
| `catchPrompt(enabled?)` | Get or set the local **Ask for details on catch** boolean. Other values throw 422. |
| `showHiddenStats(enabled?)` | Get or set **Show hidden stats** for this browser. Returns the current boolean (default `true`). Other values throw 422 without changing it. |
| `showOptimalStrategy(enabled?)` | Get or set **Show Find Optimal Strategy** in this browser, including offline. Defaults to `false`. Returns the current boolean. Other values throw 422. [Strategy searches](#battle-strategy) are always available by explicit API request. |
| `learnedMoves({ member, from })` | Same move choices as HTTP for the open run, including offline. |
| `catchAbilities({ species, form?, gender? })` | Same ability choices and default as HTTP, using the open run even while offline. |
| `catchMoves({ species, level, form?, gender? })` | Same suggestions as HTTP, using the open run even while offline. |
| `appearance(mode?)` | Get or set `light`, `dark` or `system` on this device. |
| `shortcuts(keys?)` | List this device’s keyboard shortcuts as `{id, name, key, default}`. Pass `{next: "X", search: ""}` to change or turn off some and return the rest to their defaults, or `{}` to reset all. Letters are uppercase, with `Shift+` before shifted ones. A shared or unusable key throws 422. |
| `boxesHeight(value?)` | `window.nuzlocke.v1.boxesHeight(220)` sets and returns pixels for this page (80–75% of viewport height, minimum 80). Omit to read; `null` restores automatic sizing and returns `null`. Non-finite or nonnumeric values other than `null` throw `ApiError`. |
| `panel(name, options?)` | Read or change `details` or `timeline`. Supply `{collapsed,size}` or either key. Size is clamped to the current layout. |
| `viewport()`, `pan(dx,dy)`, `zoom(percent)`, `fit()` | Inspect or change local preview position and magnification. PNG dimensions stay unchanged. |

The browser API returns copies of run data. Use explicit methods to change it. `setTheme` changes the run's shared style, which everyone on the run sees. Saved themes, view state and undo stacks stay in this browser. They are not shared with other users or packed in `.nuz`.

### Automatic backups

The editor saves a restore point a few seconds after a change, at most every 10 minutes per run, and when you leave the page. It keeps the latest 10 for each run, then one a day for two weeks, then one a week for 12 weeks, within 50 MB. Backups live in their own database in this browser and aren't sent to the server, so the HTTP API has no equivalent. To back up from a script, save the bytes from `GET /runs/:id/export`. Guests on a share link don't get backups.

### Original game saves

**Backups → Game saves** keeps one file for each selection in Import save, New Nuzlocke or Connect game, including a cancelled preview or a file the editor cannot interpret. Reusing a name or selecting the same file twice leaves both entries available. Changing a preview’s game updates its label. Choose **Download** to get the original bytes and file name, including any emulator footer. Each readable file shows its own party in slot order. Search the list by file name, game, trainer, trainer ID, Pokémon species or nickname.

These originals belong to this site and browser profile. They stay available offline, independently of any run or automatic restore point. They never enter a shared run, HTTP request, checkpoint or `.nuz` export. The editor leaves them in place until you delete them. Clearing site data, losing the browser profile or browser eviction can still remove them. Use `keepStorage()` to request persistent storage and keep important downloads separately. Earlier imports cannot be recovered from a tracker snapshot.

```js
const editor = window.nuzlocke.v1;
const saves = await editor.gameSaveBackups();
const team = saves[0]?.party ?? [];
console.table(team.map(({ name, species, level }) => ({ name, species, level })));
const older = saves.filter(s => s.fileName === "white.sav")[1];
if (older) {
  const bytes = await editor.readGameSaveBackup(older.id);
  const link = document.createElement("a");
  link.download = older.fileName;
  link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

// Keep older files without opening or updating a run, just like Add files.
async function keepOriginals(files) {
  for (const file of files) {
    try {
      if (file.size > 16 * 1024 * 1024) throw Error("File exceeds 16 MiB.");
      await editor.backupGameSave(new Uint8Array(await file.arrayBuffer()), file.name);
    } catch (error) {
      console.warn("Keep the original", file.name, error.message);
    }
  }
}
```

`backupGameSave(bytes, fileName, game?)` accepts a nonempty `Uint8Array` up to 16 MiB and a bare filename ending in `.sav`, `.dsv`, `.srm` or `.sa1` (case insensitive). The automatic game reader supports files up to 1 MiB. Larger files are kept without automatic identification. The optional game ID guides detection of paired versions and hacks. Success resolves after the file and its metadata commit together. Each call creates a new ID. The returned entry has `{ id, fileName, size, at, game?, trainer?, trainerId?, time?, badges?, party? }`. Size is in bytes and `at` is the local capture time in Unix milliseconds. The game, trainer, trainer ID, play time and badge count depend on what the reader can identify. Failed recognition still keeps the original. Listing and reading return detached data.

When available, `party` is an array of `{ name, species, level, types, details }` from the game file. It excludes boxed Pokémon. The `details` object contains only the optional appearance fields `form`, `shiny`, `egg`, `sprite` and `gender`. A recognized save with no party has an empty array. Files without a readable team remain downloadable. The first listing of an older recognized backup reads the original locally and caches its party without changing the bytes, upload time, ID or order. Team previews never use the open run.

`tracking.connect` keeps manually selected saves and each changed, readable version of a watched file. The custom layout picker also stores samples with one of the game save extensions. Layout definitions, generic memory samples, polling unchanged bytes, reviewing boxes and receiving live party frames add no copies. `tracking.state().backupId` is the last capture ID, `null` after a storage failure, or absent before a capture. The preview helpers `readGameSave`, `readSaveUpdate` and `tracking.readSave` remain read-only. Deleting an entry with `await editor.deleteGameSaveBackup(id)` resolves to `undefined` and removes just that local copy. The UI asks for confirmation first.

Guests receive 403. Unknown or already deleted IDs give 404. Invalid inputs and damaged stored bytes give 422. Unavailable or full storage gives 507. Import and tracking can continue after a storage warning. Check that you still have the original file.

### Personal run folders

Folders have a single level. They belong to this browser profile and work offline. They are excluded from the shared HTTP library and portable saves. Run IDs, links and revisions remain stable. A restored run keeps its folder unless that folder was removed. For the same count as the UI, intersect `runs` with non-deleted IDs in `list()`.

```js
const api = window.nuzlocke.v1;
const runId = api.get().id;
const folderId = api.createFolder("Kaizo Runs", runId);
api.renameFolder(folderId, "Kanto challenges");
console.log(api.folders());
api.moveRun(runId, null);
api.deleteFolder(folderId);
```

New folders need a unique name within this profile. Names are trimmed, compared case-insensitively and limited to 64 UTF-16 code units. Invalid names throw an error with status 422, duplicate names or conflicting tab changes 409, unknown folders and missing or trashed run IDs 404, and storage failures 507. Standalone folder edits use the active run's local undo and redo history. `subscribe()` observes changes, including edits from another tab in the profile.
