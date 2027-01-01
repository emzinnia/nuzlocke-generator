# Game save parsers

One module built from `src/parsers` in the [original Nuzlocke Generator](https://github.com/emzinnia/nuzlocke-generator) at commit `4b8de123`. It reads saves from Red to White 2, and includes the MIT-licensed [buffer](https://github.com/feross/buffer) package.

Don't edit `index.mjs`. The bundle exposes the selected party save offset as `activeBase` for generations III–V so `src/game-save.ts` can read the matching map and badges. `dsPartyMember` uses the same Gen IV/V decoders and checksum checks for one occupied party slot in melonDS. To rebuild, run this with a checkout of the original at the revision above that has its packages installed.

```sh
node tools/bundle-saves.mjs <checkout>
```
