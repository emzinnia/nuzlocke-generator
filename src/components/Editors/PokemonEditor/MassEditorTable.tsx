import * as React from "react";
import { connect } from "store/reactZustand";
import {
    Cell,
    Column,
    Table,
    CellRenderer,
    EditableCell,
    JSONFormat,
} from "@blueprintjs/table";
import { State } from "state";
import { generateEmptyPokemon, getGameGeneration, type Generation } from "utils";
import { resolvePokemonTypeEdit } from "utils/syncPokemonTypes";
import { PokemonKeys, Pokemon } from "models";
import { editPokemon as editPokemonType } from "actions";
import { AddPokemonButton } from "components/Pokemon/AddPokemonButton/AddPokemonButton";
import { Button } from "@blueprintjs/core";
import { sortedPokemonSelector } from "selectors";

export interface MassEditorTableProps {
    pokemon: State["pokemon"];
    editPokemon: editPokemonType;
    generation: Generation;
}

// Internal bookkeeping is neither an editable field nor a CSV column.
const columns = (Object.keys(PokemonKeys) as Array<keyof Pokemon>)
    .filter(key => key !== "typesOverridden");

type SortDirection = "asc" | "desc";

export interface MassEditorSort {
    key: keyof Pokemon;
    direction: SortDirection;
}

const getSortValue = (pokemon: Pokemon, key: keyof Pokemon): string | number => {
    const value = pokemon[key];

    if (typeof value === "number") {
        return value;
    }

    if (typeof value === "boolean") {
        return value ? 1 : 0;
    }

    if (value == null) {
        return "";
    }

    if (Array.isArray(value)) {
        return value.join(", ").toLocaleLowerCase();
    }

    if (typeof value === "object") {
        return JSON.stringify(value).toLocaleLowerCase();
    }

    return String(value).toLocaleLowerCase();
};

export const sortPokemonForMassEditor = (
    pokemon: Pokemon[],
    sort?: MassEditorSort,
) => {
    if (sort == null) {
        return pokemon;
    }

    const direction = sort.direction === "asc" ? 1 : -1;

    return [...pokemon].sort((a, b) => {
        const aValue = getSortValue(a, sort.key);
        const bValue = getSortValue(b, sort.key);

        if (aValue === bValue) {
            return 0;
        }

        if (typeof aValue === "number" && typeof bValue === "number") {
            return (aValue - bValue) * direction;
        }

        return String(aValue).localeCompare(String(bValue)) * direction;
    });
};

const BOOLEAN_POKEMON_KEYS = new Set<keyof Pokemon>([
    "shiny",
    "egg",
    "hidden",
    "mvp",
    "gift",
    "alpha",
    "champion",
]);

const NUMBER_POKEMON_KEYS = new Set<keyof Pokemon>([
    "level",
    "metLevel",
    "position",
]);

/**
 * Coerce Mass Editor cell text back into the types Pokemon fields expect.
 * EditableCell always yields strings; without this, values like `"false"` stay
 * truthy and break shiny/egg/hidden/etc. checks across the app.
 */
export function coerceMassEditorValue(
    key: keyof Pokemon,
    value: string,
): Pokemon[keyof Pokemon] | string[] | undefined {
    if (key === "moves" || key === "types") {
        return value.split(",").map((s) => s.trim()).filter(Boolean);
    }

    if (BOOLEAN_POKEMON_KEYS.has(key)) {
        const normalized = value.trim().toLowerCase();
        if (
            normalized === "true" ||
            normalized === "yes" ||
            normalized === "1"
        ) {
            return true;
        }
        if (
            normalized === "false" ||
            normalized === "no" ||
            normalized === "0" ||
            normalized === ""
        ) {
            return false;
        }
        return false;
    }

    if (NUMBER_POKEMON_KEYS.has(key)) {
        const trimmed = value.trim();
        if (trimmed === "") {
            return undefined;
        }
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) ? parsed : undefined;
    }

    return value;
}

const determineCell = (
    key: keyof Pokemon,
    pokemon: Pokemon,
    editPokemon: editPokemonType,
    generation?: Generation,
) => {
    const { id, [key]: value } = pokemon;
    if (key === "extraData") {
        return (
            <Cell>
                <JSONFormat>{value as object}</JSONFormat>
            </Cell>
        );
    }
    if (key === "id") {
        return <Cell>{id}</Cell>;
    }
    if (key === "checkpoints") {
        return (
            <Cell>
                <JSONFormat>{value as object}</JSONFormat>
            </Cell>
        );
    }
    const displayValue =
        value == null
            ? ""
            : Array.isArray(value)
              ? value.join(", ")
              : typeof value === "string"
                ? value
                : typeof value === "number" || typeof value === "boolean"
                  ? String(value)
                  : typeof value === "object"
                    ? JSON.stringify(value)
                    : String(value);
    return (
        <EditableCell
            onConfirm={(rawValue) => {
                const edit = { [key]: coerceMassEditorValue(key, rawValue) };
                editPokemon(resolvePokemonTypeEdit(pokemon, edit, generation), id);
            }}
            value={displayValue}
        />
    );
};

