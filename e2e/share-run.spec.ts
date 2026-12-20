import { expect, test, type Page } from "@playwright/test";

async function savedRuns(page: Page) {
    return page.evaluate(() => {
        const saved = JSON.parse(localStorage.getItem("persist:root")!);
        const catalog = JSON.parse(saved.nuzlockes);
        return {
            current: catalog.currentId,
            trainer: JSON.parse(saved.trainer).name,
            entries: catalog.saves.map(({ id, data }) => ({
                id,
                trainer: JSON.parse(data).trainer.name,
            })),
        };
    });
}

test("share a snapshot, preview on a phone and save alongside the recipient's own run", async ({
    page,
    browser,
    context,
}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/?private=omit#old");
    await page.locator(".game-editor select").first().selectOption("Crystal");
    await page.getByLabel("Boxed Pokémon per line").fill("4");
    await page.getByPlaceholder("Trainer Name").fill("Kris ✨");
    await page.getByPlaceholder("Missing No.").fill("Cyndaquil");
    await page.getByTestId("share-run-button").click();
    const dialog = page.getByRole("dialog", { name: "Share Run" });
    await expect(dialog.locator("[download], [contenteditable=true]")).toHaveCount(0);
    const field = dialog.getByRole("textbox", { name: "Run link" });
    await expect(field).toHaveValue(/^http:\/\/localhost:8080\/#run=1\.[\w-]+$/);
    const link = await field.inputValue();
    await dialog.getByRole("button", { name: "Copy Link" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Link copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByPlaceholder("Trainer Name").fill("Later edit");

    const recipient = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
        await recipient.goto("/");
        await recipient.getByPlaceholder("Trainer Name").fill("Local run");
        await expect.poll(async () => (await savedRuns(recipient)).trainer).toBe("Local run");
        const original = await savedRuns(recipient);
        await recipient.goto(link);
        const result = recipient.locator(".shared-run .result");
        await expect(result).toContainText("Kris ✨");
        await expect(result).toContainText("Cyndaquil");
        await expect(result).not.toContainText("Later edit");
        await expect(recipient.locator(".editor")).toHaveCount(0);
        await recipient.getByRole("button", { name: "Actual size" }).click();
        await recipient.getByRole("button", { name: "Fit to screen" }).click();
        await recipient.getByRole("button", { name: "Close" }).click();
        await expect(recipient.getByPlaceholder("Trainer Name")).toHaveValue("Local run");
        expect(await savedRuns(recipient)).toEqual(original);

        await recipient.goto(link);
        await recipient.reload();
        await recipient.getByRole("button", { name: "Save a Copy" }).click();
        await expect(recipient.getByPlaceholder("Trainer Name")).toHaveValue("Kris ✨");
        await expect(recipient).toHaveURL("http://localhost:8080/");
        await recipient.reload();
        await expect(recipient.getByPlaceholder("Trainer Name")).toHaveValue("Kris ✨");
        await expect(recipient.getByLabel("Boxed Pokémon per line")).toHaveValue("4");
        const after = await savedRuns(recipient);
        expect(after.current).not.toBe(original.current);
        expect(after.entries).toEqual([
            { id: original.current, trainer: "Local run" },
            { id: after.current, trainer: "Kris ✨" },
        ]);
    } finally {
        await recipient.close();
    }
});

test("rejects broken links without replacing the local run", async ({ page }) => {
    await page.goto("/");
    await page.getByPlaceholder("Trainer Name").fill("Local");
    await page.goto("/#run=1.incomplete");
    await expect(page.getByRole("alert")).toContainText("invalid or incomplete");
    await expect(page.getByRole("button", { name: "Save a Copy" })).toHaveCount(0);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByPlaceholder("Trainer Name")).toHaveValue("Local");
});

test("large runs keep boxes by default and offer a shorter team link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-write"]);
    await page.goto("/");
    await page.locator("#file-hidden").setInputFiles("src/parsers/heartgold.sav");
    const boxed = page.getByTestId("boxed-pokemon-name");
    await expect(boxed.first()).toContainText("Moltres");
    await page.getByTestId("share-run-button").click();
    const field = page.getByRole("textbox", { name: "Run link" });
    await expect(field).toHaveValue(/.{2001}/);
    const full = await field.inputValue();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.getByRole("button", { name: "Copy Link" }).click();
    await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Link copied.");
    await page.getByText(/Shorter link with just/).click();
    await expect(field).toHaveValue(/^.{1,2000}$/);
    const compact = await field.inputValue();

    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(full);
    await expect(page.locator(".shared-run")).toBeVisible();
    await expect(boxed.first()).toContainText("Moltres");
    await page.goto(compact);
    await expect(page.locator(".team-container .pokemon-name")).toHaveCount(6);
    await expect(page.locator(".shared-run")).toContainText("Typhlosion");
    await expect(boxed).toHaveCount(0);
    await page.locator(".shared-run").getByRole("button", { name: "Close" }).click();
    await expect(boxed.first()).toContainText("Moltres");
});

test("the device share sheet receives the link without a file", async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(navigator, "share", {
            value: async (data: ShareData) => {
                document.body.dataset.shared = JSON.stringify(data);
            },
        });
    });
    await page.goto("/");
    await page.getByTestId("share-run-button").click();
    await page.getByRole("button", { name: "Share…" }).click();
    const link = await page.getByRole("textbox", { name: "Run link" }).inputValue();
    await expect(page.locator("body")).toHaveAttribute(
        "data-shared",
        JSON.stringify({ title: "Nuzlocke run", url: link }),
    );
});

test("selects the link for manual copying when clipboard access is blocked", async ({ page }) => {
    await page.addInitScript(() =>
        Object.defineProperty(navigator, "clipboard", { value: undefined }),
    );
    await page.goto("/");
    await page.getByTestId("share-run-button").click();
    await page.getByRole("button", { name: "Copy Link" }).click();
    const field = page.getByRole("textbox", { name: "Run link" });
    await expect(field).toBeFocused();
    expect(
        await field.evaluate(
            (input: HTMLInputElement) =>
                input.selectionStart === 0 && input.selectionEnd === input.value.length,
        ),
    ).toBe(true);
});
