import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";

test("Stream reuses image themes, isolates the audience and holds across restart", async (t) => {
  const f = await fixture(t);
  const p = await f.page();
  const api = async (method, ...args) =>
    p.evaluate(([name, args]) => window.nuzlocke.v1[name](...args), [method, args]);
  const edit = async (input) => {
    await api("command", input);
    await synced(p);
  };
  await api("setTheme", { ...(await api("themes")).current, art: "Sprites" });
  await api("saveTheme", "My style");
  await edit({ action: "set", member: "pidgey", field: "name", value: "Secret" });
  await edit({ action: "set", member: "pidgey", field: "notes", value: "Private" });
  await p.click("#menu-button");
  await p.click("#open-stream");
  await p.waitForSelector("#stream-copy:enabled");
  assert.equal(await p.inputValue("#stream [name=art]"), "Sprites");
  assert.deepEqual(await p.locator("#stream [name=base] option").allTextContents(), [
    "Image theme", "Classic", "Generations", "League", "Journey", "My style",
  ]);
  assert.equal(await p.isChecked("#stream [name=names]"), false);
  await p.check("#stream [name=levels]");
  await p.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await p.click("#stream-copy");
  await p.getByText("OBS URL copied.").waitFor();
  const url = await p.evaluate(() => navigator.clipboard.readText());
  assert.equal(url, (await api("stream")).url);
  const viewer = await p
    .context()
    .browser()
    .newPage({ viewport: { width: 1280, height: 180 } });
  viewer.setDefaultTimeout(9000);
  const received = [];
  viewer.on("websocket", (ws) =>
    ws.on("framereceived", ({ payload }) => {
      if (payload !== "ping") received.push(JSON.parse(payload).image);
    }),
  );
  await viewer.goto(url);
  const wait = (predicate) =>
    new Promise((resolve, reject) => {
      const end = Date.now() + 9000;
      function poll() {
        if (predicate(received.at(-1))) return resolve();
        if (Date.now() > end) return reject(Error("Timed out waiting for source frame"));
        setTimeout(poll, 25);
      }
      poll();
    });
  await wait((image) => image === null);
  await p.click("#stream-test");
  await viewer.waitForSelector("img");
  await wait((image) => image?.includes("Lv. 3"));
  assert.ok(!received.at(-1).includes("Secret"));
  await p.click("#draft");
  await p.click("#stream-live");
  await p.waitForFunction(() => document.querySelector("#stream-badge").textContent === "Live");
  await edit({ action: "set", member: "pidgey", field: "level", value: 18 });
  await wait((image) => image?.includes("Lv. 18"));
  const before = received.at(-1);
  await edit({ action: "evolve", member: "pidgey" });
  await wait((image) => image && image !== before);
  assert.ok(received.every((image) => !image || !/Secret|Private|revision|pidgey/.test(image)));
  await p.check("#stream [name=names]");
  assert.ok(!(await api("stream", true)).image.includes("Secret"));
  await p.click("#stream-live");
  await wait((image) => image?.includes("Secret"));
  const held = received.at(-1);
  assert.equal(held, await api("streamPreview", (await api("stream")).config));
  await p.click("#stream-hold");
  await p.waitForFunction(() => document.querySelector("#stream-badge").textContent === "Held");
  await edit({ action: "set", member: "pidgey", field: "level", value: 19 });
  await viewer.reload();
  await viewer.waitForSelector("img");
  assert.equal(received.at(-1), held);
  await f.stop();
  await f.start();
  await synced(p);
  await p.waitForFunction(
    () =>
      document.querySelector("#stream-live").textContent === "Resume" &&
      !document.querySelector("#stream-live").disabled,
  );
  assert.equal((await api("stream", true)).image, held);
  await p.click("#stream-live");
  await wait((image) => image?.includes("Lv. 19"));
  await p.click("#draft");
  await p.selectOption("#stream [name=layout]", "side");
  await p.selectOption("#stream [name=base]", { label: "Classic" });
  await p.click("#stream-live");
  await wait((image) => image?.includes('width="720"'));
  assert.equal((await api("themes")).current.art, "Sprites");
  assert.equal((await api("stream")).config.theme.art, "Portraits");
  assert.equal((await api("stream")).url, url);
  await p.click("#stream-hide");
  await viewer.locator("img").waitFor({ state: "detached" });
  await p.click("#stream-close");
  await api("controlStream", {
    action: "resume",
    version: (await api("stream")).version,
    revision: (await api("get")).revision,
  });
  await wait((image) => image?.includes("Secret"));
  await api("create", { title: "Other" });
  await synced(p);
  await viewer.reload();
  await viewer.waitForSelector("img");
  assert.ok(received.at(-1).includes("Secret"));
  assert.equal((await api("stream")).url, null);
  await api("open", "red");
  const rotated = await api("controlStream", {
    action: "rotate",
    version: (await api("stream")).version,
  });
  assert.notEqual(rotated.url, url);
  await viewer.locator("img").waitFor({ state: "detached" });
  await p.context().setOffline(true);
  assert.ok((await api("streamPreview", await api("streamConfig"))).includes("data:image/png"));
  await viewer.close();
});

test("OBS only receives a delayed public frame, holds it through edits and clears pending frames", async (t) => {
  const p = await (await fixture(t)).page();
  const { url } = await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    const config = { ...a.streamConfig(), badges: true, cap: true, deaths: true, levels: true, alerts: true, delay: 1 };
    config.theme.art = "Sprites";
    return a.controlStream({ version: 0, action: "live", revision: a.get().revision, config });
  });
  const viewer = await p.context().browser().newPage();
  const seen = [];
  viewer.on("websocket", (ws) => ws.on("framereceived", ({ payload }) => {
    if (payload !== "ping") seen.push(JSON.parse(payload).image);
  }));
  await viewer.goto(url);
  await viewer.waitForSelector("img", { timeout: 8000 });
  const first = seen.at(-1);
  assert.match(first, /Deaths/);
  assert.equal(first, await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    return a.streamPreview((await a.stream()).config);
  }));
  await p.evaluate(() => window.nuzlocke.v1.command({ action: "set", member: "pidgey", field: "level", value: 25 }));
  await synced(p);
  await p.evaluate(() => window.nuzlocke.v1.controlStream({ action: "hold", version: 1 }));
  assert.equal((await p.evaluate(async () => (await window.nuzlocke.v1.stream(true)).image)), first);
  await p.evaluate(async () => {
    const a = window.nuzlocke.v1;
    await a.controlStream({ action: "resume", version: 2, revision: a.get().revision });
    await a.controlStream({ action: "hide", version: 3 });
  });
  await viewer.locator("img").waitFor({ state: "detached" });
  await new Promise((resolve) => setTimeout(resolve, 1150));
  assert.equal(seen.at(-1), null);
  assert.ok(seen.every((image) => image === null || image === first));
  await viewer.close();
});
