# Portable Nuzlocke files

The beta writes **NZLK schema 20** for a game file with a Pokédex, **schema 19** for a pinned route, **schema 18** for explicit wipes or a party recorded on a loss or extra battle, **schema 17** for nonstandard party sizes or past lineups and losses over six, **schema 16** for runs with recorded winning teams, **schema 15** for runs with a level cap, stats of their own, added or hidden areas, checkpoints or reworded rules, **schema 14** for strict runs beyond Red, **schema 13** for other guided runs beyond Red, **schema 12** for strict Red runs, **schema 11** for trainer data, **schema 10** for styled boxes, **schema 9** for unchecked custom rules, **schema 8** for ruleset packages, **schema 7** for custom games or edited rules without packages, **schema 6** for member details, longer nicknames or levels above 100, **schema 5** for runs with death causes, **schema 4** for other guided Red runs and **schema 3** for other runs with boxes in `.nuz` files. App versions and file versions are independent. Keep the schema 1 reader and its fixed byte fixture when adding later versions. Dispatch on the header before parsing a payload, migrate older versions into the current model in memory, and reject unknown versions or flags. Never overwrite the source file.

The snapshot contains a title, a game version, named boxes, members in roster order, up to 12 recent edits and an optional guided journal. It omits collaboration metadata, such as server revisions, pending edit IDs, deletion state and field versions. Timeline entries retain their identifiers. Multiple members may share a species. A member ID identifies a specific Pokémon.

Schema 20 stores a schema 2 game file with a validated `dex` and optional Strict mode. Schema 19 requires a schema 1 game file without a Pokédex. Both use schema 18’s binary layout, including the 16-bit location even for parties of six. Each requires a [community definition](game-definitions.md) in `customGame.definition`. Its base matches `game`, its name matches `customGame.name` and the base generation matches `customGame.gen`. The reader checks the full object. A simple custom game with only a name and generation continues to use the earliest compatible format.

Schema 18 keeps schema 17’s binary layout. A loss may include `wipe: true` to distinguish a confirmed wipe from another loss. A loss or an extra battle may include the same `team` list as a guided win. These additions select schema 18 only when present. Editing or re-exporting a run without them still selects its earliest compatible schema.

Schema 17 uses three bytes per member. The level is followed by a 16-bit location. The first box is 0, slots 1–30 are for the party, and box indices 1–249 use locations 31–279. The JSON extension stores an optional integer `partySize` (1–30, default 6). Current positions must fit the limit. Past teams and loss lists can keep up to 30 Pokémon after the limit changes. When the limit returns to six with no large teams or losses in the journal, the app writes the earlier compatible schema again.

Schema 16 keeps the same binary layout as schema 15. A journal win may include a `team` array in party order with one to six distinct members. Each stores the member ID as `member`, the original `species`, and optionally `form`, `gender` and `shiny`. Runs without these snapshots use the earliest compatible version.

## Byte layout

All integers are unsigned and little-endian. Text is strict UTF-8. The maximum file size is 4 MiB.

| Offset | Size | Value |
| --- | --- | --- |
| 0 | 4 | ASCII NZLK |
| 4 | 2 | Schema version, 1 through 20 |
| 6 | 2 | Reserved, must be zero |
| 8 | 4 | Total byte length including header |
| 12 | 4 | CRC-32 (IEEE) of bytes 16 through EOF |
| 16 | 2 | Member count, up to 8,192, plus packed-ID bit |
| 18 | 2 | Activity count, up to 12, plus packed-ID bit |
| 20 | 1 in schemas 3–20 | Box count (1–250) |
| 20 in schemas 1–2, 21 in schemas 3–16 | 2 per member | Level (1–100, or 1–255 from schema 6) then location (0 for first box, 1–6 for party order, 7–255 for additional boxes) |
| 21 in schemas 17–20 | 3 per member | Level (1–255), then a 16-bit location as above |

