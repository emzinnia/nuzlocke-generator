import { pick } from "ramda";
import { PokemonKeys, TrainerKeys, type Pokemon } from "models";
import type { State } from "state";
import { createDefaultState } from "store";
import { getBadges } from "./getters/getBadges";
import { styleDefaults } from "./styleDefaults";
import { syncPokemonTypes } from "./syncPokemonTypes";

// Share run content only. Never accept a save catalog, history, or browser preferences.
const optionalKeys = [
    "box",
    "checkpoints",
    "rules",
    "customAreas",
    "excludedAreas",
    "customTypes",
    "customMoveMap",
    "stats",
] as const;
const runKeys = ["game", "trainer", "pokemon", ...optionalKeys] as const;
const pokemonKeys = Object.keys(PokemonKeys) as Array<keyof Pokemon>;
const pickPokemon = (member: Pokemon): Pokemon => pick(pokemonKeys, member);
type Run = Pick<State, (typeof runKeys)[number] | "style">;

const defaultsFor = (game: State["game"]) => ({
    ...createDefaultState(),
    checkpoints: getBadges(game.name),
});

const differentFrom = (values: object, defaults: object) =>
    Object.fromEntries(
        Object.entries(values).filter(
            ([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key]),
        ),
    );

// Drop custom markup and local UI settings in both directions. Only known
// style fields are portable, including the three colors interpolated into CSS.
const portableStyle = (style: Partial<State["style"]>) => {
    const result = { ...styleDefaults };
    for (const key of Object.keys(styleDefaults)) {
        if (["customCSS", "customTeamHTML", "editorDarkMode"].includes(key)) continue;
        const value = style[key];
        if (key === "statsOptions") {
            result.statsOptions = { ...styleDefaults.statsOptions };
            for (const option of Object.keys(result.statsOptions)) {
                if (typeof value?.[option] === typeof result.statsOptions[option]) {
                    result.statsOptions[option] = value[option];
                }
            }
        } else if (key === "boxedPokemonPerLine") {
            // Number fields are stored as strings after editing, including in older saves.
            const count = typeof value === "string" ? Number(value) : value;
            if (Number.isInteger(count) && count >= 1 && count <= 20) {
                result.boxedPokemonPerLine = count;
            }
        } else if (key.endsWith("Color")) {
            if (typeof value === "string" && /^(#[\da-f]{3,8}|rgba?\([\d.,% ]+\))$/i.test(value)) {
                result[key] = value;
            }
        } else if (
            typeof value === typeof styleDefaults[key] ||
            (typeof value === "number" && /Width$|Height$/.test(key))
        ) {
            result[key] = value;
        }
    }
    return result;
};

export function getRunSnapshot(state: State) {
    const defaults = defaultsFor(state.game);
    return {
        ...differentFrom(pick([...optionalKeys], state), defaults),
        game: pick(["name", "customName"], state.game),
        trainer: pick(Object.keys(TrainerKeys), state.trainer),
        pokemon: state.pokemon.map(pickPokemon),
        style: differentFrom(portableStyle(state.style), styleDefaults),
    };
}

// A shorter alternative for chat apps. Never silently remove boxes from the full link.
export function teamOnlyRun(state: State): State {
    const members = state.pokemon.filter((p) => p.status === "Team" && !p.hidden);
    const teamIds = new Set(members.map((p) => p.id));
    return {
        ...defaultsFor(state.game),
        game: state.game,
        trainer: state.trainer,
        checkpoints: state.checkpoints,
        style: state.style,
        pokemon: members.map(({ extraData, extraNotes, linkedTo, ...member }) => ({
            ...member,
            linkedTo: linkedTo && teamIds.has(linkedTo) ? linkedTo : undefined,
        })),
    };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string";
const isTextList = (value: unknown) => Array.isArray(value) && value.every(isText);
const isBadge = (value: unknown) => isRecord(value) && isText(value.name) && isText(value.image);
const isBadgeList = (value: unknown) =>
    Array.isArray(value) && value.every((badge) => isBadge(badge) || isText(badge));
const hasScalarFields = (record: object, exceptions: string[] = []) =>
    Object.entries(record).every(
        ([key, value]) =>
            exceptions.includes(key) ||
            value == null ||
            ["string", "number", "boolean"].includes(typeof value),
    );

function readPokemon(member: Pokemon): Pokemon {
    if (
        !isRecord(member) ||
        !isText(member.id) ||
        !isText(member.species) ||
        !hasScalarFields(member, ["moves", "types", "checkpoints", "badges", "extraData"]) ||
        ["nickname", "status", "forme", "item", "notes", "ability", "customImage", "teraType"].some(
            (key) => member[key] != null && !isText(member[key]),
        ) ||
        (member.moves != null && !isTextList(member.moves)) ||
        (member.types != null && !isTextList(member.types)) ||
        (member.checkpoints != null && !isBadgeList(member.checkpoints))
    ) {
        throw new Error("Invalid Pokémon");
    }
    const pokemon = pickPokemon(member);
    // The existing team renderer supports HTML notes. Treat link notes as text.
    if (pokemon.notes) pokemon.notes = pokemon.notes.replace(/</g, "&lt;");
    return pokemon;
}

export function readRunSnapshot(data: unknown): Run {
    if (
        !isRecord(data) ||
        !isRecord(data.game) ||
        !isText(data.game.name) ||
        !isRecord(data.trainer) ||
        !Array.isArray(data.pokemon) ||
        !isRecord(data.style)
    ) {
        throw new Error("Invalid run");
    }
    const fields = pick([...runKeys], data) as Omit<Run, "style">;
    const run = { ...defaultsFor(fields.game), ...fields };
    if (
        (run.game.customName != null && !isText(run.game.customName)) ||
        ![run.box, run.checkpoints, run.customTypes, run.customMoveMap, run.stats].every(
            (items) =>
                Array.isArray(items) &&
                items.every((item) => isRecord(item) && hasScalarFields(item)),
        ) ||
        !run.box.every((box) => isText(box.name)) ||
        !run.checkpoints.every(isBadge) ||
        ![run.rules, run.customAreas, run.excludedAreas].every(isTextList) ||
        !hasScalarFields(run.trainer, ["badges"]) ||
        (run.trainer.image != null && !isText(run.trainer.image)) ||
        (run.trainer.badges != null && !isBadgeList(run.trainer.badges))
    ) {
        throw new Error("Invalid run data");
    }
    return {
        ...pick([...optionalKeys], run),
        game: pick(["name", "customName"], run.game),
        style: portableStyle(data.style),
        trainer: pick(Object.keys(TrainerKeys), run.trainer),
        pokemon: syncPokemonTypes(run.pokemon.map(readPokemon), run.game.name),
    };
}
