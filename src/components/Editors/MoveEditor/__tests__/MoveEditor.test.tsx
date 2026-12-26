import * as React from "react";
import { act, fireEvent, render, screen } from "utils/testUtils";
import { editGame } from "actions";
import { store } from "store";
import { MoveEditor } from "../MoveEditor";

// Keep the dialog small while exercising the real type resolution and search.
vi.mock("utils/data/movesByType", () => ({
    movesByType: { Fairy: ["Charm"], Dark: ["Bite"], Grass: ["Mega Drain"] },
}));

it("shows the selected game's move colors and filters by that game's types", () => {
    const original = store.getState().game;
    store.dispatch(editGame({ name: "Crystal" }));
    const { unmount } = render(<MoveEditor isOpen toggleDialog={vi.fn()} />);
    try {
        const typeOf = (move: string) =>
            (screen.getByLabelText(`Type for ${move}`) as HTMLSelectElement).value;
        expect(typeOf("Charm")).toBe("Normal");
        expect(screen.getByText("Charm").classList.contains("move-normal")).toBe(true);
        expect(typeOf("Bite")).toBe("Dark");
        const search = screen.getByRole("searchbox");
        fireEvent.input(search, { target: { value: "normal" } });
        expect(screen.getByText("Charm")).toBeDefined();
        expect(screen.queryByText("Bite")).toBeNull();
        act(() => { store.dispatch(editGame({ name: "Red" })); });
        expect(typeOf("Bite")).toBe("Normal");
        act(() => { store.dispatch(editGame({ name: "X" })); });
        expect(screen.queryByText("Charm")).toBeNull();
        fireEvent.input(search, { target: { value: "charm" } });
        expect(typeOf("Charm")).toBe("Fairy");
    } finally {
        unmount();
        store.dispatch(editGame(original));
    }
});