Bit 15 in each count independently marks a packed column of IDs. These columns follow the numeric records, first members then activity. A packed column holds 16 bytes per canonical lowercase UUID in displayed hex order. Other IDs remain text. The remaining bytes are NUL-separated fields with no terminator. They contain the title, the game ID from schema 2 onward, the box table from schema 3 onward, then each member’s optional text ID, species and nickname, then each activity’s optional text ID and description. Schemas 4 and 5 end with the journal field. Empty fields and control characters are invalid. The checksum detects accidental damage and provides no authentication.

Schemas 3–20 store each box as two text fields, ID and name, in display order. The first ID is `0`, followed by unique lowercase UUIDs. A box name occupies up to 32 UTF-16 code units. Through schema 16 the second box has location 7, the third 8 and so on. References outside the table are invalid. A rename keeps the ID. Empty boxes survive round trips. Older files open with one default box named Box 1.

Schema 2 uses the stable lowercase ID from [the game catalog](../src/games.ts), such as `red` or `black-2`. Unknown games are rejected before creating a run. Schema 1 files omit the game field. They still round-trip with the original codec layout and open as Red in the editor.

## Schema 1 decode performance

In three Chromium 143.0.7499.4 runs, decoding 546 members took **0.125 ms** at the median, down from 0.200 ms (37.5% less time). The bytes stayed identical. The decoder expands packed UUIDs into ASCII in one pass, skips redundant text checks for those UUIDs, and uses a slicing-by-8 CRC-32 with 8 KiB of lookup tables. It still verifies the checksum, member ID uniqueness, party assignments and text fields.

Each cell shows the median and p95 in milliseconds, summarized by taking the median of each statistic across the three runs. The benchmark rotates the baseline and current implementation in the same browser against identical fixtures, verifies byte equality, and checks decoded values before timing. These are warm in-memory decode times. The earlier measurements below came from a separate session, so use the paired results here to compare versions.

| Members | NZLK before | NZLK after | JSON | Tuple JSON |
| ---: | ---: | ---: | ---: | ---: |
| 6 | 0.0057 / 0.0067 | 0.003 / 0.004 | 0.0037 / 0.004 | 0.0033 / 0.0047 |
| 100 | 0.0444 / 0.0556 | 0.0222 / 0.0333 | 0.0278 / 0.0333 | 0.0278 / 0.0333 |
| 546 | 0.2 / 0.225 | 0.125 / 0.175 | 0.15 / 0.2 | 0.15 / 0.2 |
| 1000 | 0.3667 / 0.5333 | 0.2333 / 0.3 | 0.3 / 0.3667 | 0.2667 / 0.3667 |

To reproduce the paired comparison from the repository root with a trusted local checkout, run the following commands.

```sh
baseline=$(mktemp)
git show d9a0455f:src/save.ts > "$baseline"
for trial in 1 2 3; do node tests/save-format.mjs "$baseline"; done
unlink "$baseline"
```

## Original browser benchmark

Run `node tests/save-format.mjs` under Node 24 with Playwright Chromium. This run used Chromium 143.0.7499.4. The test compares equivalent snapshots after validation and checks round trips before timing. JSON stores field names, tuples use positional JSON arrays, and NZLK includes a checksum. Both gzip cases include browser stream creation, compression or decompression and conversion to bytes. The other three include UTF-8 conversion. All formats use the same field validator.

Columns show median and p95 milliseconds per operation from 31 rotating timed batches after five warmups. Each uncompressed batch runs max(3, ceil(1800 / members)) operations. Each gzip batch runs once. These are batch averages subject to timer resolution and machine load.

