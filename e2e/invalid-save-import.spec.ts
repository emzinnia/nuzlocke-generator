import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

const blue = readFileSync(path.join(process.cwd(), "src/parsers/blue.sav"));

async function upload(page: Page, name: string, buffer: Buffer) {
    const picker = page.waitForEvent("filechooser");
    await page.getByTestId("import-save-file-button").click();
    const chooser = await picker;
    await chooser.setFiles({ name, mimeType: "application/octet-stream", buffer });
}

async function readRun(page: Page) {
    await page.getByRole("button", { name: "Share Run" }).click();
    const preview = page.locator('[contenteditable="true"]');
    const { game, trainer, pokemon, checkpoints } = JSON.parse(
        await preview.innerText(),
    );
    await page
        .getByRole("dialog", { name: "Share Nuzlocke Save" })
        .getByRole("button", { name: "Close" })
        .click();
    await expect(preview).toBeHidden();
    return { game, trainer, pokemon, checkpoints };
}

for (const merge of [true, false]) {
    test(`rejects a truncated save without changing Blue (merge ${merge})`, async ({ page }) => {
        await page.setViewportSize({ width: 1800, height: 1080 });
        await page.goto("/");
        await page.getByRole("button", { name: "Advanced Import Options" }).click();
        const format = page.locator(".data-editor-save-file-form select");
        await format.selectOption("Blue");
        await upload(page, "save.sav", blue);
        await expect(page.getByPlaceholder("Trainer ID")).toHaveValue("46715");
        await format.selectOption("Auto");

        await page.getByRole("button", { name: "Options", exact: true }).click();
        const toggle = page.getByRole("checkbox", { name: /Merge Data/ });
        await expect(toggle).toBeChecked();
        if (!merge) {
            await page.getByText("Merge Data?", { exact: true }).click();
            await expect(toggle).not.toBeChecked();
        }
        await page
            .getByRole("dialog", { name: "Save Upload Settings" })
            .getByRole("button", { name: "Close" })
            .click();
        await expect(toggle).toBeHidden();

        const before = await readRun(page);
        expect(before.game.name).toBe("Blue");
        expect(before.trainer).toMatchObject({
            name: "BLUE",
            id: "46715",
            time: "133:22",
            money: 3000,
        });
        expect(before.pokemon).toHaveLength(6);

        await upload(page, "short.sav", blue.subarray(0, 20));
        await expect(
            page.getByText(/Failed to parse save file.*incomplete/i),
        ).toBeVisible();
        await test.info().attach("rejected", {
            body: await page.screenshot(),
            contentType: "image/png",
        });
        expect(await readRun(page)).toEqual(before);

        await page.reload();
        await expect(page.getByPlaceholder("Trainer ID")).toHaveValue("46715");
        await test.info().attach("reloaded", {
            body: await page.screenshot(),
            contentType: "image/png",
        });
        expect(await readRun(page)).toEqual(before);
    });
}
