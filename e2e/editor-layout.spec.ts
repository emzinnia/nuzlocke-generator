import { expect, test } from "@playwright/test";

test("expanded Pokémon fields keep working space for moves, artwork and the location checklist", async ({
    page,
}) => {
    await page.goto("/");
    const panel = page.locator(".pokemon-editor");
    await page.getByLabel("Version", { exact: true }).selectOption("Crystal");
    await panel.getByLabel("Species", { exact: true }).fill("Cyndaquil");
    await panel.getByRole("button", { name: "More", exact: true }).click();
    await expect(panel.getByRole("button", { name: "Evolve" })).toBeVisible();
    await panel.getByRole("button", { name: "Add Box" }).click();
    await panel.getByRole("button", { name: "Location Checklist" }).click();
    await expect(panel.getByLabel("Filter by Game")).toBeVisible();
    for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const dimensions = await panel.evaluate((section) => {
            const editMoves = section.querySelector(".pokemon-moves-header button")!;
            const artwork = Array.from(
                section.querySelectorAll<HTMLInputElement>('input[name^="custom"]'),
            );
            const moves = Array.from(
                section.querySelectorAll<HTMLInputElement>('input[name^="move-"]'),
            );
            return {
                overflow: section.scrollWidth - section.clientWidth,
                editHeight: editMoves.clientHeight,
                imageWidth: Math.min(...artwork.map((input) => input.clientWidth)),
                moveRows: new Set(moves.map((input) => input.offsetTop)).size,
                moveWidth: Math.min(...moves.map((input) => input.clientWidth)),
                boxClearance:
                    section.querySelector(".add-box")!.getBoundingClientRect().top -
                    section.querySelector(".Champs-box")!.getBoundingClientRect().bottom,
            };
        });
        expect(dimensions.overflow).toBe(0);
        expect(dimensions.editHeight).toBeLessThanOrEqual(30);
        expect(dimensions.imageWidth).toBeGreaterThanOrEqual(90);
        expect(dimensions.moveRows).toBe(2);
        expect(dimensions.moveWidth).toBeGreaterThanOrEqual(125);
        expect(dimensions.boxClearance).toBeGreaterThanOrEqual(0);
    }
});

test("collapsed boxes show the count and reveal matching Pokémon during search", async ({
    page,
}) => {
    await page.goto("/");
    await page.locator("#file-hidden").setInputFiles("src/parsers/heartgold.sav");
    const team = page.locator(".Team-box");
    const icons = team.locator(".pokemon-icon");
    await expect(icons).toHaveCount(6);
    await team.getByText("Team", { exact: true }).click();
    await page.getByText("Collapse Box", { exact: true }).click();
    await expect(icons).toHaveCount(0);
    await expect(team).toContainText("(6)");
    const search = page.getByTestId("pokemon-search");
    await search.fill("Typhlosion");
    await expect(icons).toHaveCount(1);
    await search.clear();
    await expect(icons).toHaveCount(0);
});

test("section headings collapse from the keyboard and save actions stay independent", async ({
    page,
}) => {
    await page.goto("/");
    const saves = page.getByRole("button", { name: "Saves", exact: true });
    await saves.press("Enter");
    await expect(saves).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByRole("button", { name: /New Nuzlocke/ })).toHaveCount(0);
    await saves.press("Space");
    await page.getByLabel("Version", { exact: true }).selectOption("Crystal");
    const trainer = page.getByLabel("Trainer Name", { exact: true });
    await trainer.fill("Kris");
    await page.getByRole("button", { name: /New Nuzlocke/ }).click();
    await expect(trainer).toHaveValue("");
    await expect(saves).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".save-row")).toHaveCount(2);
    await page.getByRole("button", { name: "Manage Crystal save" }).click();
    await page.getByText("Switch to this Nuzlocke").click();
    await expect(trainer).toHaveValue("Kris");
});

test("the save list, Game and Trainer fit long titles and a full team", async ({ page }) => {
    await page.goto("/");
    await page.locator("#file-hidden").setInputFiles("src/parsers/heartgold.sav");
    const team = page.locator(".save-team .pokemon-icon");
    await expect(team).toHaveCount(6);
    await page.getByLabel("Version", { exact: true }).selectOption("XD Gale of Darkness");
    const title = "Johto".repeat(13);
    await page.locator(".trainer-editor").getByLabel("Title").fill(title);
    await expect(page.locator(".save-details")).toContainText(title);
    for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        const overflow = await page
            .locator(".saves-editor, .game-editor, .trainer-editor")
            .evaluateAll((sections) =>
                sections
                    .filter(
                        (section) =>
                            section.scrollWidth > section.clientWidth ||
                            Array.from(
                                section.querySelectorAll("button, select, input, .pokemon-icon"),
                            ).some((control) => {
                                const panel = section.getBoundingClientRect();
                                const bounds = control.getBoundingClientRect();
                                return bounds.left < panel.left || bounds.right > panel.right;
                            }),
                    )
                    .map((section) => section.className),
            );
        expect(overflow, `${width}px`).toEqual([]);
    }
});