| Members | Format | Bytes | Encode median / p95 | Decode median / p95 |
| ---: | --- | ---: | ---: | ---: |
| 6 | JSON | 1332 | 0.0047 / 0.005 | 0.005 / 0.0057 |
| 6 | Tuples | 1072 | 0.0047 / 0.0053 | 0.0043 / 0.0057 |
| 6 | NZLK | 553 | 0.008 / 0.0097 | 0.0077 / 0.009 |
| 6 | JSON.gz | 587 | 0.6 / 0.9 | 0.3 / 0.5 |
| 6 | NZLK.gz | 409 | 0.3 / 0.5 | 0.3 / 0.6 |
| 100 | JSON | 11112 | 0.0444 / 0.05 | 0.0389 / 0.0444 |
| 100 | Tuples | 7374 | 0.0389 / 0.0444 | 0.0389 / 0.0556 |
| 100 | NZLK | 3724 | 0.0556 / 0.0722 | 0.0556 / 0.0667 |
| 100 | JSON.gz | 3389 | 0.7 / 1.2 | 0.4 / 0.5 |
| 100 | NZLK.gz | 2479 | 0.5 / 0.7 | 0.3 / 0.4 |
| 546 | JSON | 57160 | 0.225 / 0.25 | 0.225 / 0.25 |
| 546 | Tuples | 36920 | 0.175 / 0.2 | 0.2 / 0.3 |
| 546 | NZLK | 19039 | 0.325 / 0.4 | 0.275 / 0.4 |
| 546 | JSON.gz | 15117 | 1.6 / 1.8 | 0.7 / 0.9 |
| 546 | NZLK.gz | 11148 | 1 / 1.2 | 0.7 / 0.8 |
| 1000 | JSON | 104040 | 0.4 / 0.4333 | 0.4 / 0.5 |
| 1000 | Tuples | 67002 | 0.3333 / 0.3667 | 0.3667 / 0.4333 |
| 1000 | NZLK | 34624 | 0.6333 / 0.7 | 0.5333 / 0.6333 |
| 1000 | JSON.gz | 26799 | 2.6 / 4.8 | 1.1 / 1.4 |
| 1000 | NZLK.gz | 19083 | 1.6 / 2 | 1 / 1.1 |

The six-member fixture uses the Red team template. The larger synthetic rosters repeat those species with deterministic UUIDs, varying levels, mixed Latin and Japanese names and six occupied party slots. Every fixture has 12 synthetic timeline entries. Compression ratios depend on repetition. This measures whole-file serialization in memory. It excludes filesystem latency, database writes, sync, rendering and fields added later such as move sets.

At 546 members NZLK saves 67% over JSON and 48% over tuple JSON. Tuple JSON encoded fastest at that size. Gzipped NZLK gave the smallest file, with higher stream overhead. Use plain NZLK for a compact, checksummed snapshot and keep live edits incremental. The editor accepts up to 8,192 Pokémon including custom species and multiple catches of the same species.

## Schema 4 • Red journey

Version 4 introduced the guided journal. The schema 3 layout is followed by one additional NUL-separated UTF-8 field containing a JSON array of up to 2,048 journey events, covered by the same CRC. The journal retains the original catch species, level and method, battles, losses, notes and fallen member IDs across copies and imports. The catch event ID is the roster identity. Badges and the rival team are derived from events. Runs without a journal still encode as versions 1–3.

