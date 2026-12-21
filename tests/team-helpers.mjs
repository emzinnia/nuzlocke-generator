const level = (p, n) =>
  p.waitForFunction((n) => document.querySelector("#level").value === String(n), n);
const rename = async (p, value) => {
  await p.locator("#name").fill(value);
  await p.locator("#name").press("Enter");
};
const named = (p, name) =>
  p.waitForFunction((name) => document.querySelector("#name").value === name, name);
const openLibrary = (p) => p.locator("#switch").click();
const card = (p, title) =>
  p
    .locator(".run-card")
    .filter({ has: p.getByRole("button", { name: "Open " + title, exact: true }) });
async function titleRun(p, title) {
  await p.locator("#run-title").fill(title);
  await p.locator("#confirm-run").click();
}

export { level, rename, named, openLibrary, card, titleRun };
