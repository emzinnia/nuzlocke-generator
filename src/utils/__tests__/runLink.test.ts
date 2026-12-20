import { describe, expect, it } from "vitest";
import { createDefaultState } from "store";
import { createRunLink, readRunLink } from "../runLink";
import { getRunSnapshot, readRunSnapshot, teamOnlyRun } from "../runSnapshot";
import { getBadges } from "../getters/getBadges";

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

    it("preserves custom checkpoints and disregards embedded saves and active markup", () => {
        const run = exampleRun();
        run.checkpoints = [{ name: "Final", image: "final" }];
        run.style.customCSS = "body { display: none }";
        run.pokemon[0].notes = "<b>text</b>";
        const snapshot = getRunSnapshot(run);
        expect(snapshot.style).not.toHaveProperty("customCSS");
        const shared = readRunSnapshot({
            ...snapshot,
            nuzlockes: run.nuzlockes,
            hotkeys: { manualSave: "x" },
            style: { customCSS: "body {}", customTeamHTML: "<div>", bgColor: "red; }" },
        });
        expect(shared).not.toHaveProperty("nuzlockes");
        expect(shared).not.toHaveProperty("hotkeys");
        expect(shared.style.customCSS).toBe("");
        expect(shared.style.customTeamHTML).toBe("");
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
        run.trainer.notes = "a".repeat(2 * 1024 * 1024);
        await expect(createRunLink(run)).rejects.toThrow(RangeError);
    });

    it("can explicitly share just the visible team without changing the full run", async () => {
        const run = exampleRun();
        run.pokemon.push({ id: "secret", species: "Eevee", status: "Team", hidden: true });
        run.pokemon[0].extraData = { internal: 42 };
        run.pokemon[0].extraNotes = "private";
        const { hash } = new URL(await createRunLink(teamOnlyRun(run)));
        const shared = await readRunLink(hash);
        expect(shared.pokemon.map((p) => p.species)).toEqual(["Cyndaquil"]);
        expect(shared.pokemon[0]).not.toHaveProperty("extraData");
        expect(shared.pokemon[0]).not.toHaveProperty("extraNotes");
        expect(shared.pokemon[0]).not.toHaveProperty("linkedTo");
        expect(run.pokemon).toHaveLength(3);
        expect(run.pokemon[0].linkedTo).toBe("b");
    });
});
