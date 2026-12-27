import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "utils/testUtils";
import { CurrentPokemonEditBase, EvolutionSelection, getEvolutionOptions } from "../CurrentPokemonEdit";
import { Pokemon } from "models";
import { generateEmptyPokemon, Forme } from "utils";
import type { addPokemon, editPokemon, selectPokemon } from "actions";
import type { AnyAction, Reducer } from "redux";
import { appReducers } from "reducers";
import type { State } from "state";
import { createDefaultState } from "store";
import { Provider } from "store/reactZustand";
import { createReduxCompatibleZustandStore } from "store/zustandReduxStore";

const boxes = [
    { id: 0, position: 0, name: "Team" },
    { id: 1, position: 1, name: "Boxed" },
    { id: 2, position: 2, name: "Dead" },
];

const editor = {
    minimized: false,
    temtemMode: false,
    showResultInMobile: false,
    monsterType: "Pokémon",
};

const createPokemon = (
    id: string,
    species: string,
    met = "Pallet Town",
): Pokemon => ({
    ...generateEmptyPokemon(),
    id,
    species,
    nickname: species,
    met,
    status: "Team",
});

const renderEditor = (
    selectedId: string,
    pokemon: Pokemon[],
    onEditPokemon: ReturnType<typeof vi.fn>,
) =>
    render(
        <CurrentPokemonEditBase
            selectedId={selectedId}
            box={boxes}
            pokemon={pokemon}
            selectPokemon={vi.fn() as unknown as selectPokemon}
            editPokemon={onEditPokemon as unknown as editPokemon}
            addPokemon={vi.fn() as unknown as addPokemon}
            game={{ name: "Red", customName: "" }}
            editor={editor}
            customTypes={[]}
            customAreas={[]}
        />,
    );

