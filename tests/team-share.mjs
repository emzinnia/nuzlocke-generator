import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { rename, named } from "./team-helpers.mjs";

// Copy a link from the Share dialog, as the person would, through a stub clipboard.
async function share(owner, role) {
  await owner.evaluate(() => {
    if (window.copied !== undefined) return;
    window.copied = "";
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async (text) => { window.copied = text; } },
    });
  });
  await owner.locator("#share-button").click();
  const button = owner.locator(role === "editor" ? "#share-edit" : "#share-view");
  await button.click();
  await button.getByText("Copied", { exact: true }).waitFor();
  const link = await owner.evaluate(() => window.copied);
  assert.equal(await owner.locator(role === "editor" ? "#share-edit-url" : "#share-view-url").inputValue(), link);
  await owner.locator("#share-close").click();
  return link;
}
async function join(owner, link) {
  const context = await owner.context().browser().newContext();
  const guest = await context.newPage();
  guest.setDefaultTimeout(6000);
  await guest.goto(link);
  return guest;
}
const presence = (p, text) =>
  p.waitForFunction((text) => document.querySelector("#presence").ariaLabel.includes(text), text);
// Someone else's pointer, labeled with their name, shown on this page.
const cursor = (p, name) =>
  p.waitForFunction(
    (name) => [...document.querySelectorAll("#cursors .cursor")].some((c) => !c.hidden && c.textContent === name),
    name,
  );
async function hover(p, selector) {
  const box = await p.locator(selector).boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
}

