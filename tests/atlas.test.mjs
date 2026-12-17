import assert from "node:assert/strict";
import { test } from "node:test";
import { pack, samePixels } from "../src/renderer/atlas.ts";

test("page breaks and oversized layers preserve the painter order", () => {
  const layers = [
    [5, 4],
    [5, 1],
    [4, 6],
    [8, 5],
    [11, 20],
    [3, 3],
  ].map(([width, height]) => ({ width, height }));
  const pages = pack(layers, 10);
  assert.deepEqual(
    pages.map((p) => p.slots.map((s) => s.index)),
    [[0, 1, 2], [3], [4], [5]],
  );
  for (const page of pages) {
    for (const [i, s] of page.slots.entries()) {
      assert.ok(s.x + s.width <= page.width && s.y + s.height <= page.height);
      for (const t of page.slots.slice(i + 1))
        assert.ok(s.x + s.width <= t.x || s.y + s.height <= t.y);
    }
  }
});
test("translation reuses pixels but changes to the underlying asset or font invalidate them", () => {
  const image = { kind: "image", asset: "a", x: 0, width: 22, height: 33 };
  const a = { images: { a: "one" } },
    b = { images: { a: "two" } };
  assert.ok(samePixels({ ...image, x: 42 }, image, a, a, false));
  assert.ok(!samePixels(image, image, a, b, false));
  assert.ok(!samePixels({ ...image, sampling: "pixel" }, image, a, a, false));
  const text = { kind: "text", text: "x", font: "24px sans-serif" };
  assert.ok(!samePixels(text, text, a, a, true));
  assert.ok(!samePixels({ ...text, text: "z" }, text, a, a, false));
});
