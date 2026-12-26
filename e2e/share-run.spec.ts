import { expect, test, type Page } from "@playwright/test";
import { deflateSync } from "node:zlib";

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

test("a long link restores every box and Pokémon with save stats after reload", async ({
    page,
    browser,
    context,
}) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const roster = (p: Page) =>
        p.evaluate(() => {
            const saved = JSON.parse(localStorage.getItem("persist:root")!);
            return { box: JSON.parse(saved.box), pokemon: JSON.parse(saved.pokemon) };
        });
    await page.goto("/");
    await page.locator("#file-hidden").setInputFiles("src/parsers/heartgold.sav");
    await expect(page.getByTestId("boxed-pokemon-name").first()).toContainText("Moltres");
    await expect.poll(async () => (await roster(page)).pokemon.length).toBe(47);
    const source = await roster(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.getByTestId("share-run-button").click();
    const dialog = page.getByRole("dialog", { name: "Share Run" });
    await expect(dialog).toContainText("Full run · 47 Pokémon");
    await expect(dialog).toContainText("Some chat apps may cut it short.");
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    const link = await dialog.getByRole("textbox", { name: "Run link" }).inputValue();
    expect(link.length).toBeGreaterThan(2000);
    await dialog.getByRole("button", { name: "Copy Link" }).click();
    await expect(dialog.getByRole("status")).toHaveText("Link copied.");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(link);

    const recipient = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
        await recipient.goto(copied);
        const preview = recipient.locator(".shared-run");
        await expect(preview.locator(".team-container .pokemon-name")).toHaveCount(6);
        await expect(preview.getByTestId("boxed-pokemon-name")).toHaveCount(30);
        await expect(preview.locator(".dead-container")).toContainText("Heatran");
        await preview.getByRole("button", { name: "Save a Copy" }).click();
        await expect.poll(() => roster(recipient)).toEqual(source);
        await recipient.reload();
        await expect(recipient.locator(".editor")).toBeVisible();
        expect(await roster(recipient)).toEqual(source);
    } finally {
        await recipient.close();
    }
});

test("oversized boxed notes prevent sharing a partial run", async ({ page }) => {
    await page.addInitScript(() => {
        const pokemon = [
            { id: "a", species: "Cyndaquil", status: "Team" },
            { id: "b", species: "Eevee", status: "Boxed", extraNotes: "a".repeat(2 * 1024 * 1024) },
        ];
        localStorage.setItem("persist:root", JSON.stringify({
            game: JSON.stringify({ name: "Crystal" }),
            trainer: JSON.stringify({ name: "Kris", badges: [] }),
            pokemon: JSON.stringify(pokemon),
        }));
    });
    await page.goto("/");
    await page.getByTestId("share-run-button").click();
    const dialog = page.getByRole("dialog", { name: "Share Run" });
    await expect(dialog.getByRole("alert")).toContainText("The full run is too large");
    await expect(dialog.getByRole("textbox", { name: "Run link" })).toHaveCount(0);
    await expect(dialog.getByRole("checkbox")).toHaveCount(0);
    await expect(dialog.getByRole("button", { name: "Copy Link" })).toBeDisabled();
});