describe("<CurrentPokemonEdit />", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("updates the status dropdown when custom boxes are added after mount", () => {
        const pokemon = createPokemon("poke-a", "Voltorb");
        const store = createReduxCompatibleZustandStore({
            initialState: { ...createDefaultState(), selectedId: pokemon.id },
            reducer: appReducers as unknown as Reducer<State, AnyAction>,
        });
        const renderWithBoxes = (box: typeof boxes) => (
            <CurrentPokemonEditBase
                selectedId={pokemon.id}
                box={box}
                pokemon={[pokemon]}
                selectPokemon={vi.fn() as unknown as selectPokemon}
                editPokemon={vi.fn() as unknown as editPokemon}
                addPokemon={vi.fn() as unknown as addPokemon}
                game={{ name: "Red", customName: "" }}
                editor={editor}
                customTypes={[]}
                customAreas={[]}
            />
        );
        const { rerender } = render(renderWithBoxes(boxes), {
            wrapper: ({ children }: { children?: React.ReactNode }) => (
                <Provider store={store}>{children}</Provider>
            ),
        });
        const status = () => within(screen.getByLabelText("Status"));
        expect(status().getByRole("option", { name: "Team" })).toBeDefined();
        expect(status().queryByRole("option", { name: "Armory" })).toBeNull();
        rerender(
            renderWithBoxes([...boxes, { id: 3, position: 3, name: "Armory" }]),
        );
        expect(status().getByRole("option", { name: "Armory" })).toBeDefined();
    });

    it("updates both species and typing in one edit when evolving in an older game", () => {
        const edit = vi.fn();
        const magnemite = createPokemon("magnet", "Magnemite");
        renderEditor(magnemite.id, [magnemite], edit);
        fireEvent.click(screen.getByText("Evolve"));
        expect(edit).toHaveBeenCalledTimes(1);
        expect(edit).toHaveBeenCalledWith(
            expect.objectContaining({ species: "Magneton", types: ["Electric", "Electric"] }),
            magnemite.id,
        );
    });

    it("does not apply a pending species edit to a newly selected Pokémon", async () => {
        vi.useFakeTimers();
        const pikachu = createPokemon("poke-a", "Pikachu");
        const bulbasaur = createPokemon("poke-b", "Bulbasaur");
        const onEditPokemon = vi.fn();

        const { rerender } = renderEditor(
            pikachu.id,
            [pikachu, bulbasaur],
            onEditPokemon,
        );

        const speciesInput = await screen.findByPlaceholderText("Missing No.");
        fireEvent.change(speciesInput, { target: { value: "Charizard" } });

        rerender(
            <CurrentPokemonEditBase
                selectedId={bulbasaur.id}
                box={boxes}
                pokemon={[pikachu, bulbasaur]}
                selectPokemon={vi.fn() as unknown as selectPokemon}
                editPokemon={onEditPokemon as unknown as editPokemon}
                addPokemon={vi.fn() as unknown as addPokemon}
                game={{ name: "Red", customName: "" }}
                editor={editor}
                customTypes={[]}
                customAreas={[]}
            />,
        );

        act(() => {
            vi.advanceTimersByTime(350);
        });

        expect(onEditPokemon).not.toHaveBeenCalledWith(
            expect.objectContaining({ species: "Charizard" }),
            bulbasaur.id,
        );
        expect(onEditPokemon).not.toHaveBeenCalledWith(
            expect.objectContaining({ types: expect.anything() }),
            bulbasaur.id,
        );
    });

    it("does not apply a pending met-location edit to a newly selected Pokémon", async () => {
        vi.useFakeTimers();
        const pikachu = createPokemon("poke-a", "Pikachu", "Viridian Forest");
        const bulbasaur = createPokemon("poke-b", "Bulbasaur", "Route 1");
        const onEditPokemon = vi.fn();

        const { rerender } = renderEditor(
            pikachu.id,
            [pikachu, bulbasaur],
            onEditPokemon,
        );

        const metInput = await screen.findByPlaceholderText("Pallet Town");
        fireEvent.change(metInput, { target: { value: "Cerulean City" } });

        rerender(
            <CurrentPokemonEditBase
                selectedId={bulbasaur.id}
                box={boxes}
                pokemon={[pikachu, bulbasaur]}
                selectPokemon={vi.fn() as unknown as selectPokemon}
                editPokemon={onEditPokemon as unknown as editPokemon}
                addPokemon={vi.fn() as unknown as addPokemon}
                game={{ name: "Red", customName: "" }}
                editor={editor}
                customTypes={[]}
                customAreas={[]}
            />,
        );

        act(() => {
            vi.advanceTimersByTime(350);
        });

        expect(onEditPokemon).not.toHaveBeenCalledWith(
            expect.objectContaining({ met: "Cerulean City" }),
            bulbasaur.id,
        );
    });

    it("allows the met location to be cleared", async () => {
        const editPokemon = vi.fn();
        const selectPokemon = vi.fn();
        const selectedId = "pokemon-1";

        render(
            <CurrentPokemonEditBase
                selectedId={selectedId}
                box={[]}
                pokemon={[
                    {
                        id: selectedId,
                        species: "Bulbasaur",
                        met: "Pallet Town",
                        level: 5,
                    },
                ]}
                selectPokemon={selectPokemon}
                editPokemon={editPokemon}
                addPokemon={vi.fn()}
                game={{ name: "Red", customName: "" }}
                editor={{ minimized: false }}
                customTypes={[]}
                customAreas={[]}
            />,
        );

        const metLocationInput = screen
            .getAllByTestId("autocomplete")
            .find((input) => input.getAttribute("name") === "met");

        expect(metLocationInput).toBeDefined();

        fireEvent.change(metLocationInput!, { target: { value: "" } });

        await waitFor(() => {
            expect(editPokemon).toHaveBeenCalledWith({ met: "" }, selectedId);
        });
        expect(selectPokemon).toHaveBeenCalledWith(selectedId);
    });
});

describe(EvolutionSelection.name, () => {
    it("evolves Alolan Meowth into Alolan Persian", () => {
        const handleEvolve = vi.fn(() => vi.fn());

        render(
            <EvolutionSelection
                currentPokemon={{ species: "Meowth", forme: "Alolan" }}
                onEvolve={handleEvolve}
            />,
        );

        fireEvent.click(screen.getByText("Evolve"));

        expect(handleEvolve).toHaveBeenCalledWith("Persian", "Alolan");
    });

    it("evolves Galarian Meowth into regular Perrserker", () => {
        const handleEvolve = vi.fn(() => vi.fn());

        render(
            <EvolutionSelection
                currentPokemon={{ species: "Meowth", forme: "Galarian" }}
                onEvolve={handleEvolve}
            />,
        );

        fireEvent.click(screen.getByText("Evolve"));

        expect(handleEvolve).toHaveBeenCalledWith("Perrserker", "Normal");
    });
});
