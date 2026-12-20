import test from "node:test";
import assert from "node:assert/strict";
import { games } from "../src/games.ts";
import { relativeLuminance, contrastRatio, controlColors, mix, fromHSV, toHSV, spriteColors } from "../src/utils/color.ts";

test("sRGB contrast uses linear channels and rejects ambiguous or transparent colors", () => {
  assert.equal(relativeLuminance("#ff0000"), 0.2126);
  assert.equal(contrastRatio("#FFFFFF", "#000000"), 21);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
  assert.ok(Math.abs(contrastRatio("#777777", "#ffffff") - 4.478) < 0.001);
  assert.equal(mix("#000000", "#ffffff", 0.5), "#808080");
  assert.throws(() => mix("#000000", "#ffffff", 2), RangeError);
  for (const bad of ["#fff", "#ff000080", "red", "#nope00"]) {
    assert.throws(() => relativeLuminance(bad), TypeError);
  }
});

test("all games and grayscale thresholds keep readable labels at rest and on hover", () => {
  const grays = Array.from({ length: 256 }, (_, i) => "#" + i.toString(16).padStart(2, "0").repeat(3));
  for (const color of [...Object.values(games).map((game) => game.color), ...grays]) {
    const { fill, ink, hover } = controlColors(color);
    assert.equal(fill, color);
    assert.notEqual(fill, hover);
    assert.ok(contrastRatio(fill, ink) >= 4.5, color);
    assert.ok(contrastRatio(hover, ink) >= 4.5, color);
  }
});

test("manual color editing preserves exact hex values and hue on grayscale", () => {
  for (const hex of ["#000000", "#ff0000", "#00ff00", "#0000ff", "#ababab", "#f0c163",
    ...Object.values(games).map(game => game.color)]) {
    assert.equal(fromHSV(toHSV(hex)), hex.toLowerCase());
  }
  assert.equal(toHSV("#ffffff", 237).h, 237);
});

test("sprite palettes select distinct opaque pixels and order them by brightness", () => {
  const pixels = new Uint8ClampedArray([
    255, 0, 255, 0, 0, 0, 0, 255, 255, 215, 0, 255, 255, 255, 255, 255,
    255, 215, 0, 255, 254, 214, 0, 255, 255, 0, 0, 50,
  ]);
  assert.deepEqual(spriteColors(pixels), ["#000000", "#ffd700", "#ffffff"]);
  assert.deepEqual(spriteColors(new Uint8ClampedArray(4)), []);
});