The offline guide uses [Red wild encounter tables](https://github.com/pret/pokered/tree/1982c0c7c5fee5ce28c6e3406cca1f4dc6b2b9c7/data/wild) and [trainer parties](https://github.com/pret/pokered/blob/1982c0c7c5fee5ce28c6e3406cca1f4dc6b2b9c7/data/trainers/parties.asm). It combines floors by named location, deduplicates levels within each encounter method and selects Red entries where Red and Blue differ. The three rival team variants correspond to choosing Charmander, Squirtle or Bulbasaur, in that order. Suggested caps use the highest level on each boss team. The guide also lists selected gifts and fixed encounters.

## Schema 5 • Causes of death

The byte layout matches version 4. A battle can carry an optional `causes` object keyed by the IDs in its `deaths` list. Values are trimmed single-line strings of up to 120 UTF-16 code units. An omitted key means no cause was entered. Recording a cause for a manually boxed Pokémon creates a standalone `death` event with step `Dead` and one member ID. Corrections apply to the most recent death of that member and leave previous battles intact. Files without these extensions retain the earlier schema.

## Schema 6 • Pokémon details

The final UTF-8 field is a JSON object with a required `details` array and optional `journal` (same events as schema 5). Each array entry is a pair of zero-based roster index and field map. Indices must be unique and in bounds. The map uses the keys in `src/profile.ts`. Flags use `"1"` when set. Clearing a field removes its key. Values are trimmed strings of up to 120 UTF-16 code units or 2,000 for multiline notes, milestones and custom fields. Nicknames can span 32 units. Each change, including clearing a value, advances only that field’s sync version. Versions stay out of the file.

The editor accepts custom species names up to 32 units. Suggested values and encounter history do not restrict editable fields. A run with no details, standard levels and short names still uses its previous layout.

## Schema 7 • Custom games and rules

The game ID still identifies the base game. The schema 6 JSON field additionally includes at least one of `customGame` and `rules`. A custom game stores a name (1–48 UTF-16 code units) and a roster generation (`gen`, 1–9). Rules store unique `enabled` keys from `ruleLabels` and up to 2,000 UTF-16 code units of free-form `notes`. No sync versions are exported. Unconfigured runs continue to use their earlier schemas.

## Schema 8 • Ruleset packages

Schema 8 adds a required `rules.preset` object to the schema 7 payload. It stores the package name and the selected package-specific `clauses` as unique zero-based indices in `data/nuzlocke/rulesets.json`. Keep existing names and rule indices stable when extending this catalog. Shared switches stay in `enabled`, and free-form notes remain independent. Classic runs without a package keep their earlier format.

## Schema 9 • Custom checklists

Each nonblank line of rules.notes is a rule, checked by default in all versions. Schema 9 adds a nonempty array of unique zero-based indices in rules.unchecked, counting only nonblank lines. The package is optional. Rechecking all custom rules restores the earlier format.

## Schema 10 • Box styles

The JSON extension includes boxStyles in box order, with one entry per box. Unstyled entries are null. At least one box must specify a background (a wallpaper key or HTTP(S) image URL) and inheritFrom (Team, Boxed, Dead or Champs). Rules and custom games are optional. Files without styled boxes use the earliest applicable schema.

## Schema 11 • Trainer and game details

The JSON extension requires a nonempty `trainer` object. Each value is a trimmed string. `name` and `title` allow 64 UTF-16 code units each. `id`, `money`, `time`, `totalTime` and `expShareStatus` allow 32 each. `image` accepts a bundled portrait name or an HTTP(S) URL up to 2048 units. Only `notes` allows line breaks (LF), up to 2000 units including breaks. Omit empty fields and sync versions. Box styles, rules, custom games, journal entries and Pokémon details remain independent. Clearing the final trainer field restores the earlier encoding for that run.

## Schema 12 • Strict mode

The JSON extension requires `strict: true`, game ID `red` and no custom game. Trainer, rules and box styles remain optional. The member layout is unchanged. Earlier free-form values survive round trips even when the strict editor hides them. Turning strict mode off restores the oldest applicable encoding. Schemas 1–11 open with strict mode off.

## Schema 13 • Guided journeys for every game

The payload matches schema 12, except that `strict` is optional. It is used when the journal holds at least one entry that Red’s guide could not produce, such as a catch on Route 29. Readers before schema 13 check entries against Red alone and would reject the file as damaged, so the new number makes them report an unsupported version instead. Journals that fit Red keep their earlier schema.

A saved entry is checked for its shape: known kinds and fields, a step of up to 100 characters, a valid species, level and method, and member IDs from the roster. Whether it fits its game is only checked when the entry is logged. Corrections to the encounter tables therefore never make an existing file unreadable.

## Schema 14 • Strict mode for every game

The payload matches schema 13, with `strict: true` and a game ID other than `red`. The journal can hold entries from any game. Strict Red runs keep schema 12, or 13 when their journal needs it. Values the strict editor hides or would reject still survive round trips.
