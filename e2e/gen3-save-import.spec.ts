import { expect, test } from "@playwright/test";

for (const [game, file, area, species] of [
    ["Emerald", "emerald.sav", "Battle Frontier", "Sudowoodo"],
    ["FireRed", "firered.sav", "Sevault Canyon", "Skarmory"],
]) {
    test(`${game} import checks off ${species} at ${area}`, async ({ page }) => {
        await page.goto("/");
        await page.locator("#file-hidden").setInputFiles(`src/parsers/${file}`);
        await expect(page.getByLabel("Version", { exact: true })).toHaveValue(game, {
            timeout: 20_000,
        });

        const editor = page.locator(".pokemon-editor");
        await editor.getByRole("button", { name: "Location Checklist" }).click();
        const row = editor.getByText(area, { exact: true }).locator("..");
        await expect(row.getByAltText(species, { exact: true })).toBeVisible();
        await expect(row.locator('[data-icon="tick"]')).toBeVisible();
    });
}
