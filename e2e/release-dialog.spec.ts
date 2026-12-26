import { expect, test } from "@playwright/test";

const delibird = {
    id: 2,
    version: "1.27.0",
    timestamp: "2026-12-20",
    note: "Use Share Run to copy a [run link](https://www.nuzlocke-generator.com/).",
};

const dondozo = {
    id: 1,
    version: "1.26.0",
    timestamp: "2026-12-19",
    note: "A new project, called [Pokéciv](https://pokeciv.com/), is now available in beta!",
};

for (const width of [1366, 390]) {
    test(`Delibird and Dondozo release links flow inline at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.route("**/release/latest", route =>
            route.fulfill({ json: { payload: { notes: [delibird] } } }),
        );
        await page.route("**/release/all", route =>
            route.fulfill({ json: { payload: { notes: [dondozo] } } }),
        );
        await page.goto("/");
        await expect(page.getByTestId("release-dialog-button")).toContainText(delibird.version);
        const dialog = page.locator(".release-dialog");
        const mascot = dialog.getByAltText("mascot");
        await expect(mascot).toHaveAttribute("src", /\/delibird\.png$/);
        await expect.poll(() => mascot.evaluate(img => (img as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
        const link = dialog.getByRole("link", { name: "run link" });
        await expect(link).toHaveCSS("display", "inline");
        await dialog.getByRole("button", { name: "Previous Release Notes" }).click();
        await expect(dialog.locator("h4 img")).toHaveAttribute("src", /\/dondozo\.png$/);
        await expect(dialog.getByRole("link", { name: "Pokéciv" })).toHaveCSS("display", "inline");
    });
}

test("reading the previous release before publication does not dismiss Delibird", async ({ page }) => {
    let latest = dondozo;
    await page.route("**/release/latest", route =>
        route.fulfill({ json: { payload: { notes: [latest] } } }),
    );
    await page.route("**/release/all", route =>
        route.fulfill({ json: { payload: { notes: [] } } }),
    );
    const button = page.getByTestId("release-dialog-button");
    const dialog = page.locator(".release-dialog");
    const seen = () => page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
        return JSON.parse(saved.sawRelease ?? "{}");
    });
    await page.goto("/");
    await expect(button).toContainText(delibird.version);
    await button.click();
    await expect(dialog.locator("h3")).toHaveText(dondozo.version);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect.poll(seen).toEqual({ "1.26": true });

    latest = delibird;
    await page.reload();
    await expect(dialog.locator("h3")).toHaveText(delibird.version);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect.poll(seen).toEqual({ "1.26": true, "1.27": true });
    await page.reload();
    await expect(button).toBeVisible();
    await button.click();
    await expect(dialog.locator("h3")).toHaveText(delibird.version);
});

test("snow falls behind the Delibird notes and clears when clicking outside", async ({ page }) => {
    let latest = delibird;
    await page.route("**/release/latest", route =>
        route.fulfill({ json: { payload: { notes: [latest] } } }),
    );
    await page.route("**/release/all", route =>
        route.fulfill({ json: { payload: { notes: [] } } }),
    );
    await page.goto("/");
    const dialog = page.locator(".release-dialog");
    const flakes = page.locator(".release-snowflake");
    await expect(dialog).toBeVisible();
    await expect(flakes).toHaveCount(40);
    const top = () => flakes.first().evaluate(el => el.getBoundingClientRect().top);
    const before = await top();
    await expect.poll(top).not.toBe(before);

    await page.mouse.click(20, 400);
    await expect(dialog).toHaveCount(0);
    await expect(flakes).toHaveCount(0);

    latest = dondozo;
    await page.reload();
    await page.getByTestId("release-dialog-button").click();
    await expect(dialog.locator("h3")).toHaveText(dondozo.version);
    await expect(flakes).toHaveCount(0);
});

test("reduced motion hides the release snow", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.route("**/release/*", route =>
        route.fulfill({ json: { payload: { notes: [delibird] } } }),
    );
    await page.goto("/");
    await expect(page.locator(".release-dialog")).toBeVisible();
    await expect(page.getByTestId("release-snow")).toBeHidden();
});
