import { addBox, deleteBox, editBox, replaceState, reorderBoxes } from "actions";
import { box, withUniqueBoxIds } from "../box";
import { deserializePersistedState, serializePersistedState } from "store/persistence";
import { createDefaultState } from "store";

describe("box reducer", () => {
    it("keeps an older custom box when a later box is added after an earlier one is deleted", () => {
        const withRoute = box(
            undefined,
            addBox({
                name: "Route 1",
                background: "route-1",
                inheritFrom: "Boxed",
            }),
        );
        const withSafari = box(
            withRoute,
            addBox({
                name: "Safari",
                background: "grass-meadow",
                inheritFrom: "Boxed",
            }),
        );
        const route = withSafari.find((entry) => entry.name === "Route 1");
        const withoutRoute = box(withSafari, deleteBox(route!.id));
        const withGraveyard = box(
            withoutRoute,
            addBox({
                name: "Graveyard",
                background: "stars",
                inheritFrom: "Dead",
            }),
        );
        const graveyard = withGraveyard.find((entry) => entry.name === "Graveyard");
        const safari = withGraveyard.find((entry) => entry.name === "Safari");

        expect(graveyard).toBeDefined();
        expect(safari).toBeDefined();
        expect(graveyard?.id).not.toBe(safari?.id);
        expect(graveyard?.position).not.toBe(safari?.position);

        const afterDeletingGraveyard = box(
            withGraveyard,
            deleteBox(graveyard!.id),
        );
        expect(afterDeletingGraveyard.map((entry) => entry.name)).toEqual([
            "Team",
            "Boxed",
            "Dead",
            "Champs",
            "Safari",
        ]);

        const collapsed = box(
            withGraveyard,
            editBox(graveyard!.id, { collapsed: true }),
        );
        expect(collapsed.map((entry) => entry.name)).toContain("Safari");
        expect(collapsed.find((entry) => entry.name === "Graveyard")?.collapsed).toBe(
            true,
        );
    });

    it("repairs a saved collision so deleting the new box leaves Champs in place", () => {
        const collided = [
            { id: 0, position: 0, name: "Team" },
            { id: 1, position: 1, name: "Boxed" },
            { id: 3, position: 3, name: "Champs" },
            { id: 3, position: 3, name: "Graveyard" },
        ];
        const repaired = withUniqueBoxIds(collided);
        const graveyard = repaired.find((entry) => entry.name === "Graveyard");

        expect(repaired.find((entry) => entry.name === "Champs")?.id).toBe(3);
        expect(graveyard?.id).not.toBe(3);
        expect(graveyard?.position).not.toBe(3);

        const afterDelete = box(repaired, deleteBox(graveyard!.id));
        expect(afterDelete.map((entry) => entry.name)).toEqual([
            "Team",
            "Boxed",
            "Champs",
        ]);

        const collapsed = box(repaired, editBox(graveyard!.id, { collapsed: true }));
        expect(collapsed.map((entry) => entry.name).sort()).toEqual([
            "Boxed",
            "Champs",
            "Graveyard",
            "Team",
        ]);
    });

    it("assigns new ids when a replaced save already contains duplicates", () => {
        const replaced = box(
            undefined,
            replaceState({
                box: [
                    { id: 0, position: 0, name: "Team" },
                    { id: 0, position: 0, name: "Champs" },
                ],
            }),
        );

        expect(replaced.map((entry) => entry.id)).toEqual([0, 1]);
        expect(replaced.map((entry) => entry.name)).toEqual(["Team", "Champs"]);
    });

    it("repairs duplicate box ids while rehydrating a persisted save", () => {
        const state = createDefaultState();
        state.box = [
            { id: 0, position: 0, name: "Team" },
            { id: 3, position: 3, name: "Champs" },
            { id: 3, position: 3, name: "Graveyard" },
        ];
        const loaded = deserializePersistedState(serializePersistedState(state));
        const ids = loaded?.box?.map((entry) => entry.id) ?? [];

        expect(new Set(ids).size).toBe(3);
        expect(loaded?.box?.find((entry) => entry.name === "Champs")?.id).toBe(3);
        expect(loaded?.box?.find((entry) => entry.name === "Graveyard")?.id).not.toBe(
            3,
        );
    });
});

import { Boxes } from "models";



describe("box", () => {
    const boxes = (): Boxes => [
        { id: 0, name: "Team", position: 0 },
        { id: 1, name: "Boxed", position: 1 },
        { id: 2, name: "Dead", position: 2 },
        { id: 3, name: "Champs", position: 3 },
    ];

    it("preserves array order when editing a box", () => {
        const subject = box(boxes(), editBox(1, { collapsed: true }));

        expect(subject.map(({ name }) => name)).toEqual([
            "Team",
            "Boxed",
            "Dead",
            "Champs",
        ]);
        expect(subject[1]).toMatchObject({ name: "Boxed", collapsed: true });
    });

    it("moves a dragged box to the target box position", () => {
        const subject = box(boxes(), reorderBoxes(1, 3));

        expect(subject.map(({ name }) => name)).toEqual([
            "Team",
            "Dead",
            "Champs",
            "Boxed",
        ]);
        expect(subject.map(({ position }) => position)).toEqual([0, 1, 2, 3]);
    });

    it("returns the same state for an invalid reorder", () => {
        const state = boxes();

        expect(box(state, reorderBoxes(99, 3))).toBe(state);
        expect(box(state, reorderBoxes(1, 1))).toBe(state);
    });

    it("assigns unique ids and positions after a custom box is deleted", () => {
        const withFirst = box(
            defaultState,
            addBox({
                name: "Custom A",
                background: "grass-meadow",
                inheritFrom: "Boxed",
            }),
        );
        const withSecond = box(
            withFirst,
            addBox({
                name: "Custom B",
                background: "grass-meadow",
                inheritFrom: "Boxed",
            }),
        );
        const firstCustom = withSecond.find((entry) => entry.name === "Custom A");
        const secondCustom = withSecond.find((entry) => entry.name === "Custom B");
        expect(firstCustom).toBeDefined();
        expect(secondCustom).toBeDefined();

        const afterDelete = box(withSecond, deleteBox(firstCustom!.id));
        const withThird = box(
            afterDelete,
            addBox({
                name: "Custom C",
                background: "grass-meadow",
                inheritFrom: "Boxed",
            }),
        );

        const remainingCustom = withThird.filter((entry) =>
            ["Custom B", "Custom C"].includes(entry.name),
        );
        const ids = remainingCustom.map((entry) => entry.id);
        const positions = remainingCustom.map((entry) => entry.position);

        expect(new Set(ids).size).toBe(ids.length);
        expect(new Set(positions).size).toBe(positions.length);

        const customB = withThird.find((entry) => entry.name === "Custom B")!;
        const customC = withThird.find((entry) => entry.name === "Custom C")!;
        const afterEdit = box(
            withThird,
            editBox(customC.id, { collapsed: true }),
        );

        expect(
            afterEdit.find((entry) => entry.name === "Custom B")?.collapsed,
        ).toBeUndefined();
        expect(
            afterEdit.find((entry) => entry.name === "Custom C")?.collapsed,
        ).toBe(true);
        expect(customB.id).not.toBe(customC.id);
    });

});


const defaultState = box(undefined, { type: "@@INIT" } as never);


