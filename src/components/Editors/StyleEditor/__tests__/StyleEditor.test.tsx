import * as React from "react";
import { fireEvent, render, screen } from "utils/testUtils";
import { listOfGames, styleDefaults } from "utils";
import { TextAreaDebounced, StyleEditorBase, StyleEditorProps } from "../StyleEditor";
import { vi } from "vitest";

describe("<TextAreaDebounced />", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("captures the textarea value before debouncing the edit", () => {
        vi.useFakeTimers();
        const edit = vi.fn();
        const props = {
            style: styleDefaults,
            editStyle: vi.fn(),
            game: { name: listOfGames[0], customName: "" },
        };
        const { container } = render(
            <TextAreaDebounced
                edit={edit}
                props={props}
                name="customCSS"
            />,
        );

        fireEvent.change(container.querySelector("textarea")!, {
            target: { value: ".team { color: red; }" },
        });
        vi.advanceTimersByTime(300);

        expect(edit).toHaveBeenCalledWith(
            { target: { value: ".team { color: red; }" } },
            props,
            "customCSS",
        );
    });
});


const createProps = (): StyleEditorProps => ({
    style: {
        ...styleDefaults,
        minimalChampsLayout: true,
    },
    editStyle: vi.fn(),
    game: { name: "Gold", customName: "" },
});



describe("<StyleEditor />", () => {
    it("renders a separate Minimal Champs Layout toggle", () => {
        const props = createProps();

        render(<StyleEditorBase {...props} />);

        const checkbox = screen.getByLabelText("Minimal Champs Layout");
        expect(checkbox).toBeDefined();
        expect((checkbox as HTMLInputElement).checked).toBe(true);
    });

    it("updates minimalChampsLayout when the champs toggle changes", () => {
        const props = createProps();

        render(<StyleEditorBase {...props} />);

        fireEvent.click(screen.getByLabelText("Minimal Champs Layout"));

        expect(props.editStyle).toHaveBeenCalledWith({
            minimalChampsLayout: false,
        });
    });
});

