import { describe, expect, it } from "vitest";
import { createDefaultState } from "store";
import { createRunLink, readRunLink } from "../runLink";
import { getRunSnapshot, readRunSnapshot } from "../runSnapshot";
import { getBadges } from "../getters/getBadges";
import { Types } from "../Types";

function exampleRun() {
    const run = createDefaultState();
    run.game = { name: "Crystal", customName: "Étoile ✨" };
    run.trainer = { name: "水", badges: getBadges("Crystal").slice(0, 2) };
    run.checkpoints = getBadges("Crystal");
    run.pokemon = [
        { id: "a", status: "Team", species: "Cyndaquil", nickname: "火", linkedTo: "b" },
        { id: "b", status: "Boxed", species: "Togepi", level: 6, moves: ["Charm"] },
    ];
    run.style = { ...run.style, accentColor: "#995533", editorDarkMode: true };
    run.customAreas = ["Night route"];
    run.rules = ["One per route"];
    run.nuzlockes = {
        currentId: "local-only",
        saves: [{ id: "other", data: "private run" }],
    };
    return run;
}

describe("run links", () => {
    it("round-trips the current run without the page's query, previous hash or browser state", async () => {
        const run = exampleRun();
        const link = await createRunLink(run, "https://example.org/app/?token=secret#old");
        expect(link).toMatch(/^https:\/\/example\.org\/app\/#run=1\.[\w-]+$/);
        const shared = await readRunLink(new URL(link).hash);
        expect(shared).toMatchObject({
            game: run.game,
            pokemon: run.pokemon,
            box: run.box,
            checkpoints: run.checkpoints,
            trainer: run.trainer,
            style: { accentColor: "#995533", editorDarkMode: false },
            customAreas: run.customAreas,
            rules: run.rules,
        });
        for (const key of [
            "editor",
            "editorHistory",
            "nuzlockes",
            "hotkeys",
            "saveUploadSettings",
        ]) {
            expect(shared).not.toHaveProperty(key);
            expect(getRunSnapshot(run)).not.toHaveProperty(key);
        }
        expect(JSON.stringify(getRunSnapshot(run))).not.toContain("private run");
    });

    it("keeps layout source editable through a second share without passing on local settings", async () => {
        const run = exampleRun();
        const customCSS = ".result { --color: #537; } .card { color: var(--color); }";
        const customTeamHTML = '<article class="card">⭐ {{nickname}} · {{species}}</article>';
        run.style = { ...run.style, customCSS, customTeamHTML };
        const shared = await readRunLink(new URL(await createRunLink(run)).hash);
        expect(shared.style).toMatchObject({
            customCSS, customTeamHTML, sharedLayout: true, editorDarkMode: false,
        });
        const copy = { ...run, ...shared };
        expect(getRunSnapshot(copy).style).not.toHaveProperty("sharedLayout");
        expect(await readRunLink(new URL(await createRunLink(copy)).hash)).toEqual(shared);
        expect(run.style.sharedLayout).toBeUndefined();
    });

    it("preserves custom checkpoints and rejects non-text layouts, embedded saves and settings", () => {
        const run = exampleRun();
        run.checkpoints = [{ name: "Final", image: "final" }];
        run.pokemon[0].notes = "<b>text</b>";
        const snapshot = getRunSnapshot(run);
        expect(snapshot.style).not.toHaveProperty("customCSS");
        const shared = readRunSnapshot({
            ...snapshot,
            nuzlockes: run.nuzlockes,
            hotkeys: { manualSave: "x" },
            style: { customCSS: ["body {}"], customTeamHTML: {}, bgColor: "red; }", sharedLayout: true },
        });
        expect(shared).not.toHaveProperty("nuzlockes");
        expect(shared).not.toHaveProperty("hotkeys");
        expect(shared.style.customCSS).toBe("");
        expect(shared.style.customTeamHTML).toBe("");
        expect(shared.style.sharedLayout).toBeUndefined();
        expect(readRunSnapshot({
            ...snapshot,
            style: { customCSS: "body {}", sharedLayout: false },
        }).style.sharedLayout).toBe(true);
        expect(shared.style.bgColor).not.toBe("red; }");
        expect(shared.checkpoints).toEqual(run.checkpoints);
        expect(shared.pokemon[0].notes).not.toContain("<");
        expect(run.pokemon[0].notes).toBe("<b>text</b>");
    });

    it("rejects malformed, unsupported, oversized and truncated snapshots", async () => {
        const run = exampleRun();
        const { hash } = new URL(await createRunLink(run));
        for (const value of ["#other", "#run=1.", "#run=2.xyz", "#run=1.&", hash.slice(0, -6)]) {
            await expect(readRunLink(value)).rejects.toThrow();
        }
        expect(() => readRunSnapshot({ ...getRunSnapshot(run), pokemon: [null] })).toThrow();
        run.pokemon[1].extraNotes = "a".repeat(2 * 1024 * 1024);
        await expect(createRunLink(run)).rejects.toThrow(RangeError);
        delete run.pokemon[1].extraNotes;
        run.style.customTeamHTML = "a".repeat(2 * 1024 * 1024);
        await expect(createRunLink(run)).rejects.toThrow(RangeError);
    });

    it("keeps every box, hidden Pokémon, links, notes and stats in one run", async () => {
        const run = exampleRun();
        run.box = [
            ...run.box,
            { id: 4, name: "Reserves", inheritFrom: "Boxed", position: 4, collapsed: true },
            { id: 5, name: "Empty", inheritFrom: "Boxed", position: 5 },
        ];
        run.pokemon = [
            ...run.pokemon,
            { id: "c", species: "Rattata", status: "Dead", causeOfDeath: "Bide" },
            { id: "d", species: "Lugia", status: "Champs", mvp: true },
            { id: "e", species: "Eevee", status: "Reserves", hidden: true, linkedTo: "a" },
        ];
        run.pokemon[1].types = [Types.Normal, Types.Normal];
        run.pokemon[1].extraData = { ivs: { hp: 24 }, movePP: [15], box: 2 };
        run.pokemon[1].extraNotes = "Hatched on Route 30";
        run.trainer.notes = "Next stop, Azalea Town.";
        run.stats = [{ id: "wipes", key: "Wipes", value: "1" }];
        const { hash } = new URL(await createRunLink(run));
        const shared = await readRunLink(hash);
        expect(shared.pokemon).toEqual(run.pokemon);
        expect(shared.box).toEqual(run.box);
        expect(shared.trainer).toEqual(run.trainer);
        expect(shared.stats).toEqual(run.stats);
    });
});
