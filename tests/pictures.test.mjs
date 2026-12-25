import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkpointsFor } from "../src/checkpoints.ts";
import { createRun } from "../src/library.ts";
import { maxPicture, pictureFor, pictureName, readPictures, validPicture, writePictures } from "../src/pictures.ts";
import { decodeSave, encodeSave } from "../src/save.ts";
import { validTrainerField } from "../src/trainer.ts";
import { readV1 } from "../src/v1-save.ts";
import { writeV1 } from "../src/v1-write.ts";

const bytes = readFileSync(new URL("../src/img/checkpoints/boulder-badge.png", import.meta.url));
const uri = (data, type = "png") => `data:image/${type};base64,` + Buffer.from(data).toString("base64");
const png = uri(bytes);
const make = (trainer) => createRun({ action: "create", id: crypto.randomUUID(), title: "Art", game: "firered", trainer });

test("only small PNG and WebP images are pictures", () => {
  assert(validPicture(png));
  // Lossy, lossless and extended WebP, 1 × 1 and 96 × 40.
  assert(validPicture("data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA"));
  const webp = (kind, body) => uri(Buffer.concat([Buffer.from("RIFF\0\0\0\0WEBP" + kind + "\0\0\0\0"), Buffer.from(body), Buffer.alloc(20)]), "webp");
  const lossless = (w, h) => { const b = Buffer.alloc(5); b[0] = 0x2f; b.writeUInt32LE((w - 1) | ((h - 1) << 14), 1); return webp("VP8L", b); };
  const extended = (w, h) => { const b = Buffer.alloc(10); b.writeUIntLE(w - 1, 4, 3); b.writeUIntLE(h - 1, 7, 3); return webp("VP8X", b); };
  for (const kind of [lossless, extended]) {
    assert(validPicture(kind(96, 40)), kind.name);
    assert(!validPicture(kind(96, 9000)), kind.name);
  }
  const huge = Buffer.from(bytes);
  huge.writeUInt32BE(40000, 16);
  const bad = [uri(huge), png.replace("png", "webp"), png.replace("png", "svg+xml"), uri(Buffer.concat([bytes, Buffer.alloc(maxPicture)])), png + '"', uri("tiny"), "https://example.com/a.png", ""];
  for (const src of bad) assert(!validPicture(src), src.slice(0, 40));
});
test("a run's pictures need plain names used once, and are saved with it", () => {
  const field = (value) => validTrainerField("pictures", value);
  assert(field("") && field("gary | " + png) && field(`gary | ${png}\nrival-2 | ${png}`));
  for (const value of [png, "Gary | " + png, "a/b | " + png, `gary | ${png}\ngary | ${png}`, `gary | ${png}\n`, "gary | x"]) assert(!field(value), value.slice(0, 20));
  assert.deepEqual(["Gary Oak!", "***", "Élite", "gary"].map((name) => pictureName(name, [{ id: "gary", src: png }])), ["gary-oak", "image", "elite", "gary-2"]);
  const run = make({ pictures: writePictures([{ id: "gary", src: png }]), checkpoints: "[ ] Beat Gary | own/gary" });
  assert.deepEqual(decodeSave(encodeSave(run)).trainer, run.trainer);
  assert.equal(pictureFor(checkpointsFor(run).at(-1).icon, run.trainer), png);
  assert.equal(pictureFor("own/gone", run.trainer), undefined);
});
test("pictures go to v1 and come back, and a missing one is a ribbon", () => {
  const run = make({ pictures: "gary | " + png, checkpoints: "[ ] Beat Gary | own/gary\n[ ] Again | own/gary\n[ ] Lost | own/gone" });
  const state = JSON.parse(writeV1(run).text);
  assert.deepEqual(state.checkpoints.slice(-3).map((c) => c.image), [png, png, "champion-ribbon"]);
  const got = createRun(readV1(JSON.stringify(state)).runs[0].change);
  assert.deepEqual(readPictures(got.trainer), [{ id: "beat-gary", src: png }]);
  assert.equal(got.trainer.checkpoints, "[ ] Beat Gary | own/beat-gary\n[ ] Again | own/beat-gary\n[ ] Lost | champion-ribbon");
});