test("an oversized custom layout is kept intact and gets specific size guidance", async ({ page }) => {
    await page.goto("/");
    const css = page.locator("#customCSS");
    await css.fill("/*" + "a".repeat(2 * 1024 * 1024) + "*/");
    await page.getByTestId("share-run-button").click();
    const dialog = page.getByRole("dialog", { name: "Share Run" });
    await expect(dialog.getByRole("alert")).toContainText("Try shortening the custom CSS");
    await expect(dialog.getByRole("button", { name: "Copy Link" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Close" }).click();
    expect((await css.inputValue()).length).toBe(2 * 1024 * 1024 + 4);
});

test("custom styles and team HTML survive preview, saving, reload and sharing again", async ({
    page,
    browser,
}) => {
    const customCSS = ".entry { color: #9c2240; } .editor, .shared-run > header { opacity: .8; }";
    const customTeamHTML = '<article class="entry">{{nickname}} · {{species}} Lv. {{level}}</article>';
    const run = {
        game: { name: "Crystal" },
        trainer: { name: "Kris", badges: [] },
        style: { customCSS, customTeamHTML },
        pokemon: [
            { id: "a", species: "Cyndaquil", nickname: "Ember", level: 14, status: "Team" },
            { id: "b", species: "Snubbull", nickname: "Pastel", status: "Boxed" },
        ],
    };
    await page.goto("/");
    await page.getByTestId("import-data-button").click();
    await page.locator("#jsonFile").setInputFiles({
        name: "nuzlocke.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(run)),
    });
    await page.getByRole("button", { name: "Confirm", exact: true }).click();
    const share = async (p: Page) => {
        await p.getByTestId("share-run-button").click();
        const dialog = p.getByRole("dialog", { name: "Share Run" });
        await expect(dialog).toContainText("Custom CSS and team HTML included");
        return dialog.getByLabel("Run link").inputValue();
    };
    const link = await share(page);
    const recipient = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
        const localCSS = ".result { border-radius: 28px !important; }";
        await recipient.goto("/");
        await recipient.locator(".game-editor select").first().selectOption("Blue");
        await recipient.locator("#customCSS").fill(localCSS);
        await recipient.locator("#customCSS").blur();
        await recipient.goto(link);
        const card = recipient.locator(".result .entry");
        await expect(card).toHaveText("Ember · Cyndaquil Lv. 14");
        await expect(card).toHaveCSS("color", "rgb(156, 34, 64)");
        await expect(recipient.locator(".shared-run > header")).toHaveCSS("opacity", "1");
        await expect(recipient.getByTestId("boxed-pokemon-name")).toContainText("Pastel");
        await recipient.getByRole("button", { name: "Save a Copy" }).click();
        await recipient.setViewportSize({ width: 1440, height: 960 });
        await expect(recipient.locator("#customTeamHTML")).toHaveValue(customTeamHTML);
        await recipient.reload();
        await expect(recipient.locator("#customCSS")).toHaveValue(customCSS);
        await expect(recipient.locator("#customTeamHTML")).toHaveValue(customTeamHTML);
        await expect(recipient.locator(".editor")).toHaveCSS("opacity", "1");
        await expect(card).toHaveCSS("color", "rgb(156, 34, 64)");
        const switchTo = async (game: string) => {
            await recipient.getByRole("button", { name: `Manage ${game} save` }).click();
            const item = recipient.getByRole("menuitem", { name: "Switch to this Nuzlocke" });
            await item.click();
            await expect(recipient.locator("#game-version")).toHaveValue(game);
            await recipient.keyboard.press("Escape");
            // Blueprint keeps the previous menu mounted during the close animation.
            await expect(item).toHaveCount(0);
        };
        await switchTo("Blue");
        await expect(recipient.locator("#customCSS")).toHaveValue(localCSS);
        await expect(recipient.locator("[data-shared-layout]")).toHaveCount(0);
        await switchTo("Crystal");
        await expect(card).toHaveCSS("color", "rgb(156, 34, 64)");
        await expect(recipient.locator("#customTeamHTML")).toHaveValue(customTeamHTML);
        await recipient.goto(await share(recipient));
        await expect(recipient.locator(".shared-run .entry")).toHaveText("Ember · Cyndaquil Lv. 14");
        await expect(card).toHaveCSS("color", "rgb(156, 34, 64)");
    } finally {
        await recipient.close();
    }
});

test("layout source cannot opt out of filtering on preview or after import", async ({ page }) => {
    const requests: string[] = [];
    await page.route("https://layout.invalid/**", async (route) => {
        requests.push(route.request().url());
        await route.abort();
    });
    const data = {
        game: { name: "Crystal" },
        trainer: { name: "Kris" },
        pokemon: [{ id: "a", status: "Team", species: "Eevee", extraNotes: "<input>" }],
        style: {
            sharedLayout: false,
            customCSS: '@import "https://layout.invalid/s.css"; body { display:none } ' +
                '.entry { background:url(https://layout.invalid/bg.png); color: #123456 }',
            customTeamHTML: '<div class="entry">{{species}} {{{extraNotes}}}' +
                '<img src="https://layout.invalid/img.png"><form></form></div>',
        },
    };
    await page.goto("/#run=1." + deflateSync(JSON.stringify(data)).toString("base64url"));
    const check = async () => {
        const card = page.locator(".result .entry");
        await expect(card).toBeVisible();
        await expect(card).toHaveCSS("color", "rgb(18, 52, 86)");
        await expect(card.locator("input, form, img[src]")).toHaveCount(0);
        expect(requests).toEqual([]);
    };
    await check();
    await page.getByRole("button", { name: "Save a Copy" }).click();
    await expect(page.locator(".editor")).toBeVisible();
    await page.reload();
    await check();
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

for (const existing of [true, false]) {
    test(`saving a copy without a save slot ${existing ? "keeps the existing run" : "adds no blank run"}`, async ({ page }) => {
        const shared = {
            game: { name: "Crystal", customName: "" },
            trainer: { name: "Sender" },
            pokemon: [{ id: "shared", species: "Cyndaquil", status: "Team" }],
            style: {},
        };
        if (existing) {
            // Runs from before multiple saves have no slot until the editor opens.
            await page.addInitScript(() => {
                if (localStorage.getItem("persist:root")) return;
                localStorage.setItem("persist:root", JSON.stringify({
                    game: JSON.stringify({ name: "Red", customName: "" }),
                    trainer: JSON.stringify({ name: "Recipient" }),
                    pokemon: JSON.stringify([{ id: "mine", species: "Pikachu", status: "Team" }]),
                }));
            });
        }
        const encoded = deflateSync(Buffer.from(JSON.stringify(shared))).toString("base64url");
        await page.goto(`/#run=1.${encoded}`);
        await page.getByRole("button", { name: "Save a Copy" }).click();
        await expect(page.getByPlaceholder("Trainer Name")).toHaveValue("Sender");
        await page.reload();
        await expect(page.getByPlaceholder("Trainer Name")).toHaveValue("Sender");
        const { entries } = await savedRuns(page);
        expect(entries.map(({ trainer }) => trainer)).toEqual(
            existing ? ["Recipient", "Sender"] : ["Sender"],
        );
    });
}

test("saving a copy in a second tab keeps edits made in the first", async ({ context }) => {
    const editor = await context.newPage();
    await editor.goto("/");
    const name = editor.getByPlaceholder("Trainer Name");
    await name.fill("Before");
    await expect.poll(async () => (await savedRuns(editor)).trainer).toBe("Before");

    const shared = {
        game: { name: "Crystal", customName: "" },
        trainer: { name: "Sender" },
        pokemon: [{ id: "shared", species: "Cyndaquil", status: "Team" }],
        style: {},
    };
    const link = await context.newPage();
    const encoded = deflateSync(Buffer.from(JSON.stringify(shared))).toString("base64url");
    await link.goto(`/#run=1.${encoded}`);
    await link.getByRole("button", { name: "Save a Copy" }).waitFor();

    await name.fill("Latest");
    await expect.poll(async () => (await savedRuns(editor)).trainer).toBe("Latest");
    await link.getByRole("button", { name: "Save a Copy" }).click();

    // The open editor follows the library instead of overwriting it.
    await expect(name).toHaveValue("Sender");
    await name.fill("Renamed copy");
    await expect.poll(async () => (await savedRuns(editor)).trainer).toBe("Renamed copy");
    const { entries } = await savedRuns(editor);
    expect(entries.map(({ trainer }) => trainer)).toEqual(["Latest", "Sender"]);
});
