import { expect, test } from "@playwright/test";

test("the whole editor fits from small phones through the desktop breakpoint", async ({ page }) => {
    await page.goto("/");
    const editor = page.locator(".editor");
    const hotkeys = editor.getByRole("button", { name: "Hotkeys" });
    const reports = editor.getByRole("button", { name: "Bug Reports and Feature Requests" });
    await expect(hotkeys).toHaveAttribute("aria-expanded", "false");
    await expect(reports).toHaveAttribute("aria-expanded", "false");
    await hotkeys.click();
    await editor.getByTitle("Edit key binding").first().click();
    await expect(editor.getByText("Press a key...")).toBeVisible();
    await hotkeys.click();
    await page.keyboard.press("F8");
    await hotkeys.click();
    await expect(editor.locator(".hotkey-list kbd").first()).toHaveText("H");
    await reports.click();
    const issueTitle = editor.getByLabel("Issue Title");
    await issueTitle.fill("Local draft");
    await reports.click();
    await reports.click();
    await expect(issueTitle).toHaveValue("Local draft");
    await editor.getByRole("button", { name: "Advanced Import Options" }).click();
    await editor.getByRole("button", { name: "More", exact: true }).click();
    await editor.getByText("Display Stats", { exact: true }).click();
    for (const width of [320, 390, 435, 480, 720, 721, 1366, 1920]) {
        await page.setViewportSize({ width, height: 844 });
        const overflows = await editor.evaluate((el) =>
            [el, ...el.querySelectorAll(".base-editor")]
                .filter((section) => section.scrollWidth > section.clientWidth + 1)
                .map((section) => section.className),
        );
        expect(overflows, `${width}px`).toEqual([]);
    }
});

test("Style controls and custom stats stay usable at narrow widths", async ({ page }) => {
    await page.goto("/");
    const style = page.locator(".style-editor");
    const stats = page.locator(".stats-editor");
    await expect(page.getByLabel("Display Stats")).toHaveCount(1);
    await expect(stats.getByLabel("Level Cap Value")).toHaveCount(0);
    await stats.getByText("Display Stats").click();
    await stats.getByText("Level Cap", { exact: true }).click();
    await stats.getByLabel("Level Cap Value").fill("18");
    await stats.getByRole("button", { name: "Add Custom Stat" }).click();
    await stats.getByLabel("custom stat label").last().fill("Attempts");
    await stats.getByLabel("custom stat value").last().fill("4");
    await stats.getByText("Display Stats").click();
    await stats.getByText("Display Stats").click();
    await expect(stats.getByLabel("custom stat label").last()).toHaveValue("Attempts");
    await expect(stats.getByLabel("Level Cap Value")).toHaveValue("18");
    await expect(style.getByLabel("Result height")).toBeDisabled();
    await style.getByText("Auto Height", { exact: true }).click();
    await style.getByLabel("Result height").fill("860");
    await expect(style.getByLabel("Box color instead of badge")).toBeDisabled();
    await style.getByText("Display Game Origin").click();
    await style.getByText("Box color instead of badge").click();
    await expect(style.getByLabel("Box color instead of badge")).toBeChecked();
    for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const section of [style, stats]) {
            const overflows = await section.evaluate((el) =>
                [
                    el,
                    ...el.querySelectorAll(
                        "label, button, .editor-field, .style-dimensions > div, .custom-stat",
                    ),
                ]
                    .filter((item) => item.scrollWidth > item.clientWidth + 1)
                    .map((item) => item.className),
            );
            expect(overflows, `${width}px`).toEqual([]);
        }
    }
});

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
    const notes = page.locator(".trainer-editor").getByLabel("Notes");
    await notes.fill("Next stop, Azalea Town. Meet Kurt at the well.");
    for (const width of [1366, 390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        expect(
            await notes.evaluate(
                (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight + 1,
            ),
        ).toBe(true);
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
