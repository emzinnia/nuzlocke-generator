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
    it("keeps each color label and background toggle tied to its own setting", () => {
        const props = createProps();
        render(<StyleEditorBase {...props} />);
        for (const [label, name] of [
            ["Background color", "bgColor"],
            ["Accent color", "accentColor"],
            ["Header color", "topHeaderColor"],
        ]) {
            fireEvent.change(screen.getByLabelText(label), { target: { value: "#adcdef" } });
            expect(props.editStyle).toHaveBeenLastCalledWith({ [name]: "#adcdef" });
        }
        fireEvent.click(screen.getByLabelText("Tile Background"));
        expect(props.editStyle).toHaveBeenLastCalledWith({ tileBackground: !props.style.tileBackground });
        fireEvent.click(screen.getByLabelText("Display Game Origin"));
        expect(props.editStyle).toHaveBeenLastCalledWith({
            displayGameOriginForBoxedAndDead: !props.style.displayGameOriginForBoxedAndDead,
        });
    });

    it("selects Horizontal for both new runs and the old misspelled setting", () => {
        const props = createProps();
        expect(props.style.trainerSectionOrientation).toBe("horizontal");
        const legacy = { ...props.style, trainerSectionOrientation: "horizonal" };
        render(<StyleEditorBase {...props} style={legacy as StyleEditorProps["style"]} />);
        const horizontal = screen.getAllByLabelText("Horizontal")[0] as HTMLInputElement;
        expect(horizontal.checked).toBe(true);
    });

    it("allows explicit trainer dimensions in the vertical layout", () => {
        const props = createProps();
        props.style.trainerSectionOrientation = "vertical";
        render(<StyleEditorBase {...props} />);
        expect((screen.getByLabelText("Auto Size") as HTMLInputElement).disabled).toBe(true);
        const width = screen.getByLabelText("Trainer width") as HTMLInputElement;
        expect(width.disabled).toBe(false);
        fireEvent.change(width, { target: { value: "30%" } });
        expect(props.editStyle).toHaveBeenCalledWith({ trainerWidth: "30%" });
    });

    it("keeps the team image warning and theme-specific dimensions", () => {
        const props = createProps();
        props.style.teamImages = "shuffle";
        props.game.name = "Sword";
        render(<StyleEditorBase {...props} />);
        expect(screen.getByText(/Shuffle images are not supported/)).toBeDefined();
        fireEvent.change(screen.getByLabelText("Template"), { target: { value: "Hexagons" } });
        expect(props.editStyle).toHaveBeenCalledWith({ template: "Hexagons" });
        expect(props.editStyle).toHaveBeenCalledWith(expect.objectContaining({ resultWidth: 1320 }));
    });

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
