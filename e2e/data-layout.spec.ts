import { expect, test } from "@playwright/test";

for (const width of [1366, 390, 320]) {
    test(`Data actions fit the editor at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await page.goto("/");
        const panel = page.locator(".data-editor");
        const advanced = panel.getByRole("button", { name: "Advanced Import Options" });
        const actions = panel.locator(".data-editor-actions button");
        await expect(actions).toHaveCount(6);
        const rows = await actions.evaluateAll((buttons) =>
            new Set(buttons.map((button) => button.offsetTop)).size,
        );
        expect(rows).toBe(width === 1366 ? 2 : 3);
        await expect(panel.getByTestId("import-save-file-button")).toBeVisible();
        await advanced.click();
        await expect(panel.getByTestId("import-showdown-button")).toBeVisible();
        const overflow = await panel.evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return Array.from(element.querySelectorAll("button, select"))
                .filter((control) => {
                    const rect = control.getBoundingClientRect();
                    return rect.left < bounds.left || rect.right > bounds.right ||
                        control.scrollWidth > control.clientWidth;
                })
                .map((control) => control.textContent);
        });
        expect(overflow).toEqual([]);
    });
}
