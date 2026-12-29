import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("trainer, badges, record and rules join the image, undo, sync and leave Classic untouched", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const other = await f.page();
  const size = (page, theme) => page.evaluate(async (theme) => {
    const { width, height } = await createImageBitmap(await window.nuzlocke.v1.png(theme));
    return [width, height];
  }, theme);
  const hash = (theme) => p.evaluate(async (theme) => {
    const bytes = await crypto.subtle.digest("SHA-256", await (await window.nuzlocke.v1.png(theme)).arrayBuffer());
    return Array.from(new Uint8Array(bytes)).join();
  }, theme);
  const plain = await hash();
  await p.locator("#style-tab").click();
  const box = (name) => p.locator("#image-sections").getByLabel(name);
  await box("Rules").check();
  await box("Trainer").check();
  await synced(p);
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.themes().current.sections), ["trainer", "rules"]);
  await other.waitForFunction(() => window.nuzlocke.v1.get().style?.sections?.length === 2);
  const some = await hash();
  assert.notEqual(some, plain);
  const [width, height] = await size(p);
  assert.equal(width, 1440);
  assert(height >= 1080, String(height));
  await p.locator("header #undo").click();
  assert.equal(await box("Trainer").isChecked(), false);
  assert.equal(await box("Rules").isChecked(), true);
  await p.locator("header #redo").click();
  assert.equal(await box("Trainer").isChecked(), true);

  // The image is opaque to its last row, with no sliver from a fractional height.
  assert.equal(await p.evaluate(async () => {
    const image = await createImageBitmap(await window.nuzlocke.v1.png());
    const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(5, image.height - 1, 1, 1).data[3];
  }), 255);
  // Changing the rules redraws them, and a long list makes the image taller instead of cutting it off.
  const image = p.locator("#portrait canvas, canvas[data-design]").first();
  await p.evaluate(() => window.nuzlocke.v1.command({
    action: "rules",
    rules: { enabled: ["faint"], notes: Array.from({ length: 30 }, (_, i) => `Custom rule ${i} with enough words to wrap <b>&`).join("\n") },
  }));
  await p.waitForFunction((h) => document.querySelector("canvas[data-design]").height > h + 300, height);
  assert.equal(await image.getAttribute("role"), "img");

  // Soul Link draws two teams, so these don't apply there.
  await p.evaluate(() => window.nuzlocke.v1.setTheme({ ...window.nuzlocke.v1.themes().current, layout: "Soul Link" }));
  assert.equal(await p.locator("#image-sections").isVisible(), false);
  await p.locator("#reset-style").click();
  assert.equal(await box("Rules").isChecked(), false);
  assert.equal(await hash(), plain);
});

test("boxes and the fallen are drawn in full, and follow edits to anyone in them", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const hash = () => p.evaluate(async () => {
    const bytes = await crypto.subtle.digest("SHA-256", await (await window.nuzlocke.v1.png()).arrayBuffer());
    return Array.from(new Uint8Array(bytes)).join();
  });
  // Two in the first box and one lost, whose cause needs escaping.
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ title: "Storage" });
    const add = (species, destination) => api.command({ action: "add", species, level: 9, destination }).id;
    add("Pikachu");
    add("Rattata", "0");
    const lost = add("Zubat", "0");
    api.command({ action: "box", name: "Dead", assign: lost });
    api.command({ action: "set", member: lost, field: "cause", value: "A <b> & more" });
  });
  const set = (species, field, value) => p.evaluate(([species, field, value]) => {
    const api = window.nuzlocke.v1;
    api.command({ action: "set", member: api.get().members.find((m) => m.species === species).id, field, value });
  }, [species, field, value]);
  const plain = await hash();
  await p.locator("#style-tab").click();
  const box = (name) => p.locator("#image-sections").getByLabel(name);
  await box("Boxes").check();
  await p.locator("canvas[data-design]").waitFor();
  const boxes = await hash();
  assert.notEqual(boxes, plain);
  // A level only shows in the image while the boxes do.
  await set("Rattata", "level", 16);
  const leveled = await hash();
  assert.notEqual(leveled, boxes);
  await box("Dead").check();
  assert.deepEqual(await p.evaluate(() => window.nuzlocke.v1.themes().current.sections), ["boxes", "fallen"]);
  const both = await hash();
  assert.notEqual(both, leveled);
  await set("Zubat", "cause", "Something else");
  assert.notEqual(await hash(), both);
  // Hundreds at once still draw at full size. Browsers refuse to decode that many together.
  await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    const species = (await api.catalog()).species.map((s) => s.value ?? s.name ?? s).slice(150, 450);
    for (const name of species) api.command({ action: "add", species: name, level: 5, destination: "0" });
  });
  const crowded = await hash();
  await box("Boxes").uncheck();
  await box("Boxes").check();
  assert.equal(await hash(), crowded);
  await box("Boxes").uncheck();
  await box("Dead").uncheck();
});

test("custom result CSS follows the gender of a boxed Pokémon", async (t) => {
  const p = await (await fixture(t)).page();
  await p.evaluate(() => {
    const api = window.nuzlocke.v1;
    api.create({ title: "Storage" });
    api.command({ action: "add", species: "Oshawott" });
    api.command({ action: "add", species: "Pidove", name: "Jackson", level: 13, destination: "0" });
  });
  for (const design of ["Classic", "League"]) {
    const render = (gender) => p.evaluate(async ([design, gender]) => {
      const api = window.nuzlocke.v1;
      const member = api.get().members.find((m) => m.species === "Pidove").id;
      if (gender !== null) api.command({ action: "set", member, field: "gender", value: gender });
      const theme = api.themes().presets.find((t) => t.design === design);
      const css = '.stored-pokemon[data-gender="Female"] b::after { content: " ♀" }' +
        '.stored-pokemon[data-gender="Male"] b::after { content: " ♂" }';
      const png = await api.png({ ...theme, sections: ["boxes"], css });
      return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await png.arrayBuffer())));
    }, [design, gender]);
    const plain = await render(null);
    const female = await render("Female");
    const male = await render("Male");
    assert.notDeepEqual(female, plain);
    assert.notDeepEqual(male, plain);
    assert.notDeepEqual(male, female);
    assert.deepEqual(await render("Genderless"), plain);
    assert.deepEqual(await render(""), plain);
  }
});

test("boxed and fallen sprites of different sizes fill equal slots alongside their names", async (t) => {
  const p = await (await fixture(t)).page();
  const same = await p.evaluate(async () => {
    const api = window.nuzlocke.v1;
    api.create({ game: "black" });
    api.command({ action: "add", species: "Oshawott" });
    for (const species of ["Pidove", "Darumaka", "Scraggy"])
      api.command({ action: "add", species, destination: "0" });
    const dead = api.command({ action: "box", name: "Dead" }).id;
    for (const species of ["Watchog", "Roggenrola", "Herdier"])
      api.command({ action: "add", species, destination: dead });
    const theme = api.themes().presets.find((t) => t.design === "League");
    const draw = async (css) => {
      const png = await api.png({ ...theme, sections: ["boxes", "fallen"], css });
      return new Uint8Array(await png.arrayBuffer());
    };
    const actual = await draw("");
    const matches = (other) => actual.length === other.length && actual.every((v, i) => v === other[i]);
    for (const group of [".boxed", ".fallen"]) {
      const selector = group + " .bench-sprite";
      if (!matches(await draw(selector + " { width: 32px !important; height: 32px !important; object-fit: contain; }"))) return false;
      if (matches(await draw(selector + " { visibility: hidden; }"))) return false;
    }
    return true;
  });
  assert.ok(same);
});
