import * as React from "react";
import { BaseEditor } from "..";

import { fireEvent, render, screen } from "utils/testUtils";

describe("<BaseEditor />", () => {
    it("keeps actions inside the panel and out of its heading", () => {
        render(
            <BaseEditor name="Saves">
                <button>New run</button>
                Current run
            </BaseEditor>,
        );
        const toggle = screen.getByRole("button", { name: "Saves" });
        const heading = screen.getByRole("heading", { name: "Saves", level: 4 });
        expect(heading.contains(toggle)).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "New run" }));
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(toggle);
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        expect(screen.queryByText("Current run")).toBeNull();
        expect(screen.queryByText("New run")).toBeNull();
        fireEvent.click(toggle);
        expect(screen.getByText("Current run")).toBeDefined();
    });

    it("renders its contents", () => {
        render(<BaseEditor name="test" />);
        expect(screen.getByTestId("base-editor").className).toContain(
            "test-editor",
        );
        expect(screen.getByTestId("base-editor").textContent).toContain("test");
    });

    it("renders its children", () => {
        render(
            <BaseEditor name="test">
                <div>Hello World!</div>
            </BaseEditor>,
        );
        expect(screen.findByText("Hello World!")).toBeDefined();
    });

    it("can keep a stable class name separate from its display name", () => {
        render(<BaseEditor name="Pokémon" className="pokemon-editor" />);
        const editor = screen.getByTestId("base-editor");
        expect(editor.className).toContain("pokemon-editor");
        expect(editor.textContent).toContain("Pokémon");
    });
});
