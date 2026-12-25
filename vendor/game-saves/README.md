# Game save parsers

One module built from `src/parsers` in the [original Nuzlocke Generator](https://github.com/emzinnia/nuzlocke-generator) at commit `4b8de123`. It reads saves from Red to White 2, and includes the MIT-licensed [buffer](https://github.com/feross/buffer) package.

Don't edit `index.mjs`. `src/game-save.ts` corrects what the parsers get wrong. To rebuild, run this with a checkout of the original that has its packages installed:

```sh
node tools/bundle-saves.mjs <checkout>
```
