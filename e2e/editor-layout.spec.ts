import { expect, test } from "@playwright/test";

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
