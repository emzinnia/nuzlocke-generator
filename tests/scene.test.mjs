import { test } from "node:test";
import assert from "node:assert/strict";
import { snapshot } from "../src/renderer/scene.ts";
const base = "https://example.org/run/";
const bounds = { width: 10, height: 14, x: 0, y: 0 };
const tile = { ...bounds, id: "one", kind: "image", asset: "icon", crop: { ...bounds } };
const scene = {
  width: 100,
  height: 100,
  revision: 1,
  layers: [tile],
  images: { icon: "./one.png", private: "hidden.png" },
};
test("a frozen request keeps its own crop, revision and resolved assets", () => {
  const input = structuredClone(scene);
  const result = snapshot(input, base);
  input.layers[0].crop.x = 50;
  input.images.icon = "changed";
  input.revision++;
  assert.deepEqual(result.layers[0], tile);
  assert.equal(result.revision, 1);
  assert.deepEqual({ ...result.images }, { icon: base + "one.png" });
});
test("invalid scenes fail before allocating graphics resources", () => {
  for (const patch of [
    { revision: -1 },
    { width: 0 },
    { height: Infinity },
    { layers: [tile, tile] },
    { images: {} },
    { layers: [{ ...tile, opacity: 2 }] },
    { layers: [{ ...tile, x: NaN }] },
  ]) {
    assert.throws(() => snapshot({ ...scene, ...patch }, base));
  }
  assert.throws(() => snapshot(scene, base, 0));
});
