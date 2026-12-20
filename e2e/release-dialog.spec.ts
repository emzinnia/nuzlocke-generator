import { expect, test } from "@playwright/test";

for (const width of [1366, 390]) {
    test(`Dondozo release links flow inline at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        const note = {
            id: 1,
            version: "1.26.0",
            timestamp: "2026-12-19",
            note: "A new project, called [Pokéciv](https://pokeciv.com/), is now available in beta!",
        };
        await page.route("**/release/*", route =>
            route.fulfill({ json: { payload: { notes: [note] } } }),
        );
        await page.goto("/");
        const dialog = page.locator(".release-dialog");
        const mascot = dialog.getByAltText("mascot");
        await expect(mascot).toHaveAttribute("src", /\/dondozo\.png$/);
        await expect.poll(() => mascot.evaluate(img => (img as HTMLImageElement).naturalWidth))
            .toBeGreaterThan(0);
        const link = dialog.getByRole("link", { name: "Pokéciv" });
        await expect(link).toHaveCSS("display", "inline");
        await dialog.getByRole("button", { name: "Previous Release Notes" }).click();
        await expect(dialog.locator("h4 img")).toHaveAttribute("src", /\/dondozo\.png$/);
        await expect(link.last()).toHaveCSS("display", "inline");
    });
}