const cellRenderer = (
    pokemon: Pokemon[],
    key: keyof Pokemon,
    editPokemon: editPokemonType,
    generation?: Generation,
): CellRenderer => (rowIndex) =>
    determineCell(key, pokemon[rowIndex], editPokemon, generation);

const getNextSort = (
    currentSort: MassEditorSort | undefined,
    key: keyof Pokemon,
): MassEditorSort => {
    if (currentSort?.key !== key) {
        return { key, direction: "asc" };
    }

    return {
        key,
        direction: currentSort.direction === "asc" ? "desc" : "asc",
    };
};

export function renderColumns(
    pokemon: Pokemon[],
    editPokemon: editPokemonType,
    sort?: MassEditorSort,
    setSort?: React.Dispatch<React.SetStateAction<MassEditorSort | undefined>>,
    generation?: Generation,
) {
    return columns.map((key) => {
        const isSorted = sort?.key === key;

        return (
            <Column
                key={key}
                name={key}
                nameRenderer={(name) => (
                    <Button
                        aria-label={`Sort by ${name}`}
                        icon={
                            isSorted
                                ? sort.direction === "asc"
                                    ? "sort-asc"
                                    : "sort-desc"
                                : "sort"
                        }
                        minimal
                        small
                        onClick={() => setSort?.((currentSort) =>
                            getNextSort(currentSort, key),
                        )}
                    >
                        {name}
                    </Button>
                )}
                cellRenderer={cellRenderer(pokemon, key, editPokemon, generation)}
            />
        );
    });
}

const downloadCSV = (pokemon: Pokemon[]) => {
    if (pokemon.length === 0) {
        return;
    }

    // Create CSV header
    const header = columns.join(",");
    
    // Create CSV rows
    const rows = pokemon.map((poke) => {
        return columns.map((key) => {
            const value = poke[key];
            
            // Handle different data types
            if (value === null || value === undefined) {
                return "";
            }
            
            if (Array.isArray(value)) {
                // Join arrays with semicolons, escape if needed
                const arrayString = value.join(";");
                return `"${arrayString.replace(/"/g, '""')}"`;
            }
            
            if (typeof value === "object") {
                // Stringify objects
                const objString = JSON.stringify(value);
                return `"${objString.replace(/"/g, '""')}"`;
            }
            
            // Escape strings with commas or quotes
            const stringValue = String(value);
            if (stringValue.includes(",") || stringValue.includes('"') || stringValue.includes("\n")) {
                return `"${stringValue.replace(/"/g, '""')}"`;
            }
            
            return stringValue;
        }).join(",");
    });
    
    // Combine header and rows
    const csv = [header, ...rows].join("\n");
    
    // Create and trigger download
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    
    link.setAttribute("href", url);
    link.setAttribute("download", `pokemon-data-${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = "hidden";
    
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    URL.revokeObjectURL(url);
};

export function MassEditorTableBase({
    pokemon,
    editPokemon,
    generation,
}: MassEditorTableProps) {
    const [sort, setSort] = React.useState<MassEditorSort | undefined>();
    const sortedPokemon = sortPokemonForMassEditor(pokemon, sort);

    return (
        <>
            <Table numRows={sortedPokemon.length} numFrozenColumns={2}>
                {renderColumns(sortedPokemon, editPokemon, sort, setSort, generation)}
            </Table>
            <div style={{ display: "flex", justifyContent: "space-between", paddingTop: "1rem" }}>
                <AddPokemonButton pokemon={generateEmptyPokemon(pokemon)} />
                <Button
                    icon="download"
                    onClick={() => downloadCSV(sortedPokemon)}
                >
                    Download as CSV
                </Button>
            </div>
        </>
    );
}

export const MassEditorTable = connect(
    (state: State) => ({
        pokemon: sortedPokemonSelector(state),
        generation: getGameGeneration(state.game.name),
    }),
    {
        editPokemon: editPokemonType,
    },
)(MassEditorTableBase);
