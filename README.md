# Nuzlocke Generator v2

Use Node.js 24 and npm 11. Run `npm ci` and `npm run dev`, then open [v2.nuzlocke-generator.localhost](https://v2.nuzlocke-generator.localhost).

The page starts empty. Artwork and fonts live in `src/img` and `src/assets`.

`reference/` holds credits, image records, game tables and save fixtures from commit `38026eff`. The tables preserve the old project's values, including any gaps or defaults. The Gen 3 item IDs use [Bulbapedia's GBA item index](https://bulbapedia.bulbagarden.net/wiki/List_of_items_by_index_number_(GBA)). The app does not load these files.

Build the standalone [rendering engine](docs/image-rendering.md#using-the-engine) with `npm run build:renderer`. The app page does not load it.

## Planning v2

The [save and sync proposal](docs/run-saves.md) covers offline edits, conflicts and recovery. The [IndexedDB experiment](docs/save-writes.md) measures the local write step.

Start by [proving real-time collaboration on two devices](docs/build-order.md#real-time-collaboration-proof). The [product blueprint](docs/product-blueprint.md) describes the proposed player experience. The [build order](docs/build-order.md) defines milestones and acceptance tests.

## Legal

I don't own Pokemon or any of the images except those of the app itself. All rights belong to their respective parties, including The Pokemon Company International and Nintendo. This application itself independent of copyrighted content is licensed under MIT.
