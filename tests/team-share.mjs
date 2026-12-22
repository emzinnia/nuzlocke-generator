import { test } from "node:test";
import assert from "node:assert/strict";
import { fixture, synced } from "./browser-fixture.mjs";
import { rename, named } from "./team-helpers.mjs";

async function share(owner, label, role) {
  await owner.locator("#menu-button").click();
  await owner.locator("#open-share").click();
  await owner.locator("#share-label").fill(label);
  await owner.locator("#share-role").selectOption(role);
  await owner.locator("#share-form button").click();
  await owner.locator("#share-created").waitFor();
  const link = await owner.locator("#share-url").inputValue();
  await owner.locator("#share-list").getByText(label, { exact: true }).waitFor();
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

test("an owner shares one run, guests edit or watch it live, and revoking ends access", async (t) => {
  const f = await fixture(t);
  const owner = await f.page();

  const editorLink = await share(owner, "Sam", "editor");
  assert.match(editorLink, /\/#share=[\w-]{32}$/);
  const editor = await join(owner, editorLink);
  await synced(editor);
  await editor.locator("canvas").waitFor();
  assert.equal(await editor.locator("body").getAttribute("data-guest"), "editor");
  // Guests get no owner tools.
  for (const id of ["#open-share", "#open-stream", "#browse", "#new-run", "#run-link"])
    assert.equal(await editor.locator(id).isVisible(), false, id);

  // Both sides name who is here.
  await presence(owner, "Sam (editor)");
  await presence(editor, "You (editor)");
  await presence(editor, "Owner");
  await owner.locator("#count").getByText("2").waitFor();

  // Edits travel both ways through the guest's scoped connection.
  await rename(editor, "Pip");
  await Promise.all([named(owner, "Pip"), synced(editor)]);
  await rename(owner, "Sky");
  await named(editor, "Sky");

  const viewerLink = await share(owner, "Kit", "viewer");
  const viewer = await join(owner, viewerLink);
  await viewer.locator("#status").getByText("View only", { exact: true }).waitFor();
  assert.equal(await viewer.locator("#details").evaluate((e) => e.inert), true);
  assert.equal(await viewer.locator(".history").isVisible(), false);
  await presence(owner, "Kit (viewer)");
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

  // Revoking the editor's link ends that session but keeps the viewer.
  await owner.locator("#menu-button").click();
  await owner.locator("#open-share").click();
  await owner.getByRole("button", { name: "Revoke Sam" }).click();
  await owner.locator("#share-list").getByText("Sam", { exact: true }).waitFor({ state: "detached" });
  await editor.getByText("Access revoked", { exact: true }).waitFor();
  await presence(owner, "Kit (viewer)");
  await owner.waitForFunction(
    () => !document.querySelector("#presence").ariaLabel.includes("Sam"),
  );
  await editor.reload();
  await editor.getByText("Access revoked", { exact: true }).waitFor();
  assert.notEqual(await owner.locator("#switch span").innerText(), "Hijacked");
});