test("an owner shares one run, guests edit or watch it live, and revoking ends access", async (t) => {
  const f = await fixture(t);
  const owner = await f.page();

  // You pick how you appear to others.
  await owner.locator("#presence").click();
  await owner.locator("#me-name").fill("Ash");
  await owner.locator("#me-name").press("Enter");
  // Pick from a searchable grid, like an emoji picker.
  await owner.locator("#me-pick").click();
  await owner.locator("#me-search").fill("pika");
  await owner.locator("#me-grid").getByRole("option", { name: "Pikachu", exact: true }).click();
  assert.equal(await owner.locator("#me-picker").isHidden(), true);
  // The keyboard works too: search, then Enter picks the first match.
  await owner.locator("#me-pick").click();
  await owner.locator("#me-search").fill("#25");
  await owner.locator("#me-search").press("Enter");
  await owner.locator("#me-pick").click();
  await owner.locator("#me-shiny").click();
  assert.equal(await owner.locator("#me-shiny").getAttribute("aria-pressed"), "true");
  // Only rows in view exist, however many Pokémon there are.
  await owner.locator("#me-search").fill("");
  assert.ok((await owner.locator("#me-grid [role=option]").count()) < 120);
  await owner.locator("#me-search").fill("zzzz");
  await owner.locator("#me-none").waitFor();
  await owner.keyboard.press("Escape");
  await owner.keyboard.press("Escape");
  assert.deepEqual(await owner.evaluate(() => window.nuzlocke.v1.identity()), {
    name: "Ash",
    icon: "Pikachu",
    shiny: true,
  });

  const editorLink = await share(owner, "editor");
  assert.match(editorLink, /\/#share=[\w-]{32}$/);
  // Copying again gives the same link instead of another one.
  assert.equal(await share(owner, "editor"), editorLink);
  const editor = await join(owner, editorLink);
  await synced(editor);
  await editor.locator("canvas").waitFor();
  assert.equal(await editor.locator("body").getAttribute("data-guest"), "editor");
  // Guests get no owner tools.
  for (const id of ["#share-button", "#open-stream", "#browse", "#new-run", "#open-backups"])
    assert.equal(await editor.locator(id).isVisible(), false, id);
  assert.deepEqual(await editor.evaluate(async () => {
    const api = window.nuzlocke.v1;
    return Promise.all([api.gameSaveBackups(), api.readGameSaveBackup("private"),
      api.deleteGameSaveBackup("private"), api.backupGameSave(Uint8Array.of(1), "private.sav")]
      .map(job => job.then(() => 200, error => error.status)));
  }), [403, 403, 403, 403]);
  // A guest names themself; nobody names them for it.
  await editor.evaluate(() => window.nuzlocke.v1.identity({ name: "Sam", icon: "eevee", shiny: false }));

  // Both sides see who is here.
  await presence(owner, "Sam (editor)");
  await presence(editor, "You (editor)");
  await presence(editor, "Ash");
  await owner.locator("#count").getByText("2").waitFor();
  await owner.locator("#presence").click();
  await owner.locator("#people-list").getByText("Sam", { exact: true }).waitFor();
  const sam = (await owner.evaluate(() => window.nuzlocke.v1.sync().people)).find((p) => p.name === "Sam");
  assert.equal(sam.icon, "Eevee");
  const mine = await editor.waitForFunction(() => document.querySelector("#me-icon").src.startsWith("data:")).then(() => editor.locator("#me-icon").getAttribute("src"));
  await owner.waitForFunction(
    (src) => [...document.querySelectorAll("#people-list li")].some((li) => li.textContent.includes("Sam") && li.querySelector("img").src === src),
    mine,
  );
  // Moving over the open list keeps the connection, so the list stays put.
  const self = () => owner.evaluate(() => window.nuzlocke.v1.sync().people.find((p) => p.self)?.id);
  const before = await self();
  for (const id of ["#people-list", "#me-name", "#me-pick"]) await hover(owner, id);
  await owner.waitForTimeout(400);
  assert.equal(await self(), before);
  assert.equal(await owner.locator("#people-list li").count(), 2);
  await owner.keyboard.press("Escape");

  // Each pointer shows on the other page, labeled with its person.
  await hover(owner, "#stage");
  await cursor(editor, "Ash");
  await hover(editor, "#details");
  await cursor(owner, "Sam");

  // Edits travel both ways through the guest's scoped connection.
  await rename(editor, "Pip");
  await Promise.all([named(owner, "Pip"), synced(editor)]);
  await rename(owner, "Sky");
  await named(editor, "Sky");

  const viewerLink = await share(owner, "viewer");
  assert.notEqual(viewerLink, editorLink);
  const viewer = await join(owner, viewerLink);
  await viewer.locator("#status").getByText("View only", { exact: true }).waitFor();
  assert.equal(await viewer.locator("#details").evaluate((e) => e.inert), true);
  assert.equal(await viewer.locator(".history").isVisible(), false);
  await presence(owner, "(viewer)");
  await hover(owner, "#stage");
  await cursor(viewer, "Ash");
  // A viewer's own API refuses edits before they leave the page.
  const refused = await viewer.evaluate(() => {
    try {
      window.nuzlocke.v1.command({ action: "rename", title: "Hijacked" });
      return false;
    } catch (error) {
      return error.status === 409;
    }
  });
  assert.equal(refused, true);
  await rename(owner, "Cloud");
  await named(viewer, "Cloud");

  // Revoking the edit link ends that session but keeps the viewer.
  await owner.locator("#share-button").click();
  await owner.locator("#share-list li", { hasText: "Edit link" }).getByText("1 here now").waitFor();
  await owner.getByRole("button", { name: /^Revoke edit link/ }).click();
  await owner.locator("#share-list").getByText("Edit link", { exact: true }).waitFor({ state: "detached" });
  await editor.getByText("Access revoked", { exact: true }).waitFor();
  await presence(owner, "(viewer)");
  await owner.waitForFunction(
    () => !document.querySelector("#presence").ariaLabel.includes("Sam"),
  );
  // The pointer of someone who left goes away.
  await owner.waitForFunction(() => ![...document.querySelectorAll("#cursors .cursor")].some((c) => c.textContent === "Sam"));
  // A new edit link replaces the revoked one.
  await owner.locator("#share-close").click();
  assert.notEqual(await share(owner, "editor"), editorLink);
  await editor.reload();
  await editor.getByText("Access revoked", { exact: true }).waitFor();
  assert.notEqual(await owner.locator("#switch span").innerText(), "Hijacked");
});

test("a run's style is shared: changes from the owner and a guest appear for both", async (t) => {
  const f = await fixture(t);
  const owner = await f.page();
  // A style this browser kept before beta.45 moves into the run once.
  await owner.evaluate(() => {
    const theme = window.nuzlocke.v1.themes().current;
    localStorage.setItem(
      "nuzlocke-result-themes-v1:red",
      JSON.stringify({ ...theme, background: "#bb2a22", font: "Book" }),
    );
  });
  await owner.reload();
  await synced(owner);
  await owner.waitForFunction(() => window.nuzlocke.v1.get().style?.background === "#bb2a22");
  assert.equal(
    await owner.evaluate(() => localStorage.getItem("nuzlocke-result-themes-v1:red")),
    null,
  );

  const editor = await join(owner, await share(owner, "editor"));
  await synced(editor);
  const current = (p) => p.evaluate(() => window.nuzlocke.v1.themes().current);
  await editor.waitForFunction(() => window.nuzlocke.v1.themes().current.font === "Book");

  // The owner changes a control; the guest's panel and image follow.
  await owner.locator("#style-tab").click();
  await owner.locator("#style-options [name=layout]").selectOption("Rows");
  await editor.waitForFunction(() => window.nuzlocke.v1.themes().current.layout === "Rows");
  await editor.locator("#style-tab").click();
  assert.equal(await editor.locator("#style-options [name=layout]").inputValue(), "Rows");

  // The guest changes another setting at the same time; both survive.
  await Promise.all([
    editor.evaluate(() =>
      window.nuzlocke.v1.setTheme({ ...window.nuzlocke.v1.themes().current, accent: "#123456" }),
    ),
    owner.evaluate(() =>
      window.nuzlocke.v1.setTheme({ ...window.nuzlocke.v1.themes().current, gap: 40 }),
    ),
  ]);
  for (const p of [owner, editor])
    await p.waitForFunction(() => {
      const t = window.nuzlocke.v1.get().style;
      return t?.accent === "#123456" && t.gap === 40 && t.layout === "Rows";
    });
  await Promise.all([synced(owner), synced(editor)]);
  assert.deepEqual(await current(owner), await current(editor));

  // Undo reverts only the owner's own setting and keeps the guest's.
  await owner.locator("#undo").click();
  for (const p of [owner, editor])
    await p.waitForFunction(() => {
      const t = window.nuzlocke.v1.get().style;
      return t?.gap === 20 && t.accent === "#123456";
    });
});
