import { expect, test } from "@playwright/test";

test("legacy JSON keeps its Result after reload and editor-only additions", async ({ page }) => {
    await page.setViewportSize({ width: 1800, height: 1080 });
    await page.goto("/");
    const run = {
        game: { name: "Emerald", customName: "" },
        trainer: { name: "Dawn", badges: [] },
        style: {
            template: "Default Dark",
            displayGameOriginForBoxedAndDead: true,
            displayBackgroundInsteadOfBadge: true,
            customCSS: ".pokemon-nickname {letter-spacing: 1px}",
        },
        pokemon: ["Team", "Boxed", "Dead", "Champs"].map((status, position) => ({
            status,
            position,
            id: String(position),
            species: "Bulbasaur",
            nickname: "Fern",
            shiny: true,
            gameOfOrigin: "FireRed",
            types: ["Grass", "Poison"],
            level: 22,
            metLevel: 5,
            notes: "Route 1",
        })),
    };
    const download = async (data: typeof run) => {
        await page.getByTestId("import-data-button").click();
        await page.locator("#jsonFile").setInputFiles({
            name: "nuzlocke.json",
            mimeType: "application/json",
            buffer: Buffer.from(JSON.stringify(data)),
        });
        await page.getByRole("button", { name: "Confirm", exact: true }).click();
        await expect(page.locator("#jsonFile")).toBeHidden();
        await page.reload();
        const result = page.locator(".result.ng-container").first();
        await expect(result).toContainText("Fern");
        await expect(result.locator(".pokemon-info").first()).toHaveCSS(
            "background-color", "rgb(239, 78, 33)",
        );
        await expect(result.getByAltText("Shiny")).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        const pending = page.waitForEvent("download");
        await page.getByTestId("download-image-button").click();
        const file = await pending;
        const bytes = await (await file.createReadStream()).toArray();
        return Buffer.concat(bytes);
    };
    const original = await download(run);
    const edited = await download({
        ...run,
        pokemon: run.pokemon.map(p => ({
            ...p, characteristic: "Alert to sounds", extraNotes: "Private notes", staticEncounter: true,
        })),
    });
    expect(edited.equals(original)).toBe(true);
});
